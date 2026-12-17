package com.companybrain.platform;

import io.swagger.v3.oas.annotations.media.Schema;
import com.companybrain.shared.Nullable;
import com.companybrain.identity.Invitations;
import com.companybrain.identity.LoginThrottle;
import com.companybrain.identity.Passwords;
import com.companybrain.identity.SecretBox;
import com.companybrain.identity.SessionAuth;
import com.companybrain.identity.Totp;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.SessionUser;
import com.companybrain.tenancy.RequestHost;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.tenancy.TenantProvisioning;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.NotBlank;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Operator console API. Every endpoint is only reachable on the platform host. */
@RestController
@RequestMapping("/api/v1/platform")
class PlatformController {
  record PlatformLoginRequest(@NotBlank String email, @NotBlank String password) {}

  record PlatformCodeRequest(@NotBlank String code) {}

  record PlatformSignInStep(@Schema(allowableValues = {"mfa", "enrol", "done"}) String next) {}

  record PlatformMfaSetup(String secret, String otpauthUri) {}

  record AdminView(UUID id, String name, String email) {}

  record TenantRow(UUID id, String slug, String name, String plan,
      @Schema(allowableValues = {"active", "suspended"}) String status, long members, OffsetDateTime createdAt,
      String url) {}

  record CreateTenant(@NotBlank String name, @NotBlank String subdomain, @NotBlank String ownerEmail,
      @Nullable String plan) {}

  record CreatedTenant(TenantRow tenant, String ownerInviteLink, boolean mailed) {}

  private final PlatformAdmins admins;
  private final Passwords passwords;
  private final Totp totp;
  private final SecretBox secrets;
  private final SessionAuth sessions;
  private final LoginThrottle throttle;
  private final TenantDirectory tenants;
  private final TenantProvisioning provisioning;
  private final Invitations invitations;
  private final JdbcClient jdbc;
  private final CbProperties props;

  PlatformController(PlatformAdmins admins, Passwords passwords, Totp totp, SecretBox secrets, SessionAuth sessions,
      LoginThrottle throttle, TenantDirectory tenants, TenantProvisioning provisioning, Invitations invitations,
      JdbcClient jdbc, CbProperties props) {
    this.admins = admins;
    this.passwords = passwords;
    this.totp = totp;
    this.secrets = secrets;
    this.sessions = sessions;
    this.throttle = throttle;
    this.tenants = tenants;
    this.provisioning = provisioning;
    this.invitations = invitations;
    this.jdbc = jdbc;
    this.props = props;
  }

  /**
   * Password step. The answer says what comes next: "mfa" (enter a code), "enrol" (set up an app)
   * or "done" (signed in; only when PLATFORM_REQUIRE_MFA is off).
   */
  @PostMapping("/auth/login")
  PlatformSignInStep login(@RequestBody PlatformLoginRequest req, HttpServletRequest http, HttpServletResponse res) {
    requirePlatformHost(http);
    throttle.check("platform", req.email());
    var admin = admins.findByEmail(req.email()).orElse(null);
    if (!passwords.matches(req.password(), admin == null ? null : admin.passwordHash())) {
      throttle.failed("platform", req.email());
      throw ApiException.unauthorized("That email and password don't match a platform admin.");
    }
    throttle.succeeded("platform", req.email());
    var principal = SessionUser.platformAdmin(admin.id(), admin.name(), admin.email());
    if (admin.mfaEnabled()) {
      sessions.signIn(http, res, principal, Authorities.MFA_PENDING);
      return new PlatformSignInStep("mfa");
    }
    if (!props.platform().mfaRequired()) {
      // Local development only (PLATFORM_REQUIRE_MFA=false): password alone signs in.
      sessions.signIn(http, res, principal, Authorities.PLATFORM_ADMIN);
      admins.touchLogin(admin.id());
      return new PlatformSignInStep("done");
    }
    sessions.signIn(http, res, principal, Authorities.MFA_SETUP_REQUIRED);
    return new PlatformSignInStep("enrol");
  }

