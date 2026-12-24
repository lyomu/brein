package com.companybrain.platform;

import com.companybrain.identity.LoginThrottle;
import com.companybrain.identity.Passwords;
import com.companybrain.identity.RecoveryCodes;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Tokens;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Ways back in for the platform team: ten single-use recovery codes, and a password reset by email that keeps two-step on. */
@Service
class StaffRecovery {
  private static final Duration RESET_VALID_FOR = Duration.ofHours(1);
  private static final String SCOPE = "platform-reset";

  private final PlatformDb db;
  private final StaffAccounts accounts;
  private final StaffAudit audit;
  private final Passwords passwords;
  private final LoginThrottle throttle;
  private final Mailer mailer;
  private final CbProperties props;

  StaffRecovery(PlatformDb db, StaffAccounts accounts, StaffAudit audit, Passwords passwords, LoginThrottle throttle, Mailer mailer, CbProperties props) {
    this.db = db;
    this.accounts = accounts;
    this.audit = audit;
    this.passwords = passwords;
    this.throttle = throttle;
    this.mailer = mailer;
    this.props = props;
  }

  /** Replaces any existing codes with ten new ones, returned once in plain text. */
  List<String> regenerate(UUID staffId) {
    var codes = RecoveryCodes.newCodes();
    db.inTx(() -> {
      db.jdbc().sql("delete from platform.staff_recovery_codes where staff_id = ?").param(staffId).update();
      for (String c : codes) {
        db.jdbc().sql("insert into platform.staff_recovery_codes (staff_id, code_hash) values (?, ?)").params(staffId, RecoveryCodes.hash(c)).update();
      }
    });
    return codes;
  }

  boolean consume(UUID staffId, String code) {
    return RecoveryCodes.looksLikeRecoveryCode(code)
        && db.jdbc().sql("update platform.staff_recovery_codes set used_at = now() where staff_id = ? and code_hash = ? and used_at is null")
            .params(staffId, RecoveryCodes.hash(code)).update() == 1;
  }

  int remaining(UUID staffId) {
    return db.jdbc().sql("select count(*) from platform.staff_recovery_codes where staff_id = ? and used_at is null").param(staffId).query(Integer.class).single();
  }

  /** Emails a reset link if the address belongs to an active staff account. The answer is the same either way. */
  void requestReset(String email) {
    String asked = email == null ? "" : email;
    throttle.check(SCOPE, asked);
    throttle.failed(SCOPE, asked); // counts requests: at most 10 in 15 minutes
    var staff = accounts.findByEmail(asked).filter(StaffAccounts.Staff::active).orElse(null);
    if (staff == null) return;
    String token = Tokens.random();
    db.inTx(() -> {
      db.jdbc().sql("insert into platform.staff_password_resets (id, staff_id, token_hash, expires_at) values (?, ?, ?, ?)")
          .params(UUID.randomUUID(), staff.id(), Tokens.sha256(token), OffsetDateTime.now().plus(RESET_VALID_FOR)).update();
      audit.recordAs(actor(staff), "staff.password_reset_requested", null, staff.email(), null, null, null);
    });
    mailer.send(staff.email(), "Reset your Company Brain staff password", "Choose a new password: " + props.platformUrl() + "/reset-password?token=" + token
        + "\n\nThe link works once and expires in an hour. You will still need your authenticator app.\n\nIf you didn't ask for this, tell an Owner.");
  }

  void reset(String token, String newPassword) {
    String hash = passwords.hash(newPassword);
    var staff = db.inTx(() -> {
      UUID id = db.jdbc().sql("update platform.staff_password_resets set used_at = now() where token_hash = ? and used_at is null and expires_at > now() returning staff_id")
          .param(Tokens.sha256(token == null ? "" : token)).query(UUID.class).optional()
          .orElseThrow(() -> ApiException.badRequest("invalid_reset_link", "This reset link is invalid or has expired. Ask for a new one."));
      var s = accounts.active(id).orElseThrow(() -> ApiException.badRequest("invalid_reset_link", "This reset link is invalid or has expired. Ask for a new one."));
      db.jdbc().sql("update platform.staff_password_resets set used_at = now() where staff_id = ? and used_at is null").param(id).update();
      accounts.changePassword(id, hash);
      accounts.endSessions(id);
      audit.recordAs(actor(s), "staff.password_reset", null, s.email(), null, null, null);
      return s;
    });
    throttle.succeeded("platform", staff.email());
  }

  static StaffAudit.Actor actor(StaffAccounts.Staff s) {
    return new StaffAudit.Actor(s.id(), s.name(), s.role().key());
  }
}
