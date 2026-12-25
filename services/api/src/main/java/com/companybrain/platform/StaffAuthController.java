package com.companybrain.platform;

import com.companybrain.identity.LoginThrottle;
import com.companybrain.identity.Passwords;
import com.companybrain.identity.SecretBox;
import com.companybrain.identity.SessionAuth;
import com.companybrain.identity.Totp;
import com.companybrain.platform.StaffAccounts.Staff;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.tenancy.Licence;
import com.companybrain.tenancy.RequestHost;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Getting into the console: password, second factor, invitations and password resets. Only on the platform host. */
@RestController
@RequestMapping("/api/v1/platform/auth")
class StaffAuthController {
  record PlatformLoginRequest(@NotBlank String email, @NotBlank String password) {}

  record PlatformCodeRequest(@NotBlank String code) {}

  /** Recovery codes come back once, straight after two-step is set up. */
  record PlatformSignInStep(@Schema(allowableValues = {"mfa", "enrol", "done"}) String next, @Nullable List<String> recoveryCodes) {
    PlatformSignInStep(String next) {
      this(next, null);
    }
  }

  record PlatformMfaSetup(String secret, String otpauthUri) {}

  record StaffForgotPassword(@NotBlank String email) {}

  record StaffResetPassword(@NotBlank String token, @NotBlank String password) {}

  record StaffAcceptInvitation(@NotBlank String token, @NotBlank String name, @NotBlank String password) {}

  record AdminView(UUID id, String name, String email, @Schema(allowableValues = {"owner", "support", "billing", "read_only"}) String role,
      List<StaffPermission> permissions, boolean twoStep, int recoveryCodesLeft,
      @Schema(description = "True on a self-hosted install: billing, revenue and licence records are hidden.") boolean selfHosted) {}

  private final StaffAccounts accounts;
  private final StaffTeam team;
  private final StaffRecovery recovery;
  private final StaffAudit audit;
  private final Passwords passwords;
  private final Totp totp;
  private final SecretBox secrets;
  private final SessionAuth sessions;
  private final LoginThrottle throttle;
  private final CbProperties props;
  private final Licence licence;

  StaffAuthController(StaffAccounts accounts, StaffTeam team, StaffRecovery recovery, StaffAudit audit, Passwords passwords, Totp totp, SecretBox secrets,
      SessionAuth sessions, LoginThrottle throttle, CbProperties props, Licence licence) {
    this.accounts = accounts;
    this.team = team;
    this.recovery = recovery;
    this.audit = audit;
    this.passwords = passwords;
    this.totp = totp;
    this.secrets = secrets;
    this.sessions = sessions;
    this.throttle = throttle;
    this.props = props;
    this.licence = licence;
  }

  /**
   * Password step. The answer says what comes next: "mfa" (enter a code), "enrol" (set up an app)
   * or "done" (signed in; only when PLATFORM_REQUIRE_MFA is off).
   */
  @PostMapping("/login")
  PlatformSignInStep login(@RequestBody PlatformLoginRequest req, HttpServletRequest http, HttpServletResponse res) {
    requirePlatformHost(http);
    throttle.check("platform", req.email());
    var staff = accounts.findByEmail(req.email()).orElse(null);
    boolean ok = passwords.matches(req.password(), staff == null ? null : staff.passwordHash());
    if (!ok || !staff.active()) {
      throttle.failed("platform", req.email());
      if (staff != null) audit.recordAs(StaffRecovery.actor(staff), "staff.sign_in_failed", null, staff.email(), null, null, null);
      throw ApiException.unauthorized("That email and password don't match a staff account.");
    }
    throttle.succeeded("platform", req.email());
    return begin(staff, http, res);
  }

  private PlatformSignInStep begin(Staff staff, HttpServletRequest http, HttpServletResponse res) {
    var principal = SessionUser.platformAdmin(staff.id(), staff.name(), staff.email());
    if (staff.mfaEnabled()) {
      sessions.signIn(http, res, principal, Authorities.MFA_PENDING);
      return new PlatformSignInStep("mfa");
    }
    if (!props.platform().mfaRequired()) {
      // Local development only (PLATFORM_REQUIRE_MFA=false): password alone signs in.
      return finish(staff, principal, null, http, res);
    }
    sessions.signIn(http, res, principal, Authorities.MFA_SETUP_REQUIRED);
    return new PlatformSignInStep("enrol");
  }

  private PlatformSignInStep finish(Staff staff, SessionUser principal, @Nullable List<String> codes, HttpServletRequest http, HttpServletResponse res) {
    sessions.signIn(http, res, principal, Authorities.PLATFORM_ADMIN);
    StaffGuard.markFresh(http);
    accounts.touchLogin(staff.id());
    audit.recordAs(StaffRecovery.actor(staff), "staff.signed_in", null, staff.email(), null, null, null);
    return new PlatformSignInStep("done", codes);
  }

