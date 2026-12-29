package com.companybrain.identity;

import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import com.companybrain.tenancy.FeatureFlags;
import com.companybrain.tenancy.TenantDirectory;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Single sign-on, one provider per workspace (ADR 0033): OpenID Connect (authorisation code flow with PKCE) or SAML 2.0
 * (see {@link SamlMessages}). A connection can only be switched on after a test sign-in has worked since its provider
 * settings last changed. Owners can always use their password, so a broken provider never locks a workspace out. People
 * whose address is on a verified domain (or an allowed one) can be created on first sign-in, and the provider's groups
 * can give them roles. Network calls to the provider happen outside database transactions.
 */
@Service
public class Sso {
  private static final JsonMapper JSON = JsonMapper.builder().build();
  static final Set<String> PRESETS = Set.of("okta", "entra", "google", "onelogin", "jumpcloud", "keycloak", "generic");

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final SecretBox secrets;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final CbProperties props;
  private final TenantDirectory tenants;
  private final ExternalMembers members;
  private final FeatureFlags flags;
  private final SsoDomains domains;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  Sso(JdbcClient jdbc, PlatformTransactionManager txManager, SecretBox secrets, PermissionService permissions, AuditLog audit, CbProperties props,
      TenantDirectory tenants, ExternalMembers members, FeatureFlags flags, SsoDomains domains) {
    this.flags = flags;
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.secrets = secrets;
    this.permissions = permissions;
    this.audit = audit;
    this.props = props;
    this.tenants = tenants;
    this.members = members;
    this.domains = domains;
  }

  public record GroupRole(String group, String role) {}

  public record CertificateInfo(String fingerprint, String subject, OffsetDateTime notAfter, boolean expired) {}

  public record Config(String protocol, String preset, String issuer, String clientId, boolean hasSecret, String samlSsoUrl, List<CertificateInfo> samlCertificates,
      @Nullable String metadataUrl, List<String> allowedDomains, boolean provisionNewPeople, String defaultRole, List<GroupRole> groupRoles,
      boolean enabled, boolean enforced, @Nullable OffsetDateTime testedAt, String redirectUri, String scimBaseUrl, String spEntityId, String acsUrl,
      String spMetadataUrl, List<SsoDomains.SsoDomain> domains) {}

  /**
   * protocol oidc (the default) or saml. For SAML give one of: the provider's metadata (samlMetadataXml), its metadata
   * address (samlMetadataUrl), or issuer + samlSsoUrl + samlCertificate.
   */
  public record ConfigChange(@Nullable String protocol, @Nullable String preset, @Nullable String issuer, @Nullable String clientId, @Nullable String clientSecret,
      @Nullable String samlMetadataXml, @Nullable String samlMetadataUrl, @Nullable String samlSsoUrl, @Nullable String samlCertificate,
      @Nullable List<String> allowedDomains, @Nullable Boolean provisionNewPeople, @Nullable String defaultRole, @Nullable List<GroupRole> groupRoles,
      @Nullable Boolean enabled, @Nullable Boolean enforced) {}

  public record SsoStatus(boolean enabled, boolean enforced) {}

  public record SignedIn(UUID userId, UUID membershipId, String name, String email) {}

  public record TestStart(String url) {}

  public record TestResult(UUID id, boolean ok, @Nullable String email, @Nullable String name, List<String> groups, String detail, OffsetDateTime createdAt) {}

  /** How a sign-in round trip ended: someone signed in, or a test that was recorded. */
  public record Finished(@Nullable SignedIn signedIn, @Nullable UUID testId) {}

  private record Row(String protocol, String preset, String issuer, @Nullable String clientId, @Nullable String secretEnc, String authorizationEndpoint,
      @Nullable String tokenEndpoint, @Nullable String jwksUri, List<String> certificates, @Nullable String metadataUrl, List<String> domains, boolean provision,
      String defaultRole, List<GroupRole> groupRoles, boolean enabled, boolean enforced, @Nullable OffsetDateTime testedAt) {}

  /** Each company's single sign-on answers under its own path on the shared address (ADR 0052 point 6). */
  private String base() {
    return props.workspaceApiUrl(tenants.findById(TenantContext.require()).orElseThrow().slug());
  }

  private String spEntityId() {
    return base() + "/auth/sso/saml/metadata";
  }

