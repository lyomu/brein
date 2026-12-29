package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/**
 * Signing in on the shared address (ADR 0052 step 2): one session holds one person, each company is
 * opened separately, and each company's own rules apply to it alone.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class SharedSignInIT extends IntegrationTest {
  private static final String APP = "app.localhost:3000";
  private static final String PASSWORD = "another long password";

  private Workspace a;
  private Workspace b;

  @BeforeAll
  void twoCompanies() {
    a = signUp("ssa");
    b = signUp("ssb");
    a.owner().post("/api/v1/departments", Map.of("name", "A only"));
    b.owner().post("/api/v1/departments", Map.of("name", "B only"));
  }

  private static String w(String slug, String apiPath) {
    return "/api/v1/w/" + slug + apiPath.substring("/api/v1".length());
  }

  /** Someone who belongs to both companies: a member of A, and an admin of B. */
  private String inBoth(String name) {
    String email = name + "@" + a.slug() + ".example.com";
    invite(a, email, "member", null);
    invite(b, email, "member", "admin");
    return email;
  }

  private Browser signIn(String email, String password) {
    var browser = browser(APP);
    var res = browser.post("/api/v1/auth/login", Map.of("email", email, "password", password));
    assertThat(res.status()).as("sign-in").isEqualTo(200);
    assertThat(res.body().path("mfaRequired").asBoolean()).isFalse();
    return browser;
  }

  private static Browser.Response open(Browser browser, String slug) {
    return browser.post("/api/v1/auth/open", Map.of("slug", slug));
  }

  private static Map<String, Object> security(int hours, List<String> ips) {
    var body = new HashMap<String, Object>();
    body.put("requireMfa", false);
    body.put("mfaGraceUntil", null);
    body.put("sessionHours", hours);
    body.put("idleMinutes", null);
    body.put("ipAllow", ips);
    return body;
  }

  // --- One sign-in, companies opened one by one -----------------------------------------------------

  @Test
  void signingInOpensNothingUntilACompanyIsChosen() {
    String email = inBoth("chooser");
    var person = signIn(email, PASSWORD);
    var account = person.get("/api/v1/auth/account");
    assertThat(account.status()).isEqualTo(200);
    assertThat(account.body().path("user").path("email").asString()).isEqualTo(email);
    assertThat(account.body().path("workspaces").toString()).contains(a.slug(), b.slug()).doesNotContain("\"open\":true");

    assertThat(person.get(w(a.slug(), "/api/v1/departments")).status()).isEqualTo(404);
    // Without a company in the path there is no company.
    assertThat(person.get("/api/v1/departments").status()).isIn(401, 403);
  }

  @Test
  void twoCompaniesWorkSideBySideWithNothingCrossingOver() {
    var person = signIn(inBoth("twotabs"), PASSWORD);
    assertThat(open(person, a.slug()).status()).isEqualTo(200);
    assertThat(open(person, b.slug()).status()).isEqualTo(200);

    // Interleaved, as two tabs would.
    var inA = person.get(w(a.slug(), "/api/v1/departments")).body().toString();
    var inB = person.get(w(b.slug(), "/api/v1/departments")).body().toString();
    assertThat(inA).contains("A only").doesNotContain("B only");
    assertThat(inB).contains("B only").doesNotContain("A only");
    assertThat(person.get(w(a.slug(), "/api/v1/auth/me")).body().path("tenant").path("slug").asString()).isEqualTo(a.slug());
    assertThat(person.get(w(b.slug(), "/api/v1/auth/me")).body().path("tenant").path("slug").asString()).isEqualTo(b.slug());
    assertThat(person.post(w(b.slug(), "/api/v1/departments"), Map.of("name", "Made in B's tab")).status()).isEqualTo(201);
    assertThat(person.get(w(a.slug(), "/api/v1/departments")).body().toString()).doesNotContain("Made in B's tab");
    assertThat(person.get("/api/v1/auth/account").body().path("workspaces").toString()).contains("\"open\":true");
  }

  @Test
  void openingACompanyYouDontBelongToLooksLikeOpeningOneThatDoesntExist() {
    var stranger = signIn(a.email(), a.password());
    var notMine = open(stranger, b.slug());
    var none = open(stranger, "nobody-here");
    assertThat(notMine.status()).isEqualTo(404);
    assertThat(notMine.body()).isEqualTo(none.body());
    assertThat(stranger.get(w(b.slug(), "/api/v1/departments")).status()).isEqualTo(404);
  }

  @Test
  void aWrongPasswordOpensNothing() {
    var res = browser(APP).post("/api/v1/auth/login", Map.of("email", a.email(), "password", "not the password"));
    assertThat(res.status()).isEqualTo(401);
  }

  @Test
  void aCompanysOldAddressSignsNobodyIn() {
    var replay = browserOnHost(a.host());
    assertThat(replay.post("/api/v1/auth/login", Map.of("email", a.email(), "password", a.password())).status()).isEqualTo(404);
    replay.on(APP);
    assertThat(replay.get(w(a.slug(), "/api/v1/departments")).status()).isEqualTo(404);
    assertThat(open(replay, a.slug()).status()).isIn(401, 403);
  }

  @Test
  void anotherPersonSigningInReplacesTheSession() {
    var person = signIn(inBoth("first"), PASSWORD);
    assertThat(open(person, a.slug()).status()).isEqualTo(200);
    assertThat(person.post("/api/v1/auth/login", Map.of("email", b.email(), "password", b.password())).status()).isEqualTo(200);
    assertThat(person.get(w(a.slug(), "/api/v1/departments")).status()).isEqualTo(404);
    assertThat(person.get("/api/v1/auth/account").body().path("user").path("email").asString()).isEqualTo(b.email());
  }

  @Test
  void signingOutClosesEveryCompany() {
    var person = signIn(inBoth("leaving"), PASSWORD);
    open(person, a.slug());
    open(person, b.slug());
    assertThat(person.post("/api/v1/auth/logout", Map.of()).status()).isEqualTo(204);
    assertThat(person.get(w(a.slug(), "/api/v1/departments")).status()).isEqualTo(404);
    assertThat(person.get(w(b.slug(), "/api/v1/departments")).status()).isEqualTo(404);
    assertThat(person.get("/api/v1/auth/account").status()).isEqualTo(401);
  }

  // --- Each company's own rules, for that company only ------------------------------------------------

  @Test
  void anAllowListClosesOnlyItsOwnCompany() {
    var c = signUp("ssc");
    var d = signUp("ssd");
    String email = "roamer@" + c.slug() + ".example.com";
    invite(c, email, "member", null);
    invite(d, email, "member", null);
    var person = signIn(email, PASSWORD);
    assertThat(open(person, c.slug()).status()).isEqualTo(200);
    assertThat(open(person, d.slug()).status()).isEqualTo(200);
    assertThat(c.owner().put("/api/v1/workspace/security", security(12, List.of("127.0.0.1"))).status()).isEqualTo(200);

    var outside = person.withHeader("X-Forwarded-For", "198.51.100.7").get(w(c.slug(), "/api/v1/departments"));
    assertThat(outside.status()).isEqualTo(403);
    assertThat(outside.text("code")).isEqualTo("ip_not_allowed");
    // C is closed; D is untouched.
    assertThat(person.get(w(c.slug(), "/api/v1/departments")).status()).isEqualTo(404);
    assertThat(person.get(w(d.slug(), "/api/v1/departments")).status()).isEqualTo(200);
    // And C can't be opened again from outside its network.
    var reopen = person.withHeader("X-Forwarded-For", "198.51.100.7").post("/api/v1/auth/open", Map.of("slug", c.slug()));
    assertThat(reopen.text("code")).isEqualTo("ip_not_allowed");
  }

  @Test
  void signingEveryoneOutOfOneCompanyLeavesTheOthersOpen() {
    // Its own company, so the other tests' sessions in A survive.
    var e = signUp("sse");
    String email = "revoked@" + e.slug() + ".example.com";
    invite(e, email, "member", null);
    invite(b, email, "member", null);
    var person = signIn(email, PASSWORD);
    open(person, e.slug());
    open(person, b.slug());
    var owner = signIn(e.email(), e.password());
    assertThat(open(owner, e.slug()).status()).isEqualTo(200);
    assertThat(owner.post(w(e.slug(), "/api/v1/workspace/security/sign-out-everyone"), Map.of()).status()).isEqualTo(200);

    assertThat(person.get(w(e.slug(), "/api/v1/departments")).status()).isIn(401, 404);
    assertThat(person.get(w(b.slug(), "/api/v1/departments")).status()).isEqualTo(200);
    // The owner who did it carries on.
    assertThat(owner.get(w(e.slug(), "/api/v1/departments")).status()).isEqualTo(200);
  }

  @Test
  void deactivationInOneCompanyLeavesTheOtherOpen() {
    String email = inBoth("deactivated");
    var person = signIn(email, PASSWORD);
    open(person, a.slug());
    open(person, b.slug());
    String membershipId = person.get(w(a.slug(), "/api/v1/auth/me")).body().path("user").path("membershipId").asString();
    assertThat(a.owner().post("/api/v1/members/" + membershipId + "/deactivate", Map.of()).status()).isLessThan(300);
    assertThat(person.get(w(a.slug(), "/api/v1/departments")).status()).isIn(401, 404);
    assertThat(person.get(w(b.slug(), "/api/v1/departments")).status()).isEqualTo(200);
  }

  @Test
  void changingYourPasswordKeepsThisSessionAndEndsTheOthers() {
    String email = inBoth("rotator");
    var here = signIn(email, PASSWORD);
    open(here, a.slug());
    open(here, b.slug());
    var elsewhere = signIn(email, PASSWORD);
    open(elsewhere, a.slug());

    var changed = here.post(w(a.slug(), "/api/v1/auth/password/change"),
        Map.of("currentPassword", PASSWORD, "newPassword", "a brand new long password"));
    assertThat(changed.status()).isLessThan(300);
    assertThat(here.get(w(a.slug(), "/api/v1/departments")).status()).isEqualTo(200);
    assertThat(here.get(w(b.slug(), "/api/v1/departments")).status()).isEqualTo(200);
    assertThat(elsewhere.get(w(a.slug(), "/api/v1/departments")).status()).isIn(401, 404);
    assertThat(elsewhere.get("/api/v1/auth/account").status()).isEqualTo(401);
  }

  // --- Two-step sign-in ---------------------------------------------------------------------------------

  @Test
  void twoStepComesBeforeAnyCompanyOpens() {
    var c = signUp("ssm");
    var owner = signIn(c.email(), c.password());
    open(owner, c.slug());
    String secret = owner.post(w(c.slug(), "/api/v1/auth/mfa/setup"), Map.of("password", c.password())).text("secret");
    assertThat(owner.post(w(c.slug(), "/api/v1/auth/mfa/enable"), Map.of("code", totpNow(secret))).status()).isEqualTo(200);

    var again = browser(APP);
    var step = again.post("/api/v1/auth/login", Map.of("email", c.email(), "password", c.password()));
    assertThat(step.body().path("mfaRequired").asBoolean()).isTrue();
    assertThat(open(again, c.slug()).status()).isIn(401, 403);
    assertThat(again.get("/api/v1/auth/account").status()).isEqualTo(401);
    assertThat(again.post("/api/v1/auth/mfa/verify", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    assertThat(open(again, c.slug()).status()).isEqualTo(200);
    assertThat(again.get(w(c.slug(), "/api/v1/departments")).status()).isEqualTo(200);
  }

  @Test
  void accountWideTwoStepChangesNeedYourPasswordOrACode() {
    var c = signUp("ssp");
    var owner = signIn(c.email(), c.password());
    open(owner, c.slug());
    var bare = owner.post(w(c.slug(), "/api/v1/auth/mfa/setup"), Map.of());
    assertThat(bare.status()).isEqualTo(400);
    assertThat(bare.text("code")).isEqualTo("proof_required");
    assertThat(owner.post(w(c.slug(), "/api/v1/auth/mfa/setup"), Map.of("password", "not it")).text("code")).isEqualTo("wrong_password");

    String secret = owner.post(w(c.slug(), "/api/v1/auth/mfa/setup"), Map.of("password", c.password())).text("secret");
    assertThat(owner.post(w(c.slug(), "/api/v1/auth/mfa/enable"), Map.of("code", totpNow(secret))).status()).isEqualTo(200);

    assertThat(owner.post(w(c.slug(), "/api/v1/auth/mfa/recovery-codes"), Map.of()).text("code")).isEqualTo("proof_required");
    assertThat(owner.post(w(c.slug(), "/api/v1/auth/mfa/recovery-codes"), Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    // Replacing the authenticator app once it is on takes a current code too, not only the password.
    assertThat(owner.post(w(c.slug(), "/api/v1/auth/mfa/setup"), Map.of("password", c.password())).text("code")).isEqualTo("proof_required");
    assertThat(owner.post(w(c.slug(), "/api/v1/auth/mfa/setup"), Map.of("password", c.password(), "code", totpNow(secret))).status()).isEqualTo(200);
  }
}
