package com.companybrain.identity;

import com.companybrain.tenancy.Seats;
import com.companybrain.search.SearchIndex;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.Mailer;
import io.swagger.v3.oas.annotations.media.Schema;
import com.companybrain.shared.Nullable;
import com.companybrain.access.Permissions;
import com.companybrain.access.PermissionService;
import com.companybrain.access.Principal;
import com.companybrain.access.RoleAdministration;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.organisation.OrgStructure;
import com.companybrain.organisation.OrgStructure.JobDetails;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import com.companybrain.tenancy.TenantDirectory;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Invitations into the current tenant. Only the token's hash is stored; the link is mailed and
 * also returned to the inviter so they can share it another way.
 */
@Service
public class Invitations {
  static final Duration VALID_FOR = Duration.ofDays(7);

  public record Invitation(UUID id, String email, @Schema(allowableValues = {"member", "guest"}) String kind, @Nullable String roleKey, String invitedBy,
      @Schema(allowableValues = {"pending", "accepted", "revoked"}) String status,
      OffsetDateTime expiresAt, OffsetDateTime createdAt, @Nullable String jobTitle) {}

  public record Created(Invitation invitation, String link, boolean mailed) {}

  /** {@code logins}: the Google and Microsoft buttons this company allows and this install has set up (ADR 0053). */
  public record Preview(String tenantName, String email, @Schema(allowableValues = {"member", "guest"}) String kind, String invitedBy, boolean existingAccount,
      List<String> logins) {}

  public record Accepted(UUID userId, UUID membershipId, String name, String email, boolean mfaEnabled) {}

  private final Notifications notifications;
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final RoleAdministration roles;
  private final OrgStructure org;
  private final Memberships memberships;
  private final Users users;
  private final Passwords passwords;
  private final TenantDirectory tenants;
  private final AuditLog audit;
  private final Outbox outbox;
  private final Mailer mailer;
  private final CbProperties props;
  private final SearchIndex search;
  private final Seats seats;
  private final org.springframework.beans.factory.ObjectProvider<WorkspaceSettings> workspace;
  private final SocialLogins socialLogins;

  Invitations(JdbcClient jdbc, PermissionService permissions, RoleAdministration roles, OrgStructure org,
      Memberships memberships, Users users, Passwords passwords, TenantDirectory tenants, AuditLog audit,
      Outbox outbox, Mailer mailer, CbProperties props, Notifications notifications, SearchIndex search, Seats seats,
      org.springframework.beans.factory.ObjectProvider<WorkspaceSettings> workspace, SocialLogins socialLogins) {
    this.socialLogins = socialLogins;
    this.workspace = workspace;
    this.seats = seats;
    this.notifications = notifications;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.roles = roles;
    this.org = org;
    this.memberships = memberships;
    this.users = users;
    this.passwords = passwords;
    this.tenants = tenants;
    this.audit = audit;
    this.outbox = outbox;
    this.mailer = mailer;
    this.props = props;
    this.search = search;
  }