  @PostMapping("/auth/mfa/verify")
  PlatformSignInStep verify(@RequestBody PlatformCodeRequest req, HttpServletRequest http, HttpServletResponse res) {
    var me = CurrentUser.require();
    var admin = admins.findById(me.id()).orElseThrow(() -> ApiException.unauthorized("Sign in again."));
    if (!admin.mfaEnabled() || !totp.verify(secrets.open(admin.mfaSecretEnc()), req.code())) {
      if (sessions.tooManyFailures(http)) {
        sessions.signOut(http);
        throw ApiException.unauthorized("Too many wrong codes. Sign in again.");
      }
      throw ApiException.badRequest("invalid_code", "That code isn't right.");
    }
    sessions.signIn(http, res, me, Authorities.PLATFORM_ADMIN);
    admins.touchLogin(admin.id());
    return new PlatformSignInStep("done");
  }

  @PostMapping("/auth/mfa/setup")
  PlatformMfaSetup setup() {
    var me = CurrentUser.require();
    String secret = totp.newSecret();
    admins.setPendingSecret(me.id(), secrets.seal(secret));
    return new PlatformMfaSetup(secret, totp.otpauthUri(me.email(), secret, "Company Brain admin"));
  }

  /** Confirms enrolment with a first code, which also completes sign-in. */
  @PostMapping("/auth/mfa/enable")
  PlatformSignInStep enable(@RequestBody PlatformCodeRequest req, HttpServletRequest http, HttpServletResponse res) {
    var me = CurrentUser.require();
    var admin = admins.findById(me.id()).orElseThrow();
    if (admin.mfaPendingSecretEnc() == null) throw ApiException.badRequest("no_setup", "Start setup first.");
    if (!totp.verify(secrets.open(admin.mfaPendingSecretEnc()), req.code())) {
      throw ApiException.badRequest("invalid_code", "That code isn't right.");
    }
    admins.enableMfa(admin.id(), admin.mfaPendingSecretEnc());
    sessions.signIn(http, res, me, Authorities.PLATFORM_ADMIN);
    admins.touchLogin(admin.id());
    return new PlatformSignInStep("done");
  }

  @PostMapping("/auth/logout")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void logout(HttpServletRequest http) {
    sessions.signOut(http);
  }

  @GetMapping("/auth/me")
  AdminView me(HttpServletRequest http) {
    requirePlatformHost(http);
    var auth = SecurityContextHolder.getContext().getAuthentication();
    var me = CurrentUser.get().filter(u -> u.kind() == SessionUser.Kind.PLATFORM_ADMIN)
        .filter(u -> auth.getAuthorities().stream().anyMatch(a -> Authorities.PLATFORM_ADMIN.equals(a.getAuthority())))
        .orElseThrow(() -> ApiException.unauthorized("Not signed in."));
    return new AdminView(me.id(), me.name(), me.email());
  }

  @GetMapping("/tenants")
  List<TenantRow> list() {
    Map<UUID, Long> counts = jdbc.sql("select tenant_id, members from cb_tenant_member_counts()")
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getLong(2))).list().stream()
        .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    return tenants.all().stream().map(t -> row(t, counts.getOrDefault(t.id(), 0L))).toList();
  }

  /** Creates a tenant and invites its first owner by email. */
  @PostMapping("/tenants")
  @ResponseStatus(HttpStatus.CREATED)
  CreatedTenant create(@RequestBody CreateTenant req) {
    Invitations.Created[] invite = new Invitations.Created[1];
    var p = provisioning.provision(req.name(), req.subdomain(), req.plan() == null ? "trial" : req.plan(),
        created -> invite[0] = invitations.inviteOwner(req.ownerEmail()));
    var t = tenants.findById(p.tenantId()).orElseThrow();
    return new CreatedTenant(row(t, 0), invite[0].link(), invite[0].mailed());
  }

  @PostMapping("/tenants/{id}/suspend")
  TenantRow suspend(@PathVariable UUID id) {
    provisioning.setStatus(id, false);
    return row(tenants.findById(id).orElseThrow(), -1);
  }

  @PostMapping("/tenants/{id}/reactivate")
  TenantRow reactivate(@PathVariable UUID id) {
    provisioning.setStatus(id, true);
    return row(tenants.findById(id).orElseThrow(), -1);
  }

  private TenantRow row(TenantDirectory.Tenant t, long members) {
    return new TenantRow(t.id(), t.slug(), t.name(), t.plan(), t.status(), members, t.createdAt(), props.tenantUrl(t.slug()));
  }

  private static void requirePlatformHost(HttpServletRequest http) {
    if (RequestHost.of(http).kind() != RequestHost.Kind.PLATFORM) {
      throw ApiException.notFound("Not found.");
    }
  }
}
