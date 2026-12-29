package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AuthFlowIT extends IntegrationTest {

  @Test
  void signUpCreatesAWorkspaceWithTheCallerAsOwner() {
    var ws = signUp("acme");
    var me = ws.owner().get("/api/v1/auth/me");
    assertThat(me.status()).isEqualTo(200);
    assertThat(me.body().path("tenant").path("slug").asString()).isEqualTo(ws.slug());
    assertThat(me.body().path("roles").toString()).contains("owner");
    assertThat(me.body().path("permissions").toString()).contains("members.invite", "org.manage");
    assertThat(me.body().path("workspaces").size()).isEqualTo(1);
  }

  @Test
  void signUpOnlyWorksOnTheBareDomainAndRefusesTakenSubdomains() {
    var ws = signUp("taken");
    var body = Map.of("organisationName", "Copy", "subdomain", ws.slug(), "name", "N", "email", "x@example.com",
        "password", "a very long password");
    assertThat(browser(ws.host()).post("/api/v1/auth/signup", body).status()).isEqualTo(400);
    var again = browser("localhost").post("/api/v1/auth/signup", body);
    assertThat(again.status()).isEqualTo(409);
    assertThat(again.text("code")).isEqualTo("subdomain_taken");
  }

  @Test
  void handoffTokensWorkOnceAndOnlyOnTheirOwnWorkspace() {
    String slug = unique("once");
    var res = browser("localhost").post("/api/v1/auth/signup", Map.of("organisationName", "Once", "subdomain", slug,
        "name", "Leo", "email", "leo@" + slug + ".example.com", "password", "a very long password"));
    String token = res.text("url").replaceAll(".*handoff=", "");
    var other = signUp("other");
    assertThat(browser(other.host()).post("/api/v1/auth/handoff", Map.of("token", token)).status()).isEqualTo(401);
    // Any use spends the token, so it is now dead on its own workspace too.
    assertThat(browser(slug + ".localhost").post("/api/v1/auth/handoff", Map.of("token", token)).status()).isEqualTo(401);
  }

  @Test
  void passwordSignInWorksAndWrongPasswordsAreRejected() {
    var ws = signUp("login");
    var b = browser(ws.host());
    assertThat(b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", "wrong password here")).status())
        .isEqualTo(401);
    // Signed out, the company answers as one that doesn't exist (ADR 0052).
    assertThat(b.get("/api/v1/auth/me").status()).isEqualTo(404);
    var ok = b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(ok.status()).isEqualTo(200);
    assertThat(ok.body().path("mfaRequired").asBoolean()).isFalse();
    assertThat(b.get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(b.post("/api/v1/auth/logout", Map.of()).status()).isEqualTo(204);
    assertThat(b.get("/api/v1/auth/me").status()).isEqualTo(404);
    assertThat(b.get("/api/v1/auth/account").status()).isEqualTo(401);
  }

  @Test
  void repeatedFailuresAreThrottled() {
    var ws = signUp("throttle");
    var b = browser(ws.host());
    for (int i = 0; i < 10; i++) b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", "wrong password " + i));
    var locked = b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(locked.status()).isEqualTo(429);
  }

  @Test
  void stateChangingRequestsNeedTheCsrfHeader() throws Exception {
    var ws = signUp("csrf");
    var http = java.net.http.HttpClient.newHttpClient();
    var req = java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:" + port + "/api/v1/auth/login"))
        .header("X-Forwarded-Host", com.companybrain.support.Browser.APP).header("Content-Type", "application/json")
        .POST(java.net.http.HttpRequest.BodyPublishers.ofString(
            "{\"email\":\"" + ws.email() + "\",\"password\":\"" + ws.password() + "\"}"))
        .build();
    assertThat(http.send(req, java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(403);
  }

  @Test
  void mfaEnrolmentThenSignInNeedsACode() {
    var ws = signUp("mfa");
    var setup = ws.owner().post("/api/v1/auth/mfa/setup", Map.of("password", ws.password()));
    assertThat(setup.status()).isEqualTo(200);
    String secret = setup.text("secret");
    assertThat(ws.owner().post("/api/v1/auth/mfa/enable", Map.of("code", "000000")).status()).isEqualTo(400);
    var enabled = ws.owner().post("/api/v1/auth/mfa/enable", Map.of("code", totpNow(secret)));
    assertThat(enabled.status()).isEqualTo(200);
    assertThat(enabled.body().path("recoveryCodes").size()).isEqualTo(10);

    var b = browser(ws.host());
    var step1 = b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(step1.body().path("mfaRequired").asBoolean()).isTrue();
    // Half-signed-in sessions can't read anything: no company opens before the second step.
    assertThat(b.get("/api/v1/auth/me").status()).isEqualTo(404);
    assertThat(b.get("/api/v1/members").status()).isEqualTo(404);
    assertThat(b.post("/api/v1/auth/open", Map.of("slug", ws.slug())).status()).isIn(401, 403);
    assertThat(b.post("/api/v1/auth/mfa/verify", Map.of("code", "000000")).status()).isEqualTo(400);
    assertThat(b.post("/api/v1/auth/mfa/verify", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    assertThat(b.get("/api/v1/auth/me").body().path("user").path("mfaEnabled").asBoolean()).isTrue();
  }

  @Test
  void sessionIdChangesAtSignIn() {
    var ws = signUp("fixation");
    var b = browser(ws.host());
    b.get("/api/v1/auth/csrf");
    b.post("/api/v1/auth/login", Map.of("email", "nobody@example.com", "password", "wrong password here"));
    String before = b.cookie("CB_SESSION");
    b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(b.cookie("CB_SESSION")).isNotNull().isNotEqualTo(before);
  }

  /** Turns on MFA for the workspace owner and returns [secret, recovery codes...]. */
  private java.util.List<String> enableMfa(Workspace ws) {
    String secret = ws.owner().post("/api/v1/auth/mfa/setup", Map.of("password", ws.password())).text("secret");
    var codes = ws.owner().post("/api/v1/auth/mfa/enable", Map.of("code", totpNow(secret))).body().path("recoveryCodes");
    var out = new java.util.ArrayList<String>();
    out.add(secret);
    codes.forEach(c -> out.add(c.asString()));
    return out;
  }

  @Test
  void aRecoveryCodeStandsInForTheAuthenticatorOnce() {
    var ws = signUp("recover");
    var mfa = enableMfa(ws);
    String code = mfa.get(1);
    assertThat(code).matches("[a-z2-9]{5}-[a-z2-9]{5}");

    var b = browser(ws.host());
    b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(b.post("/api/v1/auth/mfa/verify", Map.of("code", code.toUpperCase())).status()).isEqualTo(200);
    assertThat(b.get("/api/v1/auth/me").body().path("user").path("recoveryCodesRemaining").asInt()).isEqualTo(9);
    // Used at sign-in on the shared address, before any company is open: still in the company's audit log.
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("user.mfa_recovery_code_used");

    var again = browser(ws.host());
    again.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(again.post("/api/v1/auth/mfa/verify", Map.of("code", code)).status()).isEqualTo(400);
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("user.mfa_recovery_code_used");
  }

  @Test
  void regeneratingRecoveryCodesRetiresTheOldOnes() {
    var ws = signUp("regen");
    var old = enableMfa(ws).get(1);
    var fresh = ws.owner().post("/api/v1/auth/mfa/recovery-codes", Map.of("password", ws.password()));
    assertThat(fresh.body().path("recoveryCodes").size()).isEqualTo(10);
    var b = browser(ws.host());
    b.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(b.post("/api/v1/auth/mfa/verify", Map.of("code", old)).status()).isEqualTo(400);
    assertThat(b.post("/api/v1/auth/mfa/verify", Map.of("code", fresh.body().path("recoveryCodes").get(0).asString())).status())
        .isEqualTo(200);
  }

  @Test
  void recoveryCodesNeedMfaTurnedOn() {
    var ws = signUp("nocodes");
    assertThat(ws.owner().post("/api/v1/auth/mfa/recovery-codes", Map.of("password", ws.password())).text("code")).isEqualTo("mfa_off");
  }
}
