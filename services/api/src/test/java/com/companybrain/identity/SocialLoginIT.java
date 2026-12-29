package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.verify;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.interfaces.RSAPublicKey;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

/**
 * Google and Microsoft sign-in (ADR 0053) against a stand-in provider that plays both. It has not run against the real
 * services: their app registrations are the owner's to make.
 */
class SocialLoginIT extends IntegrationTest {
  private static final String APP = Browser.APP;
  private static final String WORK_TENANT = "11111111-2222-3333-4444-555555555555";
  private static final KeyPair KEYS = keys();
  private static final KeyPair OTHER = keys();
  private static final AtomicReference<String> SUB = new AtomicReference<>("");
  private static final AtomicReference<String> EMAIL = new AtomicReference<>("");
  private static final AtomicReference<Boolean> VERIFIED = new AtomicReference<>(true);
  private static final AtomicReference<String> TID = new AtomicReference<>(OidcTokens.MICROSOFT_PERSONAL);
  private static final AtomicReference<String> NONCE = new AtomicReference<>("");
  private static final AtomicReference<KeyPair> SIGNER = new AtomicReference<>(KEYS);
  private static final HttpServer IDP = startIdp();

  @MockitoSpyBean Mailer mailer;

  @DynamicPropertySource
  static void providers(DynamicPropertyRegistry r) {
    String base = idp();
    for (String p : List.of("google", "microsoft")) {
      r.add("cb.social." + p + ".client-id", () -> p + "-client");
      r.add("cb.social." + p + ".client-secret", () -> p + "-secret");
      r.add("cb.social." + p + ".authorization-endpoint", () -> base + "/" + p + "/authorize");
      r.add("cb.social." + p + ".token-endpoint", () -> base + "/" + p + "/token");
      r.add("cb.social." + p + ".jwks-uri", () -> base + "/jwks");
    }
    r.add("cb.social.google.issuer", () -> base + "/google");
    r.add("cb.social.microsoft.issuer", () -> base + "/{tenantid}/v2.0");
  }

