package com.companybrain.platform;

import com.companybrain.identity.Passwords;
import com.companybrain.platform.StaffAccounts.Staff;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.Tokens;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * The platform team: inviting people, changing roles, switching accounts off, resetting two-step.
 * Making or removing an Owner is never done here directly: it goes through {@link Approvals}.
 */
@Service
class StaffTeam {
  static final Duration INVITE_VALID_FOR = Duration.ofHours(72);

  record StaffMember(UUID id, String name, String email, @Schema(allowableValues = {"owner", "support", "billing", "read_only"}) String role, boolean twoStep,
      boolean disabled, OffsetDateTime createdAt, @Nullable OffsetDateTime lastLoginAt) {}

  record StaffInvitation(UUID id, String email, @Schema(allowableValues = {"owner", "support", "billing", "read_only"}) String role, String invitedBy, OffsetDateTime expiresAt) {}

  /** The link is shown only when the email could not be sent. */
  record StaffInvited(StaffInvitation invitation, @Nullable String link) {}

  private final PlatformDb db;
  private final StaffAccounts accounts;
  private final StaffAudit audit;
  private final Passwords passwords;
  private final Mailer mailer;
  private final CbProperties props;

  StaffTeam(PlatformDb db, StaffAccounts accounts, StaffAudit audit, Passwords passwords, Mailer mailer, CbProperties props) {
    this.db = db;
    this.accounts = accounts;
    this.audit = audit;
    this.passwords = passwords;
    this.mailer = mailer;
    this.props = props;
  }

  static StaffMember view(Staff s) {
    return new StaffMember(s.id(), s.name(), s.email(), s.role().key(), s.mfaEnabled(), !s.active(), s.createdAt(), s.lastLoginAt());
  }

  List<StaffMember> members() {
    return accounts.all().stream().map(StaffTeam::view).toList();
  }

