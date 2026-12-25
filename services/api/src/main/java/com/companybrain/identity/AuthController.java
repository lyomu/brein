package com.companybrain.identity;

import com.companybrain.search.SearchIndex;
import io.swagger.v3.oas.annotations.media.Schema;
import com.companybrain.shared.Nullable;
import com.companybrain.access.PermissionService;
import com.companybrain.access.Principal;
import com.companybrain.access.RoleAdministration;
import com.companybrain.access.Scope;
import com.companybrain.organisation.OrgStructure;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.RequestHost;
import com.companybrain.tenancy.SlugRules;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.tenancy.TenantProvisioning;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Tenant sign-up and sign-in.
 *
 * <p>Sign-up happens on the bare domain and creates a tenant; the browser is then handed to the
 * tenant's subdomain with a one-time token, because session cookies never cross subdomains.
 * Sign-in happens on the tenant's subdomain and only admits its members.
 */
@RestController
@RequestMapping("/api/v1/auth")
class AuthController {

  record SignupRequest(@NotBlank String organisationName, @NotBlank String subdomain, @NotBlank String name,
      @NotBlank String email, @NotBlank String password) {}

  record LoginRequest(@NotBlank String email, @NotBlank String password) {}

  record CodeRequest(@NotBlank String code) {}

  record TokenRequest(@NotBlank String token) {}

  record SwitchRequest(@NotBlank String slug) {}

  /** Either or both: a new display name, and a time zone (an IANA name such as Europe/Berlin; empty means the browser's). */
  record RenameRequest(@Nullable @jakarta.validation.constraints.Size(max = 120) String name,
      @Nullable @jakarta.validation.constraints.Size(max = 64) String timeZone) {}

  record ForgotPasswordRequest(@NotBlank String email) {}

  record ResetPasswordRequest(@NotBlank String token, @NotBlank String password) {}

  record ChangePasswordRequest(@NotBlank String currentPassword, @NotBlank String newPassword) {}

  record SignInResult(boolean mfaRequired) {}

  record Redirect(String url) {}

  record Availability(String subdomain, boolean available, @Nullable String reason) {}

  record MfaSetup(String secret, String otpauthUri) {}

  /** Shown once: store them somewhere safe. Each works once instead of an authenticator code. */
  record RecoveryCodeList(List<String> recoveryCodes) {}

  record Workspace(String slug, String name, @Schema(allowableValues = {"member", "guest"}) String kind, String url, boolean current) {}

  /** {@code termsToAccept} is the current terms version when this person is an owner who hasn't accepted it yet (ADR 0041 decision 23). */
  record Me(UserView user, TenantView tenant, List<String> roles, Set<String> permissions, List<Workspace> workspaces,
      @Nullable Terms.TermsVersion termsToAccept, @Nullable MeSupport support, @Nullable MeMfaNotice mfaNotice) {}

  /**
   * Set when the workspace requires two-step verification and this person hasn't turned it on (and didn't sign in
   * through single sign-on). Before the deadline it is a reminder; after it, only account settings work until they do.
   */
  record MeMfaNotice(@Nullable java.time.OffsetDateTime deadline, boolean blocked) {}

  /** Set when this is a Company Brain support session (ADR 0041 decision 30): read-only, these areas, until this time. */
  record MeSupport(String staffName, List<String> areas, java.time.OffsetDateTime endsAt, List<String> repairs,
      @Schema(allowableValues = {"grant", "break_glass"}) String kind) {}

  record TermsAcceptance(String version) {}

  record UserView(UUID id, UUID membershipId, String name, String email, @Schema(allowableValues = {"member", "guest", "support"}) String kind,
      boolean mfaEnabled, int recoveryCodesRemaining, @Nullable String timeZone) {}

  record TenantView(UUID id, String slug, String name, String plan) {}

  private final Users users;
  private final Memberships memberships;
  private final Passwords passwords;
  private final Totp totp;
  private final SecretBox secrets;
  private final SessionAuth sessions;
  private final LoginThrottle throttle;
  private final HandoffTokens handoffs;
  private final TenantProvisioning provisioning;
  private final TenantDirectory tenants;
  private final RoleAdministration roles;
  private final PermissionService permissions;
  private final OrgStructure org;
  private final CbProperties props;
  private final RecoveryCodes recoveryCodes;
  private final SecurityEvents events;
  private final PasswordResets resets;
  private final SearchIndex search;
  private final Sso sso;
  private final Terms terms;
  private final com.companybrain.tenancy.SignupSettings signupSettings;