  private String acsUrl() {
    return base() + "/auth/sso/saml/acs";
  }

  private String redirectUri() {
    return base() + "/auth/sso/callback";
  }

  private static List<String> array(java.sql.Array a) throws java.sql.SQLException {
    return a == null ? List.of() : List.of((String[]) a.getArray());
  }

  private Row row() {
    return jdbc.sql("""
        select protocol, preset, issuer, client_id, client_secret_enc, authorization_endpoint, token_endpoint, jwks_uri, saml_certificates, metadata_url,
               allowed_domains, provision_new_people, default_role, group_roles::text, enabled, enforced, tested_at
          from sso_connections""")
        .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
            rs.getString(8), array(rs.getArray(9)), rs.getString(10), array(rs.getArray(11)), rs.getBoolean(12), rs.getString(13), groupRoles(rs.getString(14)),
            rs.getBoolean(15), rs.getBoolean(16), rs.getObject(17, OffsetDateTime.class)))
        .optional().orElse(null);
  }

  private static List<GroupRole> groupRoles(@Nullable String json) {
    if (json == null) return List.of();
    var out = new ArrayList<GroupRole>();
    for (JsonNode n : JSON.readTree(json)) out.add(new GroupRole(n.path("group").asString(""), n.path("role").asString("")));
    return out;
  }

  /** Public: does this workspace use single sign-on, and is the password form switched off for non-owners? */
  public SsoStatus status() {
    return tx.execute(s -> {
      var r = row();
      return new SsoStatus(r != null && r.enabled(), r != null && r.enabled() && r.enforced());
    });
  }

  static CertificateInfo info(String encoded) {
    X509Certificate c = SamlMessages.certificate(encoded);
    String fingerprint;
    try {
      fingerprint = HexFormat.ofDelimiter(":").withUpperCase().formatHex(MessageDigest.getInstance("SHA-256").digest(c.getEncoded()));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
    var notAfter = c.getNotAfter().toInstant().atOffset(ZoneOffset.UTC);
    return new CertificateInfo(fingerprint, c.getSubjectX500Principal().getName(), notAfter, notAfter.isBefore(OffsetDateTime.now()));
  }

  public Config config() {
    // A support session the workspace opened its settings to may read it; the client secret is never sent to anyone (ADR 0041 decision 33).
    if (!com.companybrain.shared.SupportContext.opens(com.companybrain.shared.SupportContext.SETTINGS)) requireOwner();
    var ds = domains.list();
    return tx.execute(s -> {
      var r = row();
      String scim = base() + "/scim/v2";
      if (r == null) {
        return new Config("oidc", "generic", "", "", false, "", List.of(), null, List.of(), false, "member", List.of(), false, false, null, redirectUri(), scim,
            spEntityId(), acsUrl(), spEntityId(), ds);
      }
      boolean saml = "saml".equals(r.protocol());
      return new Config(r.protocol(), r.preset(), r.issuer(), r.clientId() == null ? "" : r.clientId(), r.secretEnc() != null, saml ? r.authorizationEndpoint() : "",
          r.certificates().stream().map(Sso::info).toList(), r.metadataUrl(), r.domains(), r.provision(), r.defaultRole(), r.groupRoles(), r.enabled(), r.enforced(),
          r.testedAt(), redirectUri(), scim, spEntityId(), acsUrl(), spEntityId(), ds);
    });
  }

  private void requireOwner() {
    if (!permissions.tenantRoles(CurrentUser.require().membershipId()).contains("owner")) throw ApiException.forbidden("Only an owner can change single sign-on.");
  }

  private String get(String url, String accept) {
    try {
      var res = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10)).header("Accept", accept).GET().build(),
          HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) throw new IOException("status " + res.statusCode());
      if (res.body() != null && res.body().length() > 2_000_000) throw new IOException("too large");
      return res.body();
    } catch (IOException | IllegalArgumentException e) {
      throw ApiException.badRequest("provider_unreachable", "Could not read the sign-in provider's settings. Check the address.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw ApiException.badRequest("provider_unreachable", "Could not read the sign-in provider's settings.");
    }
  }

  private record Provider(String protocol, String issuer, @Nullable String clientId, @Nullable String secretEnc, String auth, @Nullable String token,
      @Nullable String jwks, List<String> certificates, @Nullable String metadataUrl) {}

  /** Works out the provider's addresses and keys from what the owner entered; reads its discovery document or metadata. */
  private Provider provider(ConfigChange c, @Nullable Row existing) {
    String protocol = c.protocol() == null || c.protocol().isBlank() ? "oidc" : c.protocol();
    if ("oidc".equals(protocol)) {
      String issuer = c.issuer() == null ? "" : c.issuer().strip().replaceAll("/+$", "");
      if (!issuer.matches("https?://.+") || c.clientId() == null || c.clientId().isBlank()) throw ApiException.badRequest("bad_provider", "Enter the provider's address and the client id.");
      String secret = c.clientSecret() != null && !c.clientSecret().isBlank() ? c.clientSecret()
          : existing == null || existing.secretEnc() == null ? null : secrets.open(existing.secretEnc());
      if (secret == null) throw ApiException.badRequest("no_secret", "Enter the client secret.");
      var discovery = JSON.readTree(get(issuer + "/.well-known/openid-configuration", "application/json"));
      String auth = discovery.path("authorization_endpoint").asString("");
      String token = discovery.path("token_endpoint").asString("");
      String jwks = discovery.path("jwks_uri").asString("");
      if (auth.isBlank() || token.isBlank() || jwks.isBlank()) throw ApiException.badRequest("bad_provider", "That address doesn't look like an OpenID Connect provider.");
      return new Provider("oidc", issuer, c.clientId().strip(), secrets.seal(secret), auth, token, jwks, List.of(), null);
    }
    if (!"saml".equals(protocol)) throw ApiException.badRequest("bad_protocol", "Choose OpenID Connect or SAML.");
    SamlMessages.IdpMetadata meta;
    String metadataUrl = c.samlMetadataUrl() == null || c.samlMetadataUrl().isBlank() ? null : c.samlMetadataUrl().strip();
    if (c.samlMetadataXml() != null && !c.samlMetadataXml().isBlank()) {
      meta = SamlMessages.metadata(c.samlMetadataXml());
    } else if (metadataUrl != null) {
      if (!metadataUrl.startsWith("https://")) throw ApiException.badRequest("bad_metadata_url", "The metadata address must start with https://.");
      meta = SamlMessages.metadata(get(metadataUrl, "application/samlmetadata+xml, application/xml, text/xml"));
    } else {
      String entity = c.issuer() == null ? "" : c.issuer().strip();
      String sso = c.samlSsoUrl() == null ? "" : c.samlSsoUrl().strip();
      List<String> certs = c.samlCertificate() != null && !c.samlCertificate().isBlank()
          ? List.of(SamlMessages.encoded(SamlMessages.certificate(c.samlCertificate())))
          : existing != null && "saml".equals(existing.protocol()) ? existing.certificates() : List.of();
      if (entity.isEmpty() || !sso.matches("https://.+") || certs.isEmpty()) {
        throw ApiException.badRequest("bad_provider", "Paste the provider's metadata, or enter its entity id, sign-in address (https) and signing certificate.");
      }
      meta = new SamlMessages.IdpMetadata(entity, sso, certs);
    }
    if (meta.certificates().stream().map(Sso::info).allMatch(CertificateInfo::expired)) {
      throw ApiException.badRequest("certificate_expired", "The provider's signing certificate has expired. Download a current one from the provider.");
    }
    return new Provider("saml", meta.entityId(), null, null, meta.ssoUrl(), null, null, meta.certificates(), metadataUrl);
  }

  public Config save(ConfigChange c) {
    requireOwner();
    flags.require(FeatureFlags.SSO);
    var existing = tx.execute(s -> row());
    var p = provider(c, existing);
    String preset = c.preset() == null || c.preset().isBlank() ? "generic" : c.preset();
    if (!PRESETS.contains(preset)) throw ApiException.badRequest("bad_preset", "Unknown provider.");
    String role = c.defaultRole() == null || c.defaultRole().isBlank() ? "member" : c.defaultRole();
    if ("owner".equals(role)) throw ApiException.badRequest("bad_role", "New people can't be made owners automatically.");
    var mappings = c.groupRoles() == null ? existing == null ? List.<GroupRole>of() : existing.groupRoles()
        : c.groupRoles().stream().filter(g -> g.group() != null && !g.group().isBlank()).map(g -> new GroupRole(g.group().strip(), g.role() == null ? "" : g.role().strip())).toList();
    if (mappings.stream().anyMatch(g -> "owner".equals(g.role()))) throw ApiException.badRequest("bad_role", "A group can't make people owners.");
    if (mappings.size() > 100) throw ApiException.badRequest("too_many", "Map at most 100 groups.");
    boolean provision = Boolean.TRUE.equals(c.provisionNewPeople());
    boolean enabled = Boolean.TRUE.equals(c.enabled());
    boolean enforced = Boolean.TRUE.equals(c.enforced());
    var allowed = c.allowedDomains() == null ? List.<String>of() : c.allowedDomains().stream().map(d -> d.strip().toLowerCase(Locale.ROOT)).filter(d -> !d.isEmpty()).toList();
    // A changed provider must prove itself again; a new certificate or client secret for the same provider needn't.
    boolean changed = existing == null || !existing.protocol().equals(p.protocol()) || !existing.issuer().equals(p.issuer())
        || !Objects.equals(existing.clientId(), p.clientId()) || ("saml".equals(p.protocol()) && !existing.authorizationEndpoint().equals(p.auth()));
    OffsetDateTime tested = changed ? null : existing.testedAt();
    if (enabled && tested == null) {
      throw ApiException.conflict("not_tested", "Save the settings, run a test sign-in, and switch single sign-on on once the test works.");
    }
    String json = JSON.writeValueAsString(mappings);
    tx.executeWithoutResult(s -> {
      if (provision && allowed.isEmpty() && domains.verified().isEmpty()) {
        throw ApiException.badRequest("no_domains", "To create people automatically, verify your email domain or list the domains you trust.");
      }
      var roleKeys = new LinkedHashSet<String>();
      roleKeys.add(role);
      mappings.forEach(g -> roleKeys.add(g.role()));
      for (String k : roleKeys) {
        if (!jdbc.sql("select count(*) from roles where key = ?").param(k).query(Integer.class).single().equals(1)) {
          throw ApiException.badRequest("unknown_role", "The role \"" + k + "\" doesn't exist.");
        }
      }
      jdbc.sql("""
              insert into sso_connections (tenant_id, protocol, preset, issuer, client_id, client_secret_enc, authorization_endpoint, token_endpoint, jwks_uri,
                saml_certificates, metadata_url, allowed_domains, provision_new_people, default_role, group_roles, enabled, enforced, tested_at, updated_by)
              values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, cast(? as jsonb), ?, ?, ?, ?)
              on conflict (tenant_id) do update set protocol = excluded.protocol, preset = excluded.preset, issuer = excluded.issuer, client_id = excluded.client_id,
                client_secret_enc = excluded.client_secret_enc, authorization_endpoint = excluded.authorization_endpoint, token_endpoint = excluded.token_endpoint,
                jwks_uri = excluded.jwks_uri, saml_certificates = excluded.saml_certificates, metadata_url = excluded.metadata_url,
                allowed_domains = excluded.allowed_domains, provision_new_people = excluded.provision_new_people, default_role = excluded.default_role,
                group_roles = excluded.group_roles, enabled = excluded.enabled, enforced = excluded.enforced, tested_at = excluded.tested_at,
                updated_by = excluded.updated_by, updated_at = now()""")
          .params(TenantContext.require(), p.protocol(), preset, p.issuer(), p.clientId(), p.secretEnc(), p.auth(), p.token(), p.jwks(),
              p.certificates().toArray(new String[0]), p.metadataUrl(), allowed.toArray(new String[0]), provision, role, json, enabled, enabled && enforced, tested,
              CurrentUser.require().membershipId()).update();
      audit.record("sso.configured", "workspace", TenantContext.require(), Map.of("protocol", p.protocol(), "issuer", p.issuer(), "enabled", enabled,
          "enforced", enabled && enforced, "groups", mappings.size()));
    });
    return config();
  }

  /** Adds a SAML signing certificate beside the current ones, for rolling in a new one without a gap. */
  public Config addCertificate(String certificate) {
    requireOwner();
    var info = info(SamlMessages.encoded(SamlMessages.certificate(certificate)));
    if (info.expired()) throw ApiException.badRequest("certificate_expired", "That certificate has already expired.");
    String encoded = SamlMessages.encoded(SamlMessages.certificate(certificate));
    tx.executeWithoutResult(s -> {
      var r = row();
      if (r == null || !"saml".equals(r.protocol())) throw ApiException.conflict("not_saml", "Set up a SAML provider first.");
      if (!r.certificates().contains(encoded)) {
        var all = new ArrayList<>(r.certificates());
        all.add(encoded);
        jdbc.sql("update sso_connections set saml_certificates = ?, updated_at = now()").param(all.toArray(new String[0])).update();
      }
      audit.record("sso.certificate_added", "workspace", TenantContext.require(), Map.of("fingerprint", info.fingerprint(), "expires", info.notAfter().toString()));
    });
    return config();
  }

  /** Removes an old certificate; the last one can't go. */
  public Config removeCertificate(String fingerprint) {
    requireOwner();
    tx.executeWithoutResult(s -> {
      var r = row();
      if (r == null || !"saml".equals(r.protocol())) throw ApiException.conflict("not_saml", "Set up a SAML provider first.");
      var keep = r.certificates().stream().filter(c -> !info(c).fingerprint().equalsIgnoreCase(fingerprint)).toList();
      if (keep.size() == r.certificates().size()) throw ApiException.notFound("No such certificate.");
      if (keep.isEmpty()) throw ApiException.conflict("last_certificate", "Add the new certificate before removing the last one.");
      jdbc.sql("update sso_connections set saml_certificates = ?, updated_at = now()").param(keep.toArray(new String[0])).update();
      audit.record("sso.certificate_removed", "workspace", TenantContext.require(), Map.of("fingerprint", fingerprint));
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

  // ---- the round trip -----------------------------------------------------------------------------------

  /** The address to send the browser to at the provider. */
  public Started start() {
    return begin("sign_in", null);
  }

  /** Where to send the browser, and the state it will come back with (kept in the browser's session to tie the two). */
  public record Started(String url, String state) {}

  /** A test sign-in for the owner: the provider is asked as for a real one, but nobody is signed in and the outcome is kept. */
  public TestStart startTest() {
    requireOwner();
    return new TestStart(begin("test", CurrentUser.require().membershipId()).url());
  }

  private Started begin(String purpose, @Nullable UUID startedBy) {
    return tx.execute(s -> {
      var r = row();
      if (r == null || (!r.enabled() && "sign_in".equals(purpose))) throw ApiException.notFound("Single sign-on is not set up for this workspace.");
      String state = Tokens.random();
      jdbc.sql("delete from sso_states where created_at < now() - interval '1 hour'").update();
      if ("saml".equals(r.protocol())) {
        String requestId = "_" + state.replaceAll("[^A-Za-z0-9_-]", "");
        jdbc.sql("insert into sso_states (state, tenant_id, nonce, code_verifier, purpose, started_by) values (?, ?, ?, '', ?, ?)")
            .params(state, TenantContext.require(), requestId, purpose, startedBy).update();
        return new Started(SamlMessages.requestUrl(r.authorizationEndpoint(), requestId, spEntityId(), acsUrl(), state, Instant.now()), state);
      }
      String nonce = Tokens.random();
      String verifier = Tokens.random() + Tokens.random();
      jdbc.sql("insert into sso_states (state, tenant_id, nonce, code_verifier, purpose, started_by) values (?, ?, ?, ?, ?, ?)")
          .params(state, TenantContext.require(), nonce, verifier, purpose, startedBy).update();
      String challenge;
      try {
        challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
      } catch (java.security.NoSuchAlgorithmException e) {
        throw new IllegalStateException(e);
      }
      String sep = r.authorizationEndpoint().contains("?") ? "&" : "?";
      return new Started(r.authorizationEndpoint() + sep + "response_type=code&scope=" + enc("openid email profile") + "&client_id=" + enc(r.clientId())
          + "&redirect_uri=" + enc(redirectUri()) + "&state=" + enc(state) + "&nonce=" + enc(nonce)
          + "&code_challenge=" + enc(challenge) + "&code_challenge_method=S256", state);
    });
  }

  private static String enc(@Nullable String v) {
    return URLEncoder.encode(v == null ? "" : v, StandardCharsets.UTF_8);
  }

  private record Pending(String nonce, String verifier, String purpose, @Nullable UUID startedBy, Row row) {}

  /** Uses up a state: valid once, for ten minutes. */
  private @Nullable Pending take(@Nullable String state) {
    return tx.execute(s -> {
      var st = jdbc.sql("delete from sso_states where state = ? and created_at > now() - interval '10 minutes' returning nonce, code_verifier, purpose, started_by")
          .param(state == null ? "" : state)
          .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class)}).optional();
      var r = row();
      if (st.isEmpty() || r == null) return null;
      var v = st.get();
      return new Pending((String) v[0], (String) v[1], (String) v[2], (UUID) v[3], r);
    });
  }

  /** OIDC: checks the state, trades the code, verifies the ID token, then signs in (or records the test). */
  public Finished callback(@Nullable String code, @Nullable String state) {
    var p = take(state);
    if (p == null || code == null || code.isBlank()) throw ApiException.unauthorized("This sign-in link expired. Start again.");
    return finish(p, () -> {
      Row r = p.row();
      if (!"oidc".equals(r.protocol())) throw ApiException.unauthorized("Single sign-on changed while you were signing in. Start again.");
      String body = "grant_type=authorization_code&code=" + enc(code) + "&redirect_uri=" + enc(redirectUri()) + "&client_id=" + enc(r.clientId())
          + "&client_secret=" + enc(secrets.open(r.secretEnc())) + "&code_verifier=" + enc(p.verifier());
      String idToken;
      String jwks;
      try {
        var res = http.send(HttpRequest.newBuilder(URI.create(r.tokenEndpoint())).timeout(Duration.ofSeconds(10)).header("Content-Type", "application/x-www-form-urlencoded")
            .header("Accept", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() / 100 != 2) throw ApiException.unauthorized("The sign-in provider refused the sign-in.");
        idToken = JSON.readTree(res.body()).path("id_token").asString("");
        jwks = get(r.jwksUri(), "application/json");
      } catch (IOException e) {
        throw ApiException.unauthorized("The sign-in provider could not be reached.");
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw ApiException.unauthorized("The sign-in provider could not be reached.");
      }
      return OidcTokens.verify(idToken, jwks, r.issuer(), r.clientId(), p.nonce(), Instant.now());
    });
  }

  /** SAML: the provider posts its signed answer here, with our state as RelayState. */
  public Finished samlAnswer(@Nullable String samlResponse, @Nullable String relayState) {
    var p = take(relayState);
    if (p == null) throw ApiException.unauthorized("This sign-in link expired. Start again.");
    return finish(p, () -> {
      Row r = p.row();
      if (!"saml".equals(r.protocol())) throw ApiException.unauthorized("Single sign-on changed while you were signing in. Start again.");
      return SamlMessages.verify(samlResponse, r.certificates(), r.issuer(), spEntityId(), acsUrl(), p.nonce(), Instant.now());
    });
  }

  private Finished finish(Pending p, java.util.function.Supplier<OidcTokens.Claims> verify) {
    Row r = p.row();
    if ("test".equals(p.purpose())) {
      OidcTokens.Claims claims = null;
      String detail;
      boolean ok;
      try {
        claims = verify.get();
        final OidcTokens.Claims got = claims;
        detail = tx.execute(s -> outcome(r, got));
        ok = true;
      } catch (ApiException e) {
        detail = e.getMessage();
        ok = false;
      }
      UUID id = UUID.randomUUID();
      var c = claims;
      boolean passed = ok;
      String d = detail;
      tx.executeWithoutResult(s -> {
        jdbc.sql("delete from sso_tests where created_at < now() - interval '1 day'").update();
        jdbc.sql("insert into sso_tests (id, tenant_id, created_by, ok, email, name, groups, detail) values (?, ?, ?, ?, ?, ?, ?, ?)")
            .params(id, TenantContext.require(), p.startedBy(), passed, c == null ? null : c.email(), c == null ? null : c.name(),
                (c == null ? List.<String>of() : c.groups()).toArray(new String[0]), d == null ? "" : d).update();
        if (passed) jdbc.sql("update sso_connections set tested_at = now(), tested_by = ?").param(p.startedBy()).update();
        audit.record("sso.tested", "workspace", TenantContext.require(), Map.of("ok", passed));
      });
      return new Finished(null, id);
    }
    if (!r.enabled()) throw ApiException.unauthorized("Single sign-on is switched off.");
    var claims = verify.get();
    return new Finished(signIn(r, claims), null);
  }

  private List<String> mappedRoles(Row r, OidcTokens.Claims claims) {
    var groups = claims.groups().stream().map(g -> g.toLowerCase(Locale.ROOT)).collect(java.util.stream.Collectors.toSet());
    return r.groupRoles().stream().filter(g -> groups.contains(g.group().toLowerCase(Locale.ROOT))).map(GroupRole::role).distinct().toList();
  }

  private boolean trusted(Row r, String email) {
    String domain = email.substring(email.indexOf('@') + 1);
    return r.domains().contains(domain) || domains.verified().contains(domain);
  }

  /** What a real sign-in would do with these details, in words, for the test result. */
  private String outcome(Row r, OidcTokens.Claims claims) {
    var found = members.find(claims.email());
    var roles = mappedRoles(r, claims);
    String groups = roles.isEmpty() ? "" : " Their groups give them: " + String.join(", ", roles) + ".";
    if (found.isPresent() && found.get().active()) return "Signed in as " + claims.email() + ", who is a member here." + groups;
    if (found.isPresent()) return claims.email() + " was deactivated here, so a real sign-in would be refused.";
    if (r.provision() && trusted(r, claims.email())) {
      return claims.email() + " isn't a member yet; a real sign-in would add them as " + (roles.isEmpty() ? r.defaultRole() : roles.getFirst()) + "." + groups;
    }
    return claims.email() + " isn't a member, so a real sign-in would be refused. Invite them, or turn on creating people for your verified domain.";
  }

  private SignedIn signIn(Row r, OidcTokens.Claims claims) {
    return tx.execute(s -> {
      var roles = mappedRoles(r, claims);
      var found = members.find(claims.email());
      if (found.isPresent() && found.get().active()) {
        if (!roles.isEmpty()) members.grantRoles(found.get().membershipId(), roles, "single sign-on");
        audit.recordAs("user", found.get().userId(), found.get().name(), "sso.signed_in", "membership", found.get().membershipId(), Map.of());
        return new SignedIn(found.get().userId(), found.get().membershipId(), found.get().name(), found.get().email());
      }
      if (found.isPresent() || !r.provision() || !trusted(r, claims.email())) {
        throw ApiException.forbidden("Your account isn't a member of this workspace. Ask an admin to add you.");
      }
      var made = members.provision(claims.email(), claims.name(), roles.isEmpty() ? r.defaultRole() : roles.getFirst(), "single sign-on");
      if (roles.size() > 1) members.grantRoles(made.membershipId(), roles, "single sign-on");
      audit.recordAs("user", made.userId(), made.name(), "sso.signed_in", "membership", made.membershipId(), Map.of("provisioned", true));
      return new SignedIn(made.userId(), made.membershipId(), made.name(), made.email());
    });
  }

  public TestResult test(UUID id) {
    requireOwner();
    return tx.execute(s -> jdbc.sql("select id, ok, email, name, groups, detail, created_at from sso_tests where id = ?").param(id)
        .query((rs, n) -> new TestResult(rs.getObject(1, UUID.class), rs.getBoolean(2), rs.getString(3), rs.getString(4), array(rs.getArray(5)), rs.getString(6),
            rs.getObject(7, OffsetDateTime.class)))
        .optional().orElseThrow(() -> ApiException.notFound("That test has expired. Run another.")));
  }

  /** Our SAML metadata, for pasting into the provider or pointing it at. */
  public String spMetadata() {
    return SamlMessages.spMetadata(spEntityId(), acsUrl());
  }

  // ---- domains ------------------------------------------------------------------------------------------

  public List<SsoDomains.SsoDomain> domains() {
    requireOwner();
    return domains.list();
  }

  public SsoDomains.SsoDomain addDomain(String domain) {
    requireOwner();
    return domains.add(domain);
  }

  public SsoDomains.SsoDomain verifyDomain(String domain) {
    requireOwner();
    return domains.verify(domain);
  }

  public void removeDomain(String domain) {
    requireOwner();
    domains.remove(domain);
  }
}
