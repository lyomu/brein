package com.companybrain.identity;

import com.companybrain.tenancy.FeatureFlags;
import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import com.companybrain.tenancy.TenantDirectory;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Single sign-on with OpenID Connect (authorisation code flow with PKCE), one provider per workspace (ADR 0033).
 * Network calls to the provider happen outside database transactions.
 */
@Service
public class Sso {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final SecretBox secrets;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final CbProperties props;
  private final TenantDirectory tenants;
  private final ExternalMembers members;
  private final FeatureFlags flags;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  Sso(JdbcClient jdbc, PlatformTransactionManager txManager, SecretBox secrets, PermissionService permissions, AuditLog audit, CbProperties props,
      TenantDirectory tenants, ExternalMembers members, FeatureFlags flags) {
    this.flags = flags;
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.secrets = secrets;
    this.permissions = permissions;
    this.audit = audit;
    this.props = props;
    this.tenants = tenants;
    this.members = members;
  }

  public record Config(String issuer, String clientId, boolean hasSecret, List<String> allowedDomains, boolean provisionNewPeople, String defaultRole,
      boolean enabled, boolean enforced, String redirectUri, String scimBaseUrl) {}

  public record ConfigChange(String issuer, String clientId, @Nullable String clientSecret, @Nullable List<String> allowedDomains, @Nullable Boolean provisionNewPeople,
      @Nullable String defaultRole, @Nullable Boolean enabled, @Nullable Boolean enforced) {}

  public record SsoStatus(boolean enabled, boolean enforced) {}

  public record SignedIn(UUID userId, UUID membershipId, String name, String email) {}

  private record Row(String issuer, String clientId, String secretEnc, String authorizationEndpoint, String tokenEndpoint, String jwksUri,
      List<String> domains, boolean provision, String defaultRole, boolean enabled, boolean enforced) {}

  private String base() {
    return props.tenantUrl(tenants.findById(TenantContext.require()).orElseThrow().slug());
  }