  List<StaffInvitation> invitations() {
    return db.jdbc().sql("""
            select id, email, role, invited_by, expires_at from platform.staff_invitations
            where accepted_at is null and revoked_at is null and expires_at > now() order by created_at desc""")
        .query((rs, n) -> new StaffInvitation(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class))).list();
  }

  Staff require(UUID id) {
    return accounts.findById(id).orElseThrow(() -> ApiException.notFound("No such staff member."));
  }

  static String email(String raw) {
    String e = raw == null ? "" : raw.strip().toLowerCase(java.util.Locale.ROOT);
    if (e.length() > 254 || !e.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw ApiException.badRequest("invalid_email", "Enter a valid email address.");
    return e;
  }

  StaffInvited invite(String rawEmail, StaffRole role, String reason) {
    String email = email(rawEmail);
    if (accounts.findByEmail(email).isPresent()) throw ApiException.conflict("already_staff", "That person already has a staff account.");
    String token = Tokens.random();
    var actor = audit.me();
    var invitation = new StaffInvitation(UUID.randomUUID(), email, role.key(), actor.name(), OffsetDateTime.now().plus(INVITE_VALID_FOR));
    db.inTx(() -> {
      db.jdbc().sql("update platform.staff_invitations set revoked_at = now() where lower(email) = ? and accepted_at is null and revoked_at is null").param(email).update();
      db.jdbc().sql("insert into platform.staff_invitations (id, email, role, token_hash, invited_by, expires_at) values (?, ?, ?, ?, ?, ?)")
          .params(invitation.id(), email, role.key(), Tokens.sha256(token), actor.name(), invitation.expiresAt()).update();
      audit.record("staff.invited", null, email, reason, null, Map.of("role", role.key()));
    });
    String link = props.platformUrl() + "/join?token=" + token;
    boolean mailed = mailer.send(email, "Join the Company Brain platform team",
        actor.name() + " invited you to the Company Brain platform console.\n\nSet up your account: " + link
            + "\n\nThe link works once and expires in 72 hours. You will need an authenticator app.");
    return new StaffInvited(invitation, mailed ? null : link);
  }

  void revokeInvitation(UUID id) {
    db.inTx(() -> {
      String email = db.jdbc().sql("update platform.staff_invitations set revoked_at = now() where id = ? and accepted_at is null and revoked_at is null returning email")
          .param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("No pending invitation with that id."));
      audit.record("staff.invitation_revoked", null, email, null, null, null);
    });
  }

  Staff accept(String token, String name, String password) {
    if (name == null || name.isBlank() || name.length() > 120) throw ApiException.badRequest("invalid_name", "Enter your name.");
    String hash = passwords.hash(password);
    return db.inTx(() -> {
      var row = db.jdbc().sql("""
              update platform.staff_invitations set accepted_at = now()
              where token_hash = ? and accepted_at is null and revoked_at is null and expires_at > now() returning email, role""")
          .param(Tokens.sha256(token == null ? "" : token)).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional()
          .orElseThrow(() -> ApiException.badRequest("invalid_invitation", "This invitation is invalid or has expired. Ask for a new one."));
      if (accounts.findByEmail(row[0]).isPresent()) throw ApiException.conflict("already_staff", "You already have a staff account. Sign in instead.");
      UUID id = accounts.create(row[0], name, hash, StaffRole.of(row[1]));
      audit.recordAs(new StaffAudit.Actor(id, name.strip(), row[1]), "staff.joined", null, row[0], null, null, Map.of("role", row[1]));
      return require(id);
    });
  }

  /** Whether a change makes or removes an Owner, and so needs approval. */
  static boolean touchesOwner(Staff s, StaffRole to) {
    return (s.role() == StaffRole.OWNER) != (to == StaffRole.OWNER);
  }

  void changeRole(UUID id, StaffRole to, String reason) {
    db.inTx(() -> {
      var owners = accounts.lockActiveOwners();
      var s = require(id);
      if (s.role() == to) return;
      if (to != StaffRole.OWNER) requireAnotherOwner(owners, s);
      accounts.setRole(id, to);
      accounts.endSessions(id);
      audit.record("staff.role_changed", null, s.email(), reason, Map.of("role", s.role().key()), Map.of("role", to.key()));
    });
  }

  void disable(UUID id, String reason) {
    db.inTx(() -> {
      var owners = accounts.lockActiveOwners();
      var s = require(id);
      if (!s.active()) return;
      requireAnotherOwner(owners, s);
      accounts.setDisabled(id, true);
      accounts.endSessions(id);
      audit.record("staff.disabled", null, s.email(), reason, null, null);
    });
  }

  /** An Owner comes back as Read-only: being an Owner again needs approval like any other promotion. */
  void enable(UUID id, String reason) {
    db.inTx(() -> {
      var s = require(id);
      if (s.active()) return;
      var role = s.role() == StaffRole.OWNER ? StaffRole.READ_ONLY : s.role();
      accounts.setRole(id, role);
      accounts.setDisabled(id, false);
      audit.record("staff.enabled", null, s.email(), reason, Map.of("role", s.role().key()), Map.of("role", role.key()));
    });
  }

  void resetTwoStep(UUID id, String reason) {
    var s = require(id);
    db.inTx(() -> {
      accounts.resetMfa(id);
      accounts.endSessions(id);
      audit.record("staff.two_step_reset", null, s.email(), reason, null, null);
    });
    mailer.send(s.email(), "Your two-step verification was reset", "An Owner reset two-step verification on your Company Brain staff account. "
        + "You will set up an authenticator app again the next time you sign in.\n\nIf you didn't ask for this, tell an Owner at once.");
  }

  void endSessions(UUID id, String reason) {
    db.inTx(() -> {
      var s = require(id);
      accounts.endSessions(id);
      audit.record("staff.sessions_ended", null, s.email(), reason, null, null);
    });
  }

  private static void requireAnotherOwner(List<Staff> activeOwners, Staff leaving) {
    if (leaving.role() == StaffRole.OWNER && leaving.active() && activeOwners.stream().noneMatch(o -> !o.id().equals(leaving.id()))) {
      throw ApiException.conflict("last_owner", "This is the last active Owner. Make someone else an Owner first.");
    }
  }
}