  private final org.springframework.beans.factory.ObjectProvider<WorkspaceSettings> workspaceSettings;

  AuthController(Users users, Memberships memberships, Passwords passwords, Totp totp, SecretBox secrets,
      SessionAuth sessions, LoginThrottle throttle, HandoffTokens handoffs, TenantProvisioning provisioning,
      TenantDirectory tenants, RoleAdministration roles, PermissionService permissions, OrgStructure org,
      CbProperties props, RecoveryCodes recoveryCodes, SecurityEvents events, PasswordResets resets,
      SearchIndex search, Sso sso, Terms terms, com.companybrain.tenancy.SignupSettings signupSettings,
      org.springframework.beans.factory.ObjectProvider<WorkspaceSettings> workspaceSettings) {
    this.workspaceSettings = workspaceSettings;
    this.sso = sso;
    this.terms = terms;
    this.signupSettings = signupSettings;
    this.users = users;
    this.memberships = memberships;
    this.passwords = passwords;
    this.totp = totp;
    this.secrets = secrets;
    this.sessions = sessions;
    this.throttle = throttle;
    this.handoffs = handoffs;
    this.provisioning = provisioning;
    this.tenants = tenants;
    this.roles = roles;
    this.permissions = permissions;
    this.org = org;
    this.props = props;
    this.recoveryCodes = recoveryCodes;
    this.events = events;
    this.resets = resets;
    this.search = search;
  }

  /** Makes sure the XSRF-TOKEN cookie is set; the web app calls this once on load. */
  @GetMapping("/csrf")
  Map<String, String> csrf(CsrfToken token) {
    return Map.of("headerName", token.getHeaderName());
  }

  @GetMapping("/subdomains/{slug}")
  Availability availability(@PathVariable String slug) {
    try {
      String s = SlugRules.normalise(slug);
      boolean taken = tenants.slugTaken(s);
      return new Availability(s, !taken, taken ? "taken" : null);
    } catch (ApiException e) {
      return new Availability(slug, false, e.getMessage());
    }
  }

  /** Creates a tenant with the caller as its owner, then hands the browser to the new subdomain. */
  @PostMapping("/signup")
  @ResponseStatus(HttpStatus.CREATED)
  Redirect signup(@RequestBody SignupRequest req, HttpServletRequest http) {
    requireHost(http, RequestHost.Kind.ROOT);
    var settings = signupSettings.current();
    if (!settings.signupOpen()) {
      throw new ApiException(HttpStatus.FORBIDDEN, "signup_closed", "Sign-up is closed for now. Ask us for a workspace and we'll set one up for you.");
    }
    String email = Invitations.normaliseEmail(req.email());
    var existing = users.findByEmail(email);
    if (existing.isPresent() && !passwords.matches(req.password(), existing.get().passwordHash())) {
      // Same answer whether or not the email exists would be ideal, but sign-up must say something.
      throw ApiException.conflict("email_in_use", "That email already has an account. Enter its password to add a workspace.");
    }
    String hash = existing.isPresent() ? null : passwords.hash(req.password());
    UUID[] userId = new UUID[1];
    var created = provisioning.provision(req.organisationName(), req.subdomain(), settings.defaultPlan(), p -> {
      userId[0] = existing.map(Users.User::id).orElseGet(() -> users.create(email, req.name(), hash));
      UUID membershipId = memberships.create(p.tenantId(), userId[0], "member");
      roles.assign(p.tenantId(), Principal.membership(membershipId), "owner", Scope.TENANT);
      org.createEmployeeProfile(p.tenantId(), membershipId, null);
      // Creating the workspace accepts the terms shown on the sign-up form.
      terms.acceptCurrent(p.tenantId(), membershipId);
    });
    String token = handoffs.issue(userId[0], created.tenantId(), false);
    return new Redirect(props.tenantUrl(created.slug()) + "/signin?handoff=" + token);
  }