  /** The second step: a code from the authenticator app, or one of the recovery codes. */
  @PostMapping("/mfa/verify")
  PlatformSignInStep verify(@RequestBody PlatformCodeRequest req, HttpServletRequest http, HttpServletResponse res) {
    var me = CurrentUser.require();
    var staff = accounts.active(me.id()).orElseThrow(() -> ApiException.unauthorized("Sign in again."));
    String code = req.code() == null ? "" : req.code();
    boolean recovered = staff.mfaEnabled() && recovery.consume(staff.id(), code);
    if (!recovered && !(staff.mfaEnabled() && totp.verify(secrets.open(staff.mfaSecretEnc()), code))) {
      audit.recordAs(StaffRecovery.actor(staff), "staff.sign_in_failed", null, staff.email(), null, null, null);
      if (sessions.tooManyFailures(http)) {
        sessions.signOut(http);
        throw ApiException.unauthorized("Too many wrong codes. Sign in again.");
      }
      throw ApiException.badRequest("invalid_code", "That code isn't right.");
    }
    if (recovered) audit.recordAs(StaffRecovery.actor(staff), "staff.recovery_code_used", null, staff.email(), null, null, null);
    return finish(staff, me, null, http, res);
  }

  @PostMapping("/mfa/setup")
  PlatformMfaSetup setup() {
    var me = CurrentUser.require();
    String secret = totp.newSecret();
    accounts.setPendingSecret(me.id(), secrets.seal(secret));
    return new PlatformMfaSetup(secret, totp.otpauthUri(me.email(), secret, "Company Brain admin"));
  }

  /** Confirms enrolment with a first code, which also completes sign-in. */
  @PostMapping("/mfa/enable")
  PlatformSignInStep enable(@RequestBody PlatformCodeRequest req, HttpServletRequest http, HttpServletResponse res) {
    var me = CurrentUser.require();
    var staff = accounts.active(me.id()).orElseThrow(() -> ApiException.unauthorized("Sign in again."));
    if (staff.mfaPendingSecretEnc() == null) throw ApiException.badRequest("no_setup", "Start setup first.");
    if (!totp.verify(secrets.open(staff.mfaPendingSecretEnc()), req.code())) throw ApiException.badRequest("invalid_code", "That code isn't right.");
    accounts.enableMfa(staff.id(), staff.mfaPendingSecretEnc());
    audit.recordAs(StaffRecovery.actor(staff), "staff.two_step_enabled", null, staff.email(), null, null, null);
    return finish(staff, me, recovery.regenerate(staff.id()), http, res);
  }

  @PostMapping("/logout")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void logout(HttpServletRequest http) {
    sessions.signOut(http);
  }

  @GetMapping("/me")
  AdminView me(HttpServletRequest http) {
    requirePlatformHost(http);
    var auth = SecurityContextHolder.getContext().getAuthentication();
    var me = CurrentUser.get().filter(u -> u.kind() == SessionUser.Kind.PLATFORM_ADMIN)
        .filter(u -> auth.getAuthorities().stream().anyMatch(a -> Authorities.PLATFORM_ADMIN.equals(a.getAuthority())))
        .flatMap(u -> accounts.active(u.id())).orElseThrow(() -> ApiException.unauthorized("Not signed in."));
    return new AdminView(me.id(), me.name(), me.email(), me.role().key(), List.copyOf(me.role().permissions()), me.mfaEnabled(), recovery.remaining(me.id()), licence.selfHosted());
  }

  /** Always answers the same, so it doesn't reveal who has a staff account. */
  @PostMapping("/password/forgot")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void forgot(@RequestBody StaffForgotPassword req, HttpServletRequest http) {
    requirePlatformHost(http);
    recovery.requestReset(req.email());
  }

  @PostMapping("/password/reset")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void reset(@RequestBody StaffResetPassword req, HttpServletRequest http) {
    requirePlatformHost(http);
    recovery.reset(req.token(), req.password());
  }

  /** Creates the account from an invitation and carries straight on to setting up two-step. */
  @PostMapping("/invitations/accept")
  PlatformSignInStep accept(@RequestBody StaffAcceptInvitation req, HttpServletRequest http, HttpServletResponse res) {
    requirePlatformHost(http);
    return begin(team.accept(req.token(), req.name(), req.password()), http, res);
  }

  static void requirePlatformHost(HttpServletRequest http) {
    if (RequestHost.of(http).kind() != RequestHost.Kind.PLATFORM) throw ApiException.notFound("Not found.");
  }
}