  private static KeyPair keys() {
    try {
      var g = KeyPairGenerator.getInstance("RSA");
      g.initialize(2048);
      return g.generateKeyPair();
    } catch (java.security.GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  private static String b64(byte[] b) {
    return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
  }

  private static String b64(String s) {
    return b64(s.getBytes(StandardCharsets.UTF_8));
  }

  private static byte[] unsigned(byte[] b) {
    return b.length > 1 && b[0] == 0 ? java.util.Arrays.copyOfRange(b, 1, b.length) : b;
  }

  private static String idToken(String provider) throws Exception {
    String base = idp();
    boolean microsoft = provider.equals("microsoft");
    String iss = microsoft ? base + "/" + TID.get() + "/v2.0" : base + "/google";
    String header = b64("{\"alg\":\"RS256\",\"kid\":\"k1\"}");
    String payload = b64("{\"iss\":\"" + iss + "\",\"aud\":\"" + provider + "-client\",\"sub\":\"" + SUB.get() + "\",\"email\":\"" + EMAIL.get()
        + "\",\"name\":\"Ama Boateng\",\"nonce\":\"" + NONCE.get() + "\",\"exp\":" + (System.currentTimeMillis() / 1000 + 600)
        + (microsoft ? ",\"tid\":\"" + TID.get() + "\"" : ",\"email_verified\":" + VERIFIED.get()) + "}");
    var sig = Signature.getInstance("SHA256withRSA");
    sig.initSign(SIGNER.get().getPrivate());
    sig.update((header + "." + payload).getBytes(StandardCharsets.US_ASCII));
    return header + "." + payload + "." + b64(sig.sign());
  }

  private static HttpServer startIdp() {
    try {
      var s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      s.createContext("/jwks", ex -> {
        var pub = (RSAPublicKey) KEYS.getPublic();
        reply(ex, "{\"keys\":[{\"kty\":\"RSA\",\"kid\":\"k1\",\"alg\":\"RS256\",\"n\":\"" + b64(unsigned(pub.getModulus().toByteArray())) + "\",\"e\":\""
            + b64(unsigned(pub.getPublicExponent().toByteArray())) + "\"}]}");
      });
      for (String p : List.of("google", "microsoft")) {
        s.createContext("/" + p + "/token", ex -> {
          var f = form(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          boolean ok = (p + "-secret").equals(f.get("client_secret")) && "the-code".equals(f.get("code"))
              && f.getOrDefault("code_verifier", "").length() >= 43;
          if (!ok) { ex.sendResponseHeaders(400, -1); ex.close(); return; }
          try { reply(ex, "{\"id_token\":\"" + idToken(p) + "\",\"access_token\":\"x\"}"); } catch (Exception e) { throw new IOException(e); }
        });
      }
      s.start();
      return s;
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  private static Map<String, String> form(String raw) {
    var f = new HashMap<String, String>();
    if (raw == null || raw.isEmpty()) return f;
    for (String kv : raw.split("&")) { var p = kv.split("=", 2); f.put(p[0], URLDecoder.decode(p.length > 1 ? p[1] : "", StandardCharsets.UTF_8)); }
    return f;
  }

  private static void reply(com.sun.net.httpserver.HttpExchange ex, String json) throws IOException {
    byte[] out = json.getBytes(StandardCharsets.UTF_8);
    ex.getResponseHeaders().add("Content-Type", "application/json");
    ex.sendResponseHeaders(200, out.length);
    ex.getResponseBody().write(out);
    ex.close();
  }

  @AfterAll
  static void stop() {
    IDP.stop(0);
  }

  private static String idp() {
    return "http://127.0.0.1:" + IDP.getAddress().getPort();
  }

  /** Sends the browser from a start address through the stand-in provider and back; returns where the callback sent it. */
  private static String through(Browser b, String provider, String startQuery, String sub, String email, String code) {
    b.get("/api/v1/auth/social/" + provider + "/start?" + startQuery);
    String location = b.lastLocation();
    assertThat(location).startsWith(idp() + "/" + provider + "/authorize");
    var q = form(URI.create(location).getRawQuery());
    assertThat(q).containsEntry("response_type", "code").containsEntry("code_challenge_method", "S256").containsEntry("scope", "openid email profile")
        .containsKey("state").containsKey("nonce");
    SUB.set(sub);
    EMAIL.set(email);
    NONCE.set(q.get("nonce"));
    b.get("/api/v1/auth/social/" + provider + "/callback?code=" + code + "&state=" + q.get("state"));
    return b.lastLocation();
  }

  private static String signIn(Browser b, String provider, String sub, String email) {
    return through(b, provider, "purpose=signin", sub, email, "the-code");
  }

  private static Browser.Response open(Browser b, String slug) {
    return b.post("/api/v1/auth/open", Map.of("slug", slug));
  }

  private static Map<String, Object> security(boolean google, boolean microsoft) {
    var body = new HashMap<String, Object>();
    body.put("requireMfa", false);
    body.put("sessionHours", 12);
    body.put("ipAllow", List.of());
    body.put("googleLogin", google);
    body.put("microsoftLogin", microsoft);
    return body;
  }

  private Browser linkedOwner(Workspace ws, String sub) {
    var b = browser(APP);
    assertThat(signIn(b, "google", sub, ws.email())).startsWith("/signin?social=link");
    assertThat(b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password(), "link", true)).status()).isEqualTo(200);
    var fresh = browser(APP);
    assertThat(signIn(fresh, "google", sub, ws.email())).startsWith("/signin?social=done");
    return fresh;
  }

  @Test
  void providersAreListedAndStartRefusesTheOldCompanyAddress() {
    assertThat(browser(APP).get("/api/v1/auth/social/providers").body().path("providers").toString()).contains("google", "microsoft");
    var ws = signUp("social-host");
    assertThat(browserOnHost(ws.slug() + ".localhost:3000").get("/api/v1/auth/social/google/start?purpose=signin").status()).isIn(400, 404);
  }

  @Test
  void anExistingAccountIsLinkedOnlyAfterItsPasswordAndThenMatchedByThePermanentId() {
    var ws = signUp("social-link");
    var b = browser(APP);
    // A verified email that belongs to an account is never linked silently.
    String held = signIn(b, "google", "g-owner-" + ws.slug(), ws.email());
    assertThat(held).startsWith("/signin?social=link").contains("provider=google");
    assertThat(b.get("/api/v1/auth/account").status()).isEqualTo(401);
    // The wrong password links nothing.
    assertThat(b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", "not the password", "link", true)).status()).isIn(400, 401);
    var ok = b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password(), "link", true));
    assertThat(ok.status()).isEqualTo(200);
    assertThat(ok.body().path("linkProblem").isNull() || ok.body().path("linkProblem").isMissingNode()).isTrue();
    assertThat(b.get("/api/v1/auth/social/logins").body().path("linked").toString()).contains("google");

    // Now the same Google account signs in by its permanent id and opens the company.
    var again = browser(APP);
    assertThat(signIn(again, "google", "g-owner-" + ws.slug(), "someone.else@example.org")).startsWith("/signin?social=done");
    assertThat(open(again, ws.slug()).status()).isEqualTo(200);
    assertThat(again.get("/api/v1/w/" + ws.slug() + "/auth/me").body().path("user").path("email").asString()).isEqualTo(ws.email());

    // Another Google account with the owner's email is not matched by email: it is sent to link, and signed in to nothing.
    var lookalike = browser(APP);
    assertThat(signIn(lookalike, "google", "g-lookalike-" + ws.slug(), ws.email())).startsWith("/signin?social=link");
    assertThat(lookalike.get("/api/v1/auth/account").status()).isEqualTo(401);
  }

  @Test
  void anUnverifiedEmailNeverReachesAnAccount() {
    var ws = signUp("social-unverified");
    // A work Microsoft account whose email nobody verified (no xms_edov): no link offered, no account found.
    TID.set(WORK_TENANT);
    try {
      var b = browser(APP);
      assertThat(signIn(b, "microsoft", "m-unverified-" + ws.slug(), ws.email())).startsWith("/signin?social=no-account");
      assertThat(b.get("/api/v1/auth/account").status()).isEqualTo(401);
    } finally {
      TID.set(OidcTokens.MICROSOFT_PERSONAL);
    }
    VERIFIED.set(false);
    try {
      assertThat(signIn(browser(APP), "google", "g-unverified-" + ws.slug(), ws.email())).startsWith("/signin?social=no-account");
    } finally {
      VERIFIED.set(true);
    }
  }

  @Test
  void stateNonceAndSignatureAreChecked() {
    var ws = signUp("social-checks");
    String sub = "g-checks-" + ws.slug();
    linkedOwner(ws, sub);
    // A state from another browser fails.
    var starter = browser(APP);
    starter.get("/api/v1/auth/social/google/start?purpose=signin");
    String state = form(URI.create(starter.lastLocation()).getRawQuery()).get("state");
    var thief = browser(APP);
    thief.get("/api/v1/auth/social/google/callback?code=the-code&state=" + state);
    assertThat(thief.lastLocation()).contains("social=failed");
    // A state is used once.
    NONCE.set(form(URI.create(starter.lastLocation()).getRawQuery()).get("nonce"));
    SUB.set(sub);
    starter.get("/api/v1/auth/social/google/callback?code=wrong&state=" + state);
    starter.get("/api/v1/auth/social/google/callback?code=the-code&state=" + state);
    assertThat(starter.lastLocation()).contains("social=failed");
    // A nonce from another flow fails.
    var b = browser(APP);
    b.get("/api/v1/auth/social/google/start?purpose=signin");
    var q = form(URI.create(b.lastLocation()).getRawQuery());
    NONCE.set("not-the-nonce");
    b.get("/api/v1/auth/social/google/callback?code=the-code&state=" + q.get("state"));
    assertThat(b.lastLocation()).contains("social=failed");
    assertThat(b.get("/api/v1/auth/account").status()).isEqualTo(401);
    // A token signed by another key fails.
    SIGNER.set(OTHER);
    try {
      var forged = browser(APP);
      assertThat(signIn(forged, "google", sub, ws.email())).contains("social=failed");
      assertThat(forged.get("/api/v1/auth/account").status()).isEqualTo(401);
    } finally {
      SIGNER.set(KEYS);
    }
  }

  @Test
  void aCompanyCanTurnAProviderOffAndAnotherCompanyStaysClosed() {
    var ws = signUp("social-off");
    var other = signUp("social-other");
    var b = linkedOwner(ws, "g-off-" + ws.slug());
    // Someone from another company gets the same answer as for a company that doesn't exist.
    assertThat(open(b, other.slug()).status()).isEqualTo(open(b, "no-such-company-" + ws.slug()).status());
    assertThat(b.get("/api/v1/w/" + other.slug() + "/auth/me").status()).isEqualTo(404);

    var saved = ws.owner().put("/api/v1/workspace/security", security(false, true));
    assertThat(saved.status()).isEqualTo(200);
    assertThat(saved.body().path("googleLogin").asBoolean()).isFalse();
    assertThat(saved.body().path("microsoftLogin").asBoolean()).isTrue();
    var shut = browser(APP);
    assertThat(signIn(shut, "google", "g-off-" + ws.slug(), ws.email())).startsWith("/signin?social=done");
    var refused = open(shut, ws.slug());
    assertThat(refused.status()).isEqualTo(403);
    assertThat(refused.text("code")).isEqualTo("provider_not_allowed");
    // A member can't change the switches.
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.put("/api/v1/workspace/security", security(true, true)).status()).isEqualTo(403);
  }

  @Test
  void aCompanyThatRequiresItsOwnSingleSignOnRefusesProviderSignInEvenForTheOwner() throws Exception {
    var ws = signUp("social-sso");
    var b = linkedOwner(ws, "g-sso-" + ws.slug());
    try (var c = ownerConnection(); var st = c.prepareStatement(
        "insert into sso_connections (tenant_id, issuer, client_id, client_secret_enc, authorization_endpoint, token_endpoint, jwks_uri, enabled, enforced) "
            + "select id, 'https://idp.example', 'x', 'x', 'https://idp.example/a', 'https://idp.example/t', 'https://idp.example/k', true, true from tenants where slug = ?")) {
      st.setString(1, ws.slug());
      assertThat(st.executeUpdate()).isEqualTo(1);
    }
    var refused = open(b, ws.slug());
    assertThat(refused.status()).isEqualTo(403);
    assertThat(refused.text("code")).isEqualTo("sso_required");
  }

  @Test
  void anInvitationOpensOnlyForTheAddressItWasSentTo() {
    var ws = signUp("social-invite");
    String kofi = "kofi@" + ws.slug() + ".example.com";
    var created = ws.owner().post("/api/v1/invitations", Map.of("email", kofi, "kind", "member"));
    assertThat(created.status()).isEqualTo(201);
    String token = created.text("link").replaceAll(".*/invite/", "");
    String start = "purpose=invite&company=" + ws.slug() + "&invite=" + token;

    var mallory = browser(APP);
    String wrong = through(mallory, "google", start, "g-mallory-" + ws.slug(), "mallory@elsewhere.example.org", "the-code");
    assertThat(wrong).startsWith("/w/" + ws.slug() + "/invite/" + token).contains("social=wrong_email");
    assertThat(mallory.get("/api/v1/auth/account").status()).isEqualTo(401);

    var person = browser(APP);
    String done = through(person, "google", start, "g-kofi-" + ws.slug(), kofi, "the-code");
    assertThat(done).startsWith("/w/" + ws.slug());
    assertThat(person.get("/api/v1/w/" + ws.slug() + "/auth/me").body().path("user").path("email").asString()).isEqualTo(kofi);
  }

  @Test
  void aPasswordlessAccountCanSetAPasswordAndNeverLosesItsLastWayIn() {
    String slug = unique("social-new");
    var b = browser(APP);
    String email = "founder@" + slug + ".example.com";
    String landed = through(b, "microsoft", "purpose=signup&organisationName=Org%20" + slug + "&subdomain=" + slug + "&name=Ama", "m-founder-" + slug, email,
        "the-code");
    assertThat(landed).isEqualTo("/w/" + slug);
    assertThat(b.get("/api/v1/auth/account").body().path("workspaces").toString()).contains(slug);
    var methods = b.get("/api/v1/auth/social/logins").body();
    assertThat(methods.path("hasPassword").asBoolean()).isFalse();
    assertThat(methods.path("linked").toString()).contains("microsoft");
    // The only way in can't be removed.
    var last = b.delete("/api/v1/auth/social/logins/microsoft");
    assertThat(last.status()).isEqualTo(400);
    assertThat(last.text("code")).isEqualTo("last_sign_in");
    // A password sign-in without a password fails like a wrong password.
    assertThat(browser(APP).post("/api/v1/auth/login", Map.of("email", email, "password", "anything at all here")).status()).isIn(400, 401);

    // "Forgot password" sets the first one.
    clearInvocations(mailer);
    assertThat(browser(APP).post("/api/v1/auth/password/forgot", Map.of("email", email)).status()).isEqualTo(202);
    var body = ArgumentCaptor.forClass(String.class);
    verify(mailer, atLeastOnce()).send(eq(email), anyString(), body.capture());
    String token = body.getValue().replaceAll("(?s).*reset-password\\?token=(\\S+).*", "$1");
    assertThat(browser(APP).post("/api/v1/auth/password/reset", Map.of("token", token, "password", "a first long password")).status()).isIn(200, 204);

    var withPassword = browser(APP);
    assertThat(withPassword.post("/api/v1/auth/login", Map.of("email", email, "password", "a first long password")).status()).isEqualTo(200);
    assertThat(withPassword.delete("/api/v1/auth/social/logins/microsoft").status()).isEqualTo(204);
    assertThat(withPassword.get("/api/v1/auth/social/logins").body().path("linked").toString()).doesNotContain("microsoft");
  }

  @Test
  void linkingAndUnlinkingAreAudited() throws Exception {
    var ws = signUp("social-audit");
    var b = linkedOwner(ws, "g-audit-" + ws.slug());
    assertThat(b.delete("/api/v1/auth/social/logins/google").status()).isEqualTo(204);
    try (var c = ownerConnection(); var st = c.prepareStatement(
        "select action from audit_log where tenant_id = (select id from tenants where slug = ?) and action like 'user.login_%'")) {
      st.setString(1, ws.slug());
      var actions = new java.util.ArrayList<String>();
      try (var rs = st.executeQuery()) { while (rs.next()) actions.add(rs.getString(1)); }
      assertThat(actions).contains("user.login_linked", "user.login_unlinked");
    }
  }
}