  @PostMapping("/login")
  SignInResult login(@RequestBody LoginRequest req, HttpServletRequest http, HttpServletResponse res) {
    requireHost(http, RequestHost.Kind.TENANT);
    String scope = TenantContext.require().toString();
    var policy = workspaceSettings.getIfAvailable();
    if (policy != null && !IpRules.allowed(policy.policy().ipAllow(), IpRules.clientIp(http, props))) {
      throw new ApiException(HttpStatus.FORBIDDEN, "ip_not_allowed", "This workspace only allows sign-in from its office network.");
    }
    throttle.check(scope, req.email());
    var user = users.findByEmail(req.email()).orElse(null);
    boolean ok = passwords.matches(req.password(), user == null ? null : user.passwordHash());
    var membership = ok ? memberships.findActiveByUser(user.id()).orElse(null) : null;
    if (membership == null) {
      throttle.failed(scope, req.email());
      throw ApiException.unauthorized("That email and password don't match an account in this workspace.");
    }
    if (sso.status().enforced() && !permissions.tenantRoles(membership.id()).contains("owner")) {
      throw new ApiException(HttpStatus.FORBIDDEN, "sso_required", "This workspace uses single sign-on. Use the single sign-on button instead.");
    }
    throttle.succeeded(scope, req.email());
    return establish(user, membership.id(), false, http, res);
  }

  @PostMapping("/mfa/verify")
  SignInResult verifyMfa(@RequestBody CodeRequest req, HttpServletRequest http, HttpServletResponse res) {
    var pending = CurrentUser.require();
    var user = users.findById(pending.id()).orElseThrow(() -> ApiException.unauthorized("Sign in again."));
    boolean recovery = RecoveryCodes.looksLikeRecoveryCode(req.code());
    boolean ok = user.mfaEnabled() && (recovery
        ? recoveryCodes.consume(user.id(), req.code())
        : totp.verify(secrets.open(user.mfaSecretEnc()), req.code()));
    if (!ok) {
      if (sessions.tooManyFailures(http)) {
        sessions.signOut(http);
        throw ApiException.unauthorized("Too many wrong codes. Sign in again.");
      }
      throw ApiException.badRequest("invalid_code",
          "That code isn't right. Use the 6-digit code from your authenticator app, or one of your recovery codes.");
    }
    if (recovery) {
      events.record("user.mfa_recovery_code_used", user.id(), user.name(), Map.of("remaining", recoveryCodes.remaining(user.id())));
    }
    sessions.signIn(http, res, pending, Authorities.TENANT_USER);
    users.touchLogin(user.id());
    return new SignInResult(false);
  }

  /** Starts authenticator-app enrolment: returns a new secret, kept pending until a code confirms it. */
  @PostMapping("/mfa/setup")
  MfaSetup setupMfa() {
    var me = CurrentUser.require();
    String secret = totp.newSecret();
    users.setPendingMfaSecret(me.id(), secrets.seal(secret));
    return new MfaSetup(secret, totp.otpauthUri(me.email(), secret, "Company Brain"));
  }

  /** Confirms enrolment with a first code and returns the recovery codes, once. */
  @PostMapping("/mfa/enable")
  RecoveryCodeList enableMfa(@RequestBody CodeRequest req) {
    var me = CurrentUser.require();
    var user = users.findById(me.id()).orElseThrow();
    if (user.mfaPendingSecretEnc() == null) throw ApiException.badRequest("no_setup", "Start setup first.");
    String secret = secrets.open(user.mfaPendingSecretEnc());
    if (!totp.verify(secret, req.code())) {
      throw ApiException.badRequest("invalid_code", "That code isn't right. Check your authenticator app and try again.");
    }
    users.enableMfa(user.id(), user.mfaPendingSecretEnc());
    events.record("user.mfa_enabled", user.id(), user.name(), Map.of());
    return new RecoveryCodeList(recoveryCodes.regenerate(user.id()));
  }

  /** Replaces the recovery codes (the old ones stop working) and returns the new set, once. */
  @PostMapping("/mfa/recovery-codes")
  RecoveryCodeList regenerateRecoveryCodes() {
    var me = CurrentUser.require();
    var user = users.findById(me.id()).orElseThrow();
    if (!user.mfaEnabled()) throw ApiException.badRequest("mfa_off", "Turn on two-step verification first.");
    events.record("user.mfa_recovery_codes_regenerated", user.id(), user.name(), Map.of());
    return new RecoveryCodeList(recoveryCodes.regenerate(user.id()));
  }

