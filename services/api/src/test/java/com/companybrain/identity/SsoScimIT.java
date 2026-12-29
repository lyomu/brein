package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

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

/** Single sign-on with OpenID Connect against a stand-in provider, and SCIM provisioning (ADR 0033). */
class SsoScimIT extends IntegrationTest {
  private static final KeyPair KEYS = keys();
  private static final KeyPair OTHER = keys();
  private static final AtomicReference<String> EMAIL = new AtomicReference<>("");
  private static final AtomicReference<String> NONCE = new AtomicReference<>("");
  private static final AtomicReference<KeyPair> SIGNER = new AtomicReference<>(KEYS);
  private static final AtomicReference<String> VERIFIER_SEEN = new AtomicReference<>("");
  private static final HttpServer IDP = startIdp();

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

  private static String idToken(String issuer) throws Exception {
    String header = b64("{\"alg\":\"RS256\",\"kid\":\"k1\"}");
    String payload = b64("{\"iss\":\"" + issuer + "\",\"aud\":\"cb-client\",\"sub\":\"u1\",\"email\":\"" + EMAIL.get() + "\",\"name\":\"Priya Raman\",\"nonce\":\""
        + NONCE.get() + "\",\"exp\":" + (System.currentTimeMillis() / 1000 + 600) + "}");
    var sig = Signature.getInstance("SHA256withRSA");
    sig.initSign(SIGNER.get().getPrivate());
    sig.update((header + "." + payload).getBytes(StandardCharsets.US_ASCII));
    return header + "." + payload + "." + b64(sig.sign());
  }

