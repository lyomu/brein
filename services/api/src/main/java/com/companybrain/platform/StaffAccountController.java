package com.companybrain.platform;

import com.companybrain.identity.LoginThrottle;
import com.companybrain.identity.Passwords;
import com.companybrain.identity.SecretBox;
import com.companybrain.identity.SessionAuth;
import com.companybrain.identity.Totp;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CurrentUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** A signed-in staff member's own account. */
@RestController
@RequestMapping("/api/v1/platform/account")
class StaffAccountController {
  /** An authenticator code, or the password for an account without two-step (local development). */
  record StaffConfirm(@NotBlank String code) {}

  record StaffChangePassword(@NotBlank String currentPassword, @NotBlank String newPassword) {}

  record StaffRecoveryCodes(List<String> recoveryCodes) {}

  private static final String SCOPE = "platform-confirm";

  private final StaffAccounts accounts;
  private final StaffRecovery recovery;
  private final StaffAudit audit;
  private final Passwords passwords;
  private final Totp totp;
  private final SecretBox secrets;
  private final SessionAuth sessions;
  private final LoginThrottle throttle;
  private final PlatformDb db;

  StaffAccountController(StaffAccounts accounts, StaffRecovery recovery, StaffAudit audit, Passwords passwords, Totp totp, SecretBox secrets,
      SessionAuth sessions, LoginThrottle throttle, PlatformDb db) {
    this.accounts = accounts;
    this.recovery = recovery;
    this.audit = audit;
    this.passwords = passwords;
    this.totp = totp;
    this.secrets = secrets;
    this.sessions = sessions;
    this.throttle = throttle;
    this.db = db;
  }

  private StaffAccounts.Staff me() {
    return accounts.active(CurrentUser.require().id()).orElseThrow(() -> ApiException.unauthorized("Sign in again."));
  }

  /** Unlocks sensitive actions in this session for five minutes. */
  @PostMapping("/confirm")
  @StaffOnly(StaffPermission.VIEW)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void confirm(@RequestBody StaffConfirm req, HttpServletRequest http) {
    var me = me();
    throttle.check(SCOPE, me.email());
    String code = req.code() == null ? "" : req.code();
    boolean ok = me.mfaEnabled() ? totp.verify(secrets.open(me.mfaSecretEnc()), code) : passwords.matches(code, me.passwordHash());
    if (!ok) {
      throttle.failed(SCOPE, me.email());
      throw ApiException.badRequest("invalid_code", me.mfaEnabled() ? "That code isn't right." : "That password isn't right.");
    }
    throttle.succeeded(SCOPE, me.email());
    StaffGuard.markFresh(http);
  }

  /** Ends every other session; this one carries on. */
  @PostMapping("/password")
  @StaffOnly(StaffPermission.VIEW)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void password(@RequestBody StaffChangePassword req, HttpServletRequest http, HttpServletResponse res) {
    var me = me();
    throttle.check(SCOPE, me.email());
    if (!passwords.matches(req.currentPassword(), me.passwordHash())) {
      throttle.failed(SCOPE, me.email());
      throw ApiException.badRequest("wrong_password", "Your current password isn't right.");
    }
    throttle.succeeded(SCOPE, me.email());
    String hash = passwords.hash(req.newPassword());
    var now = db.inTx(() -> {
      accounts.changePassword(me.id(), hash);
      audit.record("staff.password_changed", null, me.email(), null, null, null);
      return accounts.endSessions(me.id());
    });
    sessions.signIn(http, res, CurrentUser.require().resignedAt(now), Authorities.PLATFORM_ADMIN);
  }

  @PostMapping("/recovery-codes")
  @StaffOnly(value = StaffPermission.VIEW, freshCode = true)
  StaffRecoveryCodes recoveryCodes() {
    var me = me();
    if (!me.mfaEnabled()) throw ApiException.badRequest("mfa_off", "Two-step verification is off, so there is nothing to recover.");
    return db.inTx(() -> {
      audit.record("staff.recovery_codes_replaced", null, me.email(), null, null, null);
      return new StaffRecoveryCodes(recovery.regenerate(me.id()));
    });
  }

  @PostMapping("/sessions/end-others")
  @StaffOnly(StaffPermission.VIEW)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void endOthers(HttpServletRequest http, HttpServletResponse res) {
    var me = me();
    var now = db.inTx(() -> {
      audit.record("staff.sessions_ended", null, me.email(), null, null, null);
      return accounts.endSessions(me.id());
    });
    sessions.signIn(http, res, CurrentUser.require().resignedAt(now), Authorities.PLATFORM_ADMIN);
  }
}