  /** Changes the signed-in person's display name or time zone, everywhere they're a member. */
  @PatchMapping("/me")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void rename(@Valid @RequestBody RenameRequest req) {
    var me = CurrentUser.require();
    if (req.name() == null && req.timeZone() == null) throw ApiException.badRequest("nothing_to_change", "Send a name or a time zone.");
    if (req.timeZone() != null) {
      String zone = req.timeZone().strip();
      if (!zone.isEmpty()) {
        try {
          zone = java.time.ZoneId.of(zone).getId();
        } catch (java.time.DateTimeException e) {
          throw ApiException.badRequest("bad_time_zone", "That isn't a time zone.");
        }
      }
      users.setTimeZone(me.id(), zone.isEmpty() ? null : zone);
    }
    if (req.name() != null) {
      if (req.name().isBlank()) throw ApiException.badRequest("bad_name", "Enter a name.");
      users.rename(me.id(), req.name().strip());
      events.record("user.renamed", me.id(), req.name().strip(), Map.of());
      search.refreshUserEverywhere(me.id());
    }
  }

  /** Emails a reset link if the address has an account here. Always answers 202, so it reveals nothing. */
  @PostMapping("/password/forgot")
  @ResponseStatus(HttpStatus.ACCEPTED)
  void forgotPassword(@RequestBody ForgotPasswordRequest req, HttpServletRequest http) {
    requireHost(http, RequestHost.Kind.TENANT);
    resets.request(Invitations.normaliseEmail(req.email()));
  }

  /** Sets a new password from an emailed link. Every existing session ends; sign in afterwards. */
  @PostMapping("/password/reset")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void resetPassword(@RequestBody ResetPasswordRequest req, HttpServletRequest http) {
    requireHost(http, RequestHost.Kind.TENANT);
    resets.reset(req.token(), req.password());
  }

  /** Changes the signed-in person's password. Their other sessions end; this one carries on. */
  @PostMapping("/password/change")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void changePassword(@RequestBody ChangePasswordRequest req, HttpServletRequest http, HttpServletResponse res) {
    var me = CurrentUser.require();
    var user = users.findById(me.id()).orElseThrow();
    if (!passwords.matches(req.currentPassword(), user.passwordHash())) {
      throw ApiException.badRequest("wrong_password", "Your current password isn't right.");
    }
    users.changePassword(user.id(), passwords.hash(req.newPassword()));
    // Stamp this session after the change so it survives; older ones are ended by SessionFreshnessFilter.
    sessions.signIn(http, res, me.resignedAt(users.credentialsChangedAt(user.id()).orElseThrow()), Authorities.TENANT_USER);
    events.record("user.password_changed", user.id(), user.name(), Map.of());
  }

  @PostMapping("/logout")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void logout(HttpServletRequest http) {
    sessions.signOut(http);
  }

  /** Completes a hand-off from sign-up or a workspace switch. */
  @PostMapping("/handoff")
  SignInResult handoff(@RequestBody TokenRequest req, HttpServletRequest http, HttpServletResponse res) {
    requireHost(http, RequestHost.Kind.TENANT);
    var h = handoffs.consume(req.token())
        .filter(x -> x.tenantId().equals(TenantContext.require()))
        .orElseThrow(() -> ApiException.unauthorized("This sign-in link has expired. Sign in with your password."));
    var user = users.findById(h.userId()).orElseThrow(() -> ApiException.unauthorized("Sign in with your password."));
    var membership = memberships.findActiveByUser(user.id())
        .orElseThrow(() -> ApiException.unauthorized("You're not a member of this workspace."));
    return establish(user, membership.id(), h.secondFactorDone(), http, res);
  }

  /** Moves a signed-in person to another of their workspaces (a new subdomain, so a new session). */
  @PostMapping("/switch")
  Redirect switchWorkspace(@RequestBody SwitchRequest req) {
    var me = CurrentUser.require();
    var target = users.tenantsOf(me.id()).stream().filter(t -> t.slug().equals(req.slug())).findFirst()
        .orElseThrow(() -> ApiException.notFound("You're not a member of that workspace."));
    var user = users.findById(me.id()).orElseThrow();
    String token = handoffs.issue(me.id(), target.tenantId(), user.mfaEnabled());
    return new Redirect(props.tenantUrl(target.slug()) + "/signin?handoff=" + token);
  }