  /** A signed-in member invites someone. Guests get no role; members start with the workspace's default role ("member" unless changed). */
  @Transactional
  public Created invite(String email, String kind, String roleKey, @Nullable JobDetails job) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.MEMBERS_INVITE, Scope.TENANT);
    var settings = workspace.getIfAvailable();
    String role = "guest".equals(kind) ? null
        : (roleKey == null || roleKey.isBlank() ? (settings == null ? "member" : settings.defaultRole()) : roleKey);
    requireMayGrant(role);
    JobDetails details = job == null ? JobDetails.NONE : org.checkJob(job);
    if (!details.nothing()) {
      if (role == null) throw ApiException.badRequest("guest", "Guests don't have an employee profile.");
      permissions.require(Principal.membership(me.membershipId()), Permissions.MEMBERS_MANAGE, Scope.TENANT);
    }
    // The workspace's default location, unless the inviter chose one (ADR 0033 update).
    UUID defaultLocation = role == null || details.locationId() != null || settings == null ? null : settings.defaultLocation();
    if (defaultLocation != null) {
      details = new JobDetails(details.jobTitle(), details.departmentId(), details.teamId(), details.managerId(), defaultLocation);
    }
    if (role != null) seats.requireRoom();
    return create(email, kind, role, me.name(), details);
  }

  private void requireMayGrant(@Nullable String role) {
    if ("owner".equals(role)
        && !permissions.can(Principal.membership(CurrentUser.require().membershipId()), Permissions.ROLES_MANAGE, Scope.TENANT)) {
      throw ApiException.forbidden("Only an owner can invite another owner.");
    }
  }

  /** Replaces a pending or expired invitation with a fresh one: same access and job details, new link, seven more days. */
  @Transactional
  public Created resend(UUID id) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.MEMBERS_INVITE, Scope.TENANT);
    var old = jdbc.sql("select " + ROW + " from invitations where id = ? and status = 'pending'").param(id).query(Invitations::row).optional()
        .orElseThrow(() -> ApiException.notFound("No pending invitation with that id."));
    requireMayGrant(old.roleKey());
    if (old.roleKey() != null) seats.requireRoom();
    return create(old.email(), old.kind(), old.roleKey(), me.name(), old.job());
  }

  /** Used by the platform when it creates a tenant: invites the first owner. Runs as that tenant. */
  @Transactional
  public Created inviteOwner(String email) {
    return create(email, "member", "owner", "Company Brain", JobDetails.NONE);
  }

  /** Used by the platform team while no owner has joined: withdraws every pending owner invitation and sends a new one. Runs as that tenant. */
  @Transactional
  public Created replaceOwnerInvite(String email) {
    jdbc.sql("update invitations set status = 'revoked' where role_key = 'owner' and status = 'pending'").update();
    return create(email, "member", "owner", "Company Brain", JobDetails.NONE);
  }

  private Created create(String rawEmail, String kind, String roleKey, String invitedBy, JobDetails job) {
    String email = normaliseEmail(rawEmail);
    String k = kind == null ? "member" : kind;
    if (!k.equals("member") && !k.equals("guest")) throw ApiException.badRequest("invalid_kind", "Kind must be member or guest.");
    if (roleKey != null && !roles.roleExists(roleKey)) throw ApiException.badRequest("unknown_role", "No such role.");
    users.findByEmail(email).flatMap(u -> memberships.findByUser(u.id())).ifPresent(m -> {
      throw ApiException.conflict("already_member", "That person is already in this workspace.");
    });
    // A newer invitation replaces any pending one for the same address.
    jdbc.sql("update invitations set status = 'revoked' where lower(email) = lower(?) and status = 'pending'")
        .param(email).update();
    String token = Tokens.random();
    UUID id = UUID.randomUUID();
    OffsetDateTime expires = OffsetDateTime.now().plus(VALID_FOR);
    jdbc.sql("""
            insert into invitations (id, tenant_id, email, kind, role_key, token_hash, invited_by, expires_at,
                                     job_title, department_id, team_id, manager_membership_id, location_id)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), email, k, roleKey, Tokens.sha256(token), invitedBy, expires,
            job.jobTitle(), job.departmentId(), job.teamId(), job.managerId(), job.locationId()).update();
    audit.record("invitation.created", "invitation", id, Map.of("email", email, "kind", k, "role", String.valueOf(roleKey)));
    outbox.publish("invitation.created", Map.of("invitationId", id));

    var tenant = tenants.findById(TenantContext.require()).orElseThrow();
    String link = props.workspaceUrl(tenant.slug()) + "/invite/" + token;
    boolean mailed = mailer.send(email, invitedBy + " invited you to " + tenant.name() + " on Company Brain",
        "You've been invited to join " + tenant.name() + " on Company Brain.\n\n"
            + "Accept the invitation: " + link + "\n\nThe link expires in 7 days.");
    var invitation = new Invitation(id, email, k, roleKey, invitedBy, "pending", expires, OffsetDateTime.now(), job.jobTitle());
    return new Created(invitation, link, mailed);
  }

  /** Invitations nobody has accepted yet, including ones whose link has run out, so they can be sent again. */
  @Transactional(readOnly = true)
  public List<Invitation> pending() {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.MEMBERS_INVITE, Scope.TENANT);
    return jdbc.sql("""
            select id, email, kind, role_key, invited_by, status, expires_at, created_at, job_title from invitations
            where status = 'pending' order by created_at desc""")
        .query((rs, n) -> new Invitation(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getString(6), rs.getObject(7, OffsetDateTime.class), rs.getObject(8, OffsetDateTime.class),
            rs.getString(9)))
        .list();
  }

  @Transactional
  public void revoke(UUID id) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.MEMBERS_INVITE, Scope.TENANT);
    int n = jdbc.sql("update invitations set status = 'revoked' where id = ? and status = 'pending'").param(id).update();
    if (n == 0) throw ApiException.notFound("No pending invitation with that id.");
    audit.record("invitation.revoked", "invitation", id, Map.of());
  }

  private record Row(UUID id, String email, String kind, String roleKey, String invitedBy, JobDetails job) {}

  private static final String ROW = "id, email, kind, role_key, invited_by, job_title, department_id, team_id, manager_membership_id, location_id";

  private static Row row(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    return new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
        new JobDetails(rs.getString(6), rs.getObject(7, UUID.class), rs.getObject(8, UUID.class), rs.getObject(9, UUID.class),
            rs.getObject(10, UUID.class)));
  }

  private Optional<Row> findUsable(String token) {
    if (token == null || token.isBlank()) return Optional.empty();
    return jdbc.sql("select " + ROW + " from invitations where token_hash = ? and status = 'pending' and expires_at > now()")
        .param(Tokens.sha256(token)).query(Invitations::row).optional();
  }

  @Transactional(readOnly = true)
  public Preview preview(String token) {
    var row = findUsable(token).orElseThrow(() -> ApiException.notFound("This invitation is invalid or has expired."));
    var tenant = tenants.findById(TenantContext.require()).orElseThrow();
    return new Preview(tenant.name(), row.email(), row.kind(), row.invitedBy(), users.findByEmail(row.email()).isPresent(), loginsHere());
  }

  /** The provider buttons this company allows, among those the install has set up. */
  List<String> loginsHere() {
    var settings = workspace.getIfAvailable();
    var policy = settings == null ? WorkspaceSettings.Policy.DEFAULT : settings.policy();
    return socialLogins.configured().stream().filter(policy::allowsLogin).toList();
  }

  /**
   * Accepts an invitation. A new person sets their name and password; someone who already has a
   * Company Brain login proves it with their existing password.
   */
  @Transactional
  public Accepted accept(String token, String name, String password) {
    var row = findUsable(token).orElseThrow(() -> ApiException.notFound("This invitation is invalid or has expired."));
    UUID tenantId = TenantContext.require();
    var existing = users.findByEmail(row.email());
    UUID userId;
    String displayName;
    boolean mfa;
    if (existing.isPresent()) {
      var u = existing.get();
      if (!passwords.matches(password, u.passwordHash())) {
        throw ApiException.unauthorized("That password doesn't match your existing Company Brain account.");
      }
      if (memberships.findByUser(u.id()).isPresent()) {
        throw ApiException.conflict("already_member", "You're already in this workspace.");
      }
      userId = u.id();
      displayName = u.name();
      mfa = u.mfaEnabled();
    } else {
      if (name == null || name.isBlank()) throw ApiException.badRequest("invalid_name", "Enter your name.");
      userId = users.create(row.email(), name, passwords.hash(password));
      displayName = name.strip();
      mfa = false;
    }
    return join(row, tenantId, userId, displayName, mfa);
  }

  /**
   * Accepts an invitation for someone Google or Microsoft vouched for (ADR 0053). It still opens only for the address it
   * was sent to: the provider's verified email must be that address. If the address already has an account, the provider
   * login must already be linked to it ({@code linkedUserId}); otherwise the person uses their password. With no account
   * yet, one is made without a password and {@code linkNew} links the login to it.
   */
  @Transactional
  public Accepted acceptProven(String token, SocialLogins.Identity who, @Nullable UUID linkedUserId, java.util.function.Consumer<UUID> linkNew) {
    var row = findUsable(token).orElseThrow(() -> ApiException.notFound("This invitation is invalid or has expired."));
    UUID tenantId = TenantContext.require();
    if (!who.emailVerified() || !who.email().equalsIgnoreCase(row.email().strip())) {
      throw new ApiException(HttpStatus.FORBIDDEN, "wrong_email",
          "This invitation is for " + row.email() + ". Use the " + SocialLogins.label(who.provider()) + " account with that address.");
    }
    var existing = users.findByEmail(row.email());
    UUID userId;
    String displayName;
    boolean mfa;
    if (existing.isPresent()) {
      var u = existing.get();
      if (!u.id().equals(linkedUserId)) {
        throw ApiException.conflict("use_password",
            "You already have a Company Brain account. Accept with its password, then link " + SocialLogins.label(who.provider()) + " in My account.");
      }
      if (memberships.findByUser(u.id()).isPresent()) throw ApiException.conflict("already_member", "You're already in this workspace.");
      userId = u.id();
      displayName = u.name();
      mfa = u.mfaEnabled();
    } else {
      if (linkedUserId != null) {
        throw ApiException.conflict("login_in_use", "That " + SocialLogins.label(who.provider()) + " account is linked to another Company Brain account.");
      }
      userId = users.create(row.email(), who.name(), null);
      linkNew.accept(userId);
      displayName = who.name().strip();
      mfa = false;
    }
    return join(row, tenantId, userId, displayName, mfa);
  }

  private Accepted join(Row row, UUID tenantId, UUID userId, String displayName, boolean mfa) {
    if ("member".equals(row.kind())) seats.requireRoom();
    UUID membershipId = memberships.create(tenantId, userId, row.kind());
    if (row.roleKey() != null) roles.assign(tenantId, Principal.membership(membershipId), row.roleKey(), Scope.TENANT);
    // Members are indexed with their new profile; guests have none, so index them here.
    if ("member".equals(row.kind())) org.createEmployeeProfile(tenantId, membershipId, displayName, row.job());
    else search.refreshPerson(membershipId);
    jdbc.sql("update invitations set status = 'accepted', accepted_at = now() where id = ?").param(row.id()).update();
    audit.recordAs("user", userId, displayName, "invitation.accepted", "membership", membershipId,
        Map.of("invitationId", row.id(), "kind", row.kind()));
    outbox.publish("member.joined", Map.of("membershipId", membershipId, "kind", row.kind()));
    notifications.notify(permissions.membersWithTenantPermission(Permissions.MEMBERS_MANAGE),
        com.companybrain.notifications.NotificationType.MEMBER_JOINED,
        displayName + " joined the workspace", displayName + " accepted an invitation as a " + row.kind() + ".",
        "/admin/members", membershipId);
    return new Accepted(userId, membershipId, displayName, row.email(), mfa);
  }

  static String normaliseEmail(String raw) {
    String email = raw == null ? "" : raw.strip();
    if (email.length() > 254 || !email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
      throw ApiException.badRequest("invalid_email", "Enter a valid email address.");
    }
    return email;
  }
}