  private static HttpServer startIdp() {
    try {
      var s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      String base = "http://127.0.0.1:" + s.getAddress().getPort();
      s.createContext("/.well-known/openid-configuration", ex -> reply(ex, "{\"issuer\":\"" + base + "\",\"authorization_endpoint\":\"" + base + "/authorize\",\"token_endpoint\":\""
          + base + "/token\",\"jwks_uri\":\"" + base + "/jwks\"}"));
      s.createContext("/jwks", ex -> {
        var pub = (RSAPublicKey) KEYS.getPublic();
        reply(ex, "{\"keys\":[{\"kty\":\"RSA\",\"kid\":\"k1\",\"alg\":\"RS256\",\"n\":\"" + b64(unsigned(pub.getModulus().toByteArray())) + "\",\"e\":\"" + b64(unsigned(pub.getPublicExponent().toByteArray())) + "\"}]}");
      });
      s.createContext("/token", ex -> {
        String form = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        var f = new HashMap<String, String>();
        for (String kv : form.split("&")) { var p = kv.split("=", 2); f.put(p[0], URLDecoder.decode(p.length > 1 ? p[1] : "", StandardCharsets.UTF_8)); }
        VERIFIER_SEEN.set(f.getOrDefault("code_verifier", ""));
        if (!"cb-secret".equals(f.get("client_secret")) || !"the-code".equals(f.get("code"))) { ex.sendResponseHeaders(400, -1); ex.close(); return; }
        try { reply(ex, "{\"id_token\":\"" + idToken(base) + "\",\"access_token\":\"x\"}"); } catch (Exception e) { throw new IOException(e); }
      });
      s.start();
      return s;
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  private static byte[] unsigned(byte[] b) {
    return b.length > 1 && b[0] == 0 ? java.util.Arrays.copyOfRange(b, 1, b.length) : b;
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

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  /**
   * Saves the provider switched off, shows that switching it on is refused until a test passes, passes a test
   * sign-in as the owner (which signs nobody in and records what the provider sent), then saves it as asked.
   */
  private static Browser.Response connectTested(Workspace ws, Map<String, Object> body) {
    var off = new HashMap<>(body);
    off.put("enabled", false);
    off.put("enforced", false);
    assertThat(ws.owner().put("/api/v1/access/sso", off).status()).isEqualTo(200);
    var early = ws.owner().put("/api/v1/access/sso", body);
    assertThat(early.status()).isEqualTo(409);
    assertThat(early.body().path("code").asString()).isEqualTo("not_tested");
    String location = ws.owner().post("/api/v1/access/sso/test", Map.of()).body().path("url").asString();
    assertThat(location).startsWith(idp() + "/authorize");
    var q = new HashMap<String, String>();
    for (String kv : URI.create(location).getRawQuery().split("&")) { var p = kv.split("=", 2); q.put(p[0], URLDecoder.decode(p[1], StandardCharsets.UTF_8)); }
    EMAIL.set(ws.email());
    NONCE.set(q.get("nonce"));
    ws.owner().get("/api/v1/auth/sso/callback?code=the-code&state=" + q.get("state"));
    String back = ws.owner().lastLocation();
    assertThat(back).startsWith("/w/" + ws.slug() + "/admin/sso?test=");
    var result = ws.owner().get("/api/v1/access/sso/tests/" + back.substring(back.indexOf('=') + 1)).body();
    assertThat(result.path("ok").asBoolean()).isTrue();
    assertThat(result.path("email").asString()).isEqualTo(ws.email());
    return ws.owner().put("/api/v1/access/sso", body);
  }

  /** Walks the browser through start, the provider and back to the callback, with the given email in the ID token. */
  private static String signInAs(Browser b, String email, String code) {
    b.get("/api/v1/auth/sso/start");
    String location = b.lastLocation();
    assertThat(location).startsWith(idp() + "/authorize");
    var q = new HashMap<String, String>();
    for (String kv : URI.create(location).getRawQuery().split("&")) { var p = kv.split("=", 2); q.put(p[0], URLDecoder.decode(p[1], StandardCharsets.UTF_8)); }
    assertThat(q).containsEntry("response_type", "code").containsEntry("code_challenge_method", "S256").containsKey("state").containsKey("nonce");
    EMAIL.set(email);
    NONCE.set(q.get("nonce"));
    b.get("/api/v1/auth/sso/callback?code=" + code + "&state=" + q.get("state"));
    return b.lastLocation();
  }

  @Test
  void signingInWithTheProviderMakesASessionAndRefusesAnythingUntrusted() {
    var ws = signUp("sso-flow");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String domain = ws.slug() + ".example.com";
    var body = new HashMap<String, Object>();
    body.put("issuer", idp()); body.put("clientId", "cb-client"); body.put("clientSecret", "cb-secret"); body.put("allowedDomains", List.of(domain));
    body.put("provisionNewPeople", true); body.put("defaultRole", "member"); body.put("enabled", true); body.put("enforced", false);
    assertThat(kofi.put("/api/v1/access/sso", body).status()).isEqualTo(403);
    var saved = connectTested(ws, body);
    assertThat(saved.status()).isEqualTo(200);
    assertThat(saved.body().path("hasSecret").asBoolean()).isTrue();
    assertThat(saved.body().toString()).doesNotContain("cb-secret");
    assertThat(saved.body().path("redirectUri").asString()).endsWith("/api/v1/w/" + ws.slug() + "/auth/sso/callback");
    var anon = browser(ws.host());
    // Only a member sees the company's single sign-on status; to anyone else the company doesn't exist (ADR 0052).
    assertThat(anon.get("/api/v1/auth/sso/status").status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/auth/sso/status").body().path("enabled").asBoolean()).isTrue();

    // an existing member signs in
    String ok = signInAs(anon, "kofi@" + domain, "the-code");
    assertThat(ok).isEqualTo("/w/" + ws.slug() + "/");
    assertThat(anon.get("/api/v1/auth/me").body().path("user").path("email").asString()).isEqualTo("kofi@" + domain);
    assertThat(VERIFIER_SEEN.get()).hasSizeGreaterThan(40);

    // a new person from a trusted domain is created with the default role
    var fresh = browser(ws.host());
    assertThat(signInAs(fresh, "newhire@" + domain, "the-code")).isEqualTo("/w/" + ws.slug() + "/");
    assertThat(fresh.get("/api/v1/auth/me").body().path("user").path("email").asString()).isEqualTo("newhire@" + domain);
    // a stranger from another domain is refused and gets no session
    var stranger = browser(ws.host());
    assertThat(signInAs(stranger, "mallory@elsewhere.example.org", "the-code")).contains("not-a-member");
    assertThat(stranger.get("/api/v1/auth/me").body().path("user").isMissingNode() || stranger.get("/api/v1/auth/me").body().path("user").isNull()).isTrue();
    // a wrong code, a replayed state, and a token signed by someone else's key all fail
    assertThat(signInAs(browser(ws.host()), "kofi@" + domain, "wrong-code")).contains("failed");
    var replay = browser(ws.host());
    replay.get("/api/v1/auth/sso/start");
    String loc = replay.lastLocation();
    String state = java.util.Arrays.stream(URI.create(loc).getRawQuery().split("&")).filter(x -> x.startsWith("state=")).findFirst().orElseThrow().substring(6);
    replay.get("/api/v1/auth/sso/callback?code=wrong&state=" + state);
    replay.get("/api/v1/auth/sso/callback?code=the-code&state=" + state);
    assertThat(replay.lastLocation()).contains("failed");
    SIGNER.set(OTHER);
    try {
      assertThat(signInAs(browser(ws.host()), "kofi@" + domain, "the-code")).contains("failed");
    } finally {
      SIGNER.set(KEYS);
    }
  }

  /**
   * ADR 0052 points 5 and 6: on the shared address each company's single sign-on runs under its own path, signs in only
   * the browser that started it, and opens that company alone; every other company still asks for the password.
   */
  @Test
  void singleSignOnOnTheSharedAddressOpensOnlyItsOwnCompany() {
    var ws = signUp("sso-app");
    var other = signUp("sso-app-other");
    String domain = ws.slug() + ".example.com";
    String email = "kofi@" + domain;
    invite(ws, email, "member", null);
    invite(other, email, "member", null);
    var body = new HashMap<String, Object>();
    body.put("issuer", idp()); body.put("clientId", "cb-client"); body.put("clientSecret", "cb-secret"); body.put("allowedDomains", List.of(domain));
    body.put("provisionNewPeople", false); body.put("defaultRole", "member"); body.put("enabled", true); body.put("enforced", false);
    assertThat(connectTested(ws, body).status()).isEqualTo(200);
    String base = "/api/v1/w/" + ws.slug() + "/auth/sso";

    // Started in one browser, answered in another: nobody is signed in.
    var starter = browser("app.localhost:3000");
    starter.get(base + "/start");
    var q = query(starter.lastLocation());
    assertThat(q.get("redirect_uri")).isEqualTo("http://app.localhost:3000" + base + "/callback");
    EMAIL.set(email);
    NONCE.set(q.get("nonce"));
    var elsewhere = browser("app.localhost:3000");
    elsewhere.get(base + "/callback?code=the-code&state=" + q.get("state"));
    assertThat(elsewhere.lastLocation()).isEqualTo("/signin?sso=failed");
    assertThat(elsewhere.get("/api/v1/auth/account").status()).isEqualTo(401);

    // Started and answered in the same browser: this company opens, through its provider.
    var kofi = browser("app.localhost:3000");
    kofi.get(base + "/start");
    q = query(kofi.lastLocation());
    NONCE.set(q.get("nonce"));
    kofi.get(base + "/callback?code=the-code&state=" + q.get("state"));
    assertThat(kofi.lastLocation()).isEqualTo("/w/" + ws.slug() + "/");
    assertThat(kofi.get("/api/v1/w/" + ws.slug() + "/auth/me").body().path("user").path("email").asString()).isEqualTo(email);
    // The other company is the person's too, but this provider's administrators don't control it.
    var open = kofi.post("/api/v1/auth/open", Map.of("slug", other.slug()));
    assertThat(open.status()).isEqualTo(403);
    assertThat(open.body().path("code").asString()).isEqualTo("password_required");
    assertThat(kofi.get("/api/v1/w/" + other.slug() + "/auth/me").status()).isEqualTo(404);
  }

  private static Map<String, String> query(String location) {
    var q = new HashMap<String, String>();
    for (String kv : URI.create(location).getRawQuery().split("&")) { var p = kv.split("=", 2); q.put(p[0], URLDecoder.decode(p[1], StandardCharsets.UTF_8)); }
    return q;
  }

  @Test
  void enforcedSsoTurnsOffPasswordSignInForEveryoneButOwners() {
    var ws = signUp("sso-enforce");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(browser(ws.host()).post("/api/v1/auth/login", Map.of("email", "kofi@" + ws.slug() + ".example.com", "password", "another long password")).status()).isNotEqualTo(403);
    var body = new HashMap<String, Object>();
    body.put("issuer", idp()); body.put("clientId", "cb-client"); body.put("clientSecret", "cb-secret"); body.put("enabled", true); body.put("enforced", true);
    assertThat(connectTested(ws, body).status()).isEqualTo(200);
    var login = browser(ws.host()).post("/api/v1/auth/login", Map.of("email", "kofi@" + ws.slug() + ".example.com", "password", "another long password"));
    assertThat(login.status()).isEqualTo(403);
    assertThat(login.body().path("code").asString()).isEqualTo("sso_required");
    // Owners keep a way in with their password, but only with two-step sign-in, and it is audited (ADR 0052 point 5).
    var ownerNoTwoStep = browser(ws.host()).post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(ownerNoTwoStep.status()).isEqualTo(403);
    assertThat(ownerNoTwoStep.body().path("code").asString()).isEqualTo("sso_requires_two_step");
    // On the shared address: password sign-in works, but opening this company follows the same rules.
    var kofiApp = browser("app.localhost:3000");
    assertThat(kofiApp.post("/api/v1/auth/login", Map.of("email", "kofi@" + ws.slug() + ".example.com", "password", "another long password")).status()).isEqualTo(200);
    assertThat(kofiApp.post("/api/v1/auth/open", Map.of("slug", ws.slug())).body().path("code").asString()).isEqualTo("sso_required");
    var ownerApp = browser("app.localhost:3000");
    assertThat(ownerApp.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password())).status()).isEqualTo(200);
    assertThat(ownerApp.post("/api/v1/auth/open", Map.of("slug", ws.slug())).body().path("code").asString()).isEqualTo("sso_requires_two_step");

    String secret = ws.owner().post("/api/v1/auth/mfa/setup", Map.of("password", ws.password())).text("secret");
    assertThat(ws.owner().post("/api/v1/auth/mfa/enable", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    var ownerTwoStep = browser(ws.host());
    assertThat(ownerTwoStep.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password())).body().path("mfaRequired").asBoolean()).isTrue();
    assertThat(ownerTwoStep.post("/api/v1/auth/mfa/verify", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    var ownerAppTwoStep = browser("app.localhost:3000");
    ownerAppTwoStep.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(ownerAppTwoStep.post("/api/v1/auth/mfa/verify", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    assertThat(ownerAppTwoStep.post("/api/v1/auth/open", Map.of("slug", ws.slug())).status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/audit?action=sso.owner_password").body().toString()).contains("sso.owner_password_sign_in");
    assertThat(ws.owner().put("/api/v1/access/sso", Map.of("issuer", "http://127.0.0.1:1", "clientId", "x", "clientSecret", "y", "enabled", true)).status()).isEqualTo(400);
    assertThat(ws.owner().delete("/api/v1/access/sso").status()).isEqualTo(204);
    assertThat(kofi).isNotNull();
  }

  @Test
  void scimAddsRenamesAndSwitchesOffPeopleWithAWorkspaceToken() {
    var ws = signUp("scim");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post("/api/v1/access/scim-tokens", Map.of("label", "Okta")).status()).isEqualTo(403);
    var made = ws.owner().post("/api/v1/access/scim-tokens", Map.of("label", "Okta"));
    assertThat(made.status()).isEqualTo(201);
    String token = made.body().path("token").asString();
    assertThat(ws.owner().get("/api/v1/access/scim-tokens").body().toString()).doesNotContain(token);

    var idp = browser(ws.host());
    String domain = ws.slug() + ".example.com";
    assertThat(idp.get("/api/v1/scim/v2/Users").status()).isEqualTo(401);
    idp.withHeader("Authorization", "Bearer nope");
    assertThat(idp.get("/api/v1/scim/v2/Users").status()).isEqualTo(401);

    idp.withHeader("Authorization", "Bearer " + token);
    var created = idp.post("/api/v1/scim/v2/Users", Map.of("schemas", List.of(Scim.USER), "userName", "zainab@" + domain, "name", Map.of("givenName", "Zainab", "familyName", "Yusuf"), "active", true));
    assertThat(created.status()).as(created.body().toString()).isEqualTo(201);
    String id = created.body().path("id").asString();
    assertThat(created.body().path("displayName").asString()).isEqualTo("Zainab Yusuf");
    idp.withHeader("Authorization", "Bearer " + token);
    assertThat(idp.post("/api/v1/scim/v2/Users", Map.of("userName", "zainab@" + domain)).status()).isEqualTo(409);
    idp.withHeader("Authorization", "Bearer " + token);
    var found = idp.get("/api/v1/scim/v2/Users?filter=" + java.net.URLEncoder.encode("userName eq \"zainab@" + domain + "\"", StandardCharsets.UTF_8));
    assertThat(found.body().path("totalResults").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/members").body().toString()).contains("zainab@" + domain);

    // Entra-style patch with a string "False" switches her off; the audit log shows who did it
    idp.withHeader("Authorization", "Bearer " + token);
    var off = idp.patch("/api/v1/scim/v2/Users/" + id, Map.of("schemas", List.of("urn:ietf:params:scim:api:messages:2.0:PatchOp"),
        "Operations", List.of(Map.of("op", "Replace", "path", "active", "value", "False"))));
    assertThat(off.body().path("active").asBoolean()).isFalse();
    idp.withHeader("Authorization", "Bearer " + token);
    assertThat(idp.patch("/api/v1/scim/v2/Users/" + id, Map.of("Operations", List.of(Map.of("op", "replace", "value", Map.of("active", true, "displayName", "Zainab Y."))))).body().path("displayName").asString()).isEqualTo("Zainab Y.");
    idp.withHeader("Authorization", "Bearer " + token);
    assertThat(idp.delete("/api/v1/scim/v2/Users/" + id).status()).isEqualTo(204);
    idp.withHeader("Authorization", "Bearer " + token);
    assertThat(idp.get("/api/v1/scim/v2/Users/" + id).body().path("active").asBoolean()).isFalse();
    // the token cannot reach anything else, and cannot switch off the last owner
    idp.withHeader("Authorization", "Bearer " + token);
    assertThat(idp.get("/api/v1/work/projects").status()).isEqualTo(404);
    idp.withHeader("Authorization", "Bearer " + token);
    assertThat(idp.delete("/api/v1/scim/v2/Users/" + membershipOf(ws.owner())).status()).isEqualTo(409);
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("member.provisioned").contains("scim.token_created");

    // a revoked token stops working at once
    ws.owner().delete("/api/v1/access/scim-tokens/" + made.text("id"));
    idp.withHeader("Authorization", "Bearer " + token);
    assertThat(idp.get("/api/v1/scim/v2/Users").status()).isEqualTo(401);
  }

}