  /** The signed-in person in this workspace, or 401. */
  @GetMapping("/me")
  Me me(HttpServletRequest http) {
    var supportSession = com.companybrain.shared.SupportContext.current();
    if (supportSession.isPresent()) return supportMe(supportSession.get());
    var auth = SecurityContextHolder.getContext().getAuthentication();
    var me = CurrentUser.get().filter(SessionUser::isTenantUser)
        .filter(u -> auth.getAuthorities().stream().anyMatch(a -> Authorities.TENANT_USER.equals(a.getAuthority())))
        .filter(u -> u.tenantId().equals(TenantContext.current().orElse(null)))
        .orElseThrow(() -> ApiException.unauthorized("Not signed in."));
    var user = users.findById(me.id()).orElseThrow(() -> ApiException.unauthorized("Not signed in."));
    var membership = memberships.findActiveByUser(me.id()).orElseThrow(() -> ApiException.unauthorized("Not signed in."));
    var tenant = tenants.findById(me.tenantId()).orElseThrow();
    var principal = Principal.membership(me.membershipId());
    var workspaces = users.tenantsOf(me.id()).stream()
        .map(t -> new Workspace(t.slug(), t.name(), t.kind(), props.tenantUrl(t.slug()), t.tenantId().equals(tenant.id())))
        .toList();
    return new Me(
        new UserView(user.id(), membership.id(), user.name(), user.email(), membership.kind(), user.mfaEnabled(),
            user.mfaEnabled() ? recoveryCodes.remaining(user.id()) : 0, users.timeZone(user.id())),
        new TenantView(tenant.id(), tenant.slug(), tenant.name(), tenant.plan()),
        permissions.tenantRoles(me.membershipId()), permissions.tenantPermissions(principal), workspaces,
        permissions.tenantRoles(me.membershipId()).contains("owner") ? terms.toAccept(me.membershipId()).orElse(null) : null, null,
        mfaNotice(user.mfaEnabled(), http));
  }

  private @Nullable MeMfaNotice mfaNotice(boolean mfaOn, HttpServletRequest http) {
    var provider = workspaceSettings.getIfAvailable();
    if (mfaOn || provider == null) return null;
    var policy = provider.policy();
    var session = http.getSession(false);
    if (!policy.requireMfa() || (session != null && Boolean.TRUE.equals(session.getAttribute(SessionFreshnessFilter.VIA_SSO)))) return null;
    var deadline = policy.mfaGraceUntil() == null ? null : java.time.OffsetDateTime.ofInstant(policy.mfaGraceUntil(), java.time.ZoneOffset.UTC);
    return new MeMfaNotice(deadline, policy.mfaEnforcedNow());
  }

  /** A support session: nobody in the workspace, no roles, and only what its areas open. */
  private Me supportMe(com.companybrain.shared.SupportContext.Session session) {
    var tenant = tenants.findById(session.tenantId()).orElseThrow();
    var name = "Company Brain support (" + session.staffName() + ")";
    return new Me(new UserView(session.id(), session.id(), name, "", "support", false, 0, null),
        new TenantView(tenant.id(), tenant.slug(), tenant.name(), tenant.plan()), List.of(),
        permissions.tenantPermissions(Principal.membership(session.id())), List.of(), null,
        new MeSupport(session.staffName(), session.areas().stream().sorted().toList(), session.endsAt(), session.repairs().stream().sorted().toList(),
            session.kind()), null);
  }

  /** An owner accepts the terms version they were shown. Allowed in read-only mode, so an owner is never stuck behind it. */
  @PostMapping("/terms/accept")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void acceptTerms(@RequestBody(required = false) @Nullable TermsAcceptance body) {
    var me = CurrentUser.get().filter(SessionUser::isTenantUser).orElseThrow(() -> ApiException.unauthorized("Not signed in."));
    terms.accept(me.membershipId(), body == null ? null : body.version());
  }

  private SignInResult establish(Users.User user, UUID membershipId, boolean secondFactorDone, HttpServletRequest http,
      HttpServletResponse res) {
    var principal = SessionUser.tenantUser(user.id(), TenantContext.require(), membershipId, user.name(), user.email());
    if (user.mfaEnabled() && !secondFactorDone) {
      sessions.signIn(http, res, principal, Authorities.MFA_PENDING);
      return new SignInResult(true);
    }
    sessions.signIn(http, res, principal, Authorities.TENANT_USER);
    users.touchLogin(user.id());
    return new SignInResult(false);
  }

  static void requireHost(HttpServletRequest http, RequestHost.Kind kind) {
    if (RequestHost.of(http).kind() != kind) {
      throw ApiException.badRequest("wrong_host", switch (kind) {
        case ROOT -> "Create workspaces from the main site.";
        case TENANT -> "Sign in from your workspace's address.";
        case PLATFORM -> "Use the platform admin address.";
        default -> "Wrong address.";
      });
    }
  }
}