  private Row row() {
    return jdbc.sql("select issuer, client_id, client_secret_enc, authorization_endpoint, token_endpoint, jwks_uri, allowed_domains, provision_new_people, default_role, enabled, enforced from sso_connections")
        .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
            List.of((String[]) rs.getArray(7).getArray()), rs.getBoolean(8), rs.getString(9), rs.getBoolean(10), rs.getBoolean(11)))
        .optional().orElse(null);
  }

  /** Public: does this workspace use single sign-on, and is the password form switched off for non-owners? */
  public SsoStatus status() {
    return tx.execute(s -> {
      var r = row();
      return new SsoStatus(r != null && r.enabled(), r != null && r.enabled() && r.enforced());
    });
  }

  public Config config() {
    // A support session the workspace opened its settings to may read it; the client secret is never sent to anyone (ADR 0041 decision 33).
    if (!com.companybrain.shared.SupportContext.opens(com.companybrain.shared.SupportContext.SETTINGS)) requireOwner();
    return tx.execute(s -> {
      var r = row();
      String redirect = base() + "/api/v1/auth/sso/callback";
      String scim = base() + "/api/v1/scim/v2";
      if (r == null) return new Config("", "", false, List.of(), false, "member", false, false, redirect, scim);
      return new Config(r.issuer(), r.clientId(), true, r.domains(), r.provision(), r.defaultRole(), r.enabled(), r.enforced(), redirect, scim);
    });
  }

  private void requireOwner() {
    if (!permissions.tenantRoles(CurrentUser.require().membershipId()).contains("owner")) throw ApiException.forbidden("Only an owner can change single sign-on.");
  }

  private String get(String url) {
    try {
      var res = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10)).header("Accept", "application/json").GET().build(),
          HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) throw new IOException("status " + res.statusCode());
      return res.body();
    } catch (IOException | IllegalArgumentException e) {
      throw ApiException.badRequest("provider_unreachable", "Could not read the sign-in provider's settings. Check the issuer address.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw ApiException.badRequest("provider_unreachable", "Could not read the sign-in provider's settings.");
    }
  }

  public Config save(ConfigChange c) {
    requireOwner();
    flags.require(FeatureFlags.SSO);
    String issuer = c.issuer() == null ? "" : c.issuer().strip().replaceAll("/+$", "");
    if (!issuer.matches("https?://.+") || c.clientId() == null || c.clientId().isBlank()) throw ApiException.badRequest("bad_provider", "Enter the provider's address and the client id.");
    var existing = tx.execute(s -> row());
    String secret = c.clientSecret() != null && !c.clientSecret().isBlank() ? c.clientSecret() : existing == null ? null : secrets.open(existing.secretEnc());
    if (secret == null) throw ApiException.badRequest("no_secret", "Enter the client secret.");
    var discovery = JSON.readTree(get(issuer + "/.well-known/openid-configuration"));
    String auth = discovery.path("authorization_endpoint").asString("");
    String token = discovery.path("token_endpoint").asString("");
    String jwks = discovery.path("jwks_uri").asString("");
    if (auth.isBlank() || token.isBlank() || jwks.isBlank()) throw ApiException.badRequest("bad_provider", "That address doesn't look like an OpenID Connect provider.");
    String role = c.defaultRole() == null || c.defaultRole().isBlank() ? "member" : c.defaultRole();
    if ("owner".equals(role)) throw ApiException.badRequest("bad_role", "New people can't be made owners automatically.");
    boolean provision = Boolean.TRUE.equals(c.provisionNewPeople());
    boolean enabled = Boolean.TRUE.equals(c.enabled());
    boolean enforced = Boolean.TRUE.equals(c.enforced());
    var domains = c.allowedDomains() == null ? List.<String>of() : c.allowedDomains().stream().map(d -> d.strip().toLowerCase(java.util.Locale.ROOT)).filter(d -> !d.isEmpty()).toList();
    if (provision && domains.isEmpty()) throw ApiException.badRequest("no_domains", "To create people automatically, list the email domains you trust.");
    tx.executeWithoutResult(s -> {
      if (!jdbc.sql("select count(*) from roles where key = ?").param(role).query(Integer.class).single().equals(1)) throw ApiException.badRequest("unknown_role", "That default role doesn't exist.");
      jdbc.sql("""
              insert into sso_connections (tenant_id, issuer, client_id, client_secret_enc, authorization_endpoint, token_endpoint, jwks_uri, allowed_domains,
                provision_new_people, default_role, enabled, enforced, updated_by)
              values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              on conflict (tenant_id) do update set issuer = excluded.issuer, client_id = excluded.client_id, client_secret_enc = excluded.client_secret_enc,
                authorization_endpoint = excluded.authorization_endpoint, token_endpoint = excluded.token_endpoint, jwks_uri = excluded.jwks_uri,
                allowed_domains = excluded.allowed_domains, provision_new_people = excluded.provision_new_people, default_role = excluded.default_role,
                enabled = excluded.enabled, enforced = excluded.enforced, updated_by = excluded.updated_by, updated_at = now()""")
          .params(TenantContext.require(), issuer, c.clientId().strip(), secrets.seal(secret), auth, token, jwks, domains.toArray(new String[0]),
              provision, role, enabled, enabled && enforced, CurrentUser.require().membershipId()).update();
      audit.record("sso.configured", "workspace", TenantContext.require(), Map.of("issuer", issuer, "enabled", enabled, "enforced", enabled && enforced));
    });
    return config();
  }

  public void remove() {
    requireOwner();
    tx.executeWithoutResult(s -> {
      jdbc.sql("delete from sso_connections").update();
      audit.record("sso.removed", "workspace", TenantContext.require(), Map.of());
    });
  }

  /** The address to send the browser to at the provider. */
  public String start() {
    return tx.execute(s -> {
      var r = row();
      if (r == null || !r.enabled()) throw ApiException.notFound("Single sign-on is not set up for this workspace.");
      String state = Tokens.random();
      String nonce = Tokens.random();
      String verifier = Tokens.random() + Tokens.random();
      jdbc.sql("delete from sso_states where created_at < now() - interval '1 hour'").update();
      jdbc.sql("insert into sso_states (state, tenant_id, nonce, code_verifier) values (?, ?, ?, ?)").params(state, TenantContext.require(), nonce, verifier).update();
      String challenge;
      try {
        challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
      } catch (java.security.NoSuchAlgorithmException e) {
        throw new IllegalStateException(e);
      }
      String sep = r.authorizationEndpoint().contains("?") ? "&" : "?";
      return r.authorizationEndpoint() + sep + "response_type=code&scope=" + enc("openid email profile") + "&client_id=" + enc(r.clientId())
          + "&redirect_uri=" + enc(base() + "/api/v1/auth/sso/callback") + "&state=" + enc(state) + "&nonce=" + enc(nonce)
          + "&code_challenge=" + enc(challenge) + "&code_challenge_method=S256";
    });
  }

  private static String enc(String v) {
    return URLEncoder.encode(v, StandardCharsets.UTF_8);
  }

  /** Finishes a sign-in: checks the state, trades the code, verifies the ID token, then finds or creates the person. */
  public SignedIn callback(String code, String state) {
    var pending = tx.execute(s -> {
      var st = jdbc.sql("delete from sso_states where state = ? and created_at > now() - interval '10 minutes' returning nonce, code_verifier").param(state == null ? "" : state)
          .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional();
      return st.isEmpty() ? null : new Object[] {st.get(), row()};
    });
    if (pending == null || pending[1] == null || code == null || code.isBlank()) throw ApiException.unauthorized("This sign-in link expired. Start again.");
    String[] st = (String[]) pending[0];
    Row r = (Row) pending[1];
    if (!r.enabled()) throw ApiException.unauthorized("Single sign-on is switched off.");
    String body = "grant_type=authorization_code&code=" + enc(code) + "&redirect_uri=" + enc(base() + "/api/v1/auth/sso/callback") + "&client_id=" + enc(r.clientId())
        + "&client_secret=" + enc(secrets.open(r.secretEnc())) + "&code_verifier=" + enc(st[1]);
    String idToken;
    String jwks;
    try {
      var res = http.send(HttpRequest.newBuilder(URI.create(r.tokenEndpoint())).timeout(Duration.ofSeconds(10)).header("Content-Type", "application/x-www-form-urlencoded")
          .header("Accept", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) throw ApiException.unauthorized("The sign-in provider refused the sign-in.");
      idToken = JSON.readTree(res.body()).path("id_token").asString("");
      jwks = get(r.jwksUri());
    } catch (IOException e) {
      throw ApiException.unauthorized("The sign-in provider could not be reached.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw ApiException.unauthorized("The sign-in provider could not be reached.");
    }
    var claims = OidcTokens.verify(idToken, jwks, r.issuer(), r.clientId(), st[0], Instant.now());
    return tx.execute(s -> {
      var found = members.find(claims.email());
      if (found.isPresent() && found.get().active()) {
        audit.recordAs("user", found.get().userId(), found.get().name(), "sso.signed_in", "membership", found.get().membershipId(), Map.of());
        return new SignedIn(found.get().userId(), found.get().membershipId(), found.get().name(), found.get().email());
      }
      String domain = claims.email().substring(claims.email().indexOf('@') + 1);
      if (found.isPresent() || !r.provision() || !r.domains().contains(domain)) {
        throw ApiException.forbidden("Your account isn't a member of this workspace. Ask an admin to add you.");
      }
      var made = members.provision(claims.email(), claims.name(), r.defaultRole(), "single sign-on");
      audit.recordAs("user", made.userId(), made.name(), "sso.signed_in", "membership", made.membershipId(), Map.of("provisioned", true));
      return new SignedIn(made.userId(), made.membershipId(), made.name(), made.email());
    });
  }
}
