package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** Joining the platform team, two-step, fresh codes and every way back in (ADR 0041). */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=access-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password"})
class StaffAccessIT extends IntegrationTest {
  private static final String AUTH = "/api/v1/platform/auth";
  private static final String PASSWORD = "a long platform password";
  private static final String WHY = "New support hire";

  @MockitoBean Mailer mailer;
  @Autowired SessionRepository<? extends Session> sessions;
  private final Map<String, String> lastMail = new ConcurrentHashMap<>();

  @BeforeEach
  void mail() {
    when(mailer.send(anyString(), anyString(), anyString())).thenAnswer(i -> {
      lastMail.put(i.getArgument(0), i.getArgument(2));
      return true;
    });
  }

  private String token(String email) {
    return lastMail.get(email).replaceAll("(?s).*token=([^\\s]+).*", "$1");
  }

  private record Enrolled(Browser browser, String secret, java.util.List<String> codes) {}

  private Enrolled enrol(Browser b) {
    String secret = b.post(AUTH + "/mfa/setup", Map.of()).text("secret");
    var done = b.post(AUTH + "/mfa/enable", Map.of("code", totpNow(secret)));
    assertThat(done.status()).isEqualTo(200);
    var codes = new java.util.ArrayList<String>();
    done.body().path("recoveryCodes").forEach(c -> codes.add(c.asString()));
    assertThat(codes).hasSize(10);
    return new Enrolled(b, secret, codes);
  }

  private static Map<String, String> login(String email, String password) {
    return Map.of("email", email, "password", password);
  }

  @SuppressWarnings("unchecked")
  private void codeWasEnteredLongAgo(Browser b) {
    var repo = (SessionRepository<Session>) sessions;
    var s = repo.findById(new String(java.util.Base64.getDecoder().decode(b.cookie("CB_SESSION"))));
    s.setAttribute("cb.staffCodeAt", System.currentTimeMillis() - 6 * 60_000);
    repo.save(s);
  }

  @Test
  void invitingJoiningAndEveryWayBackIn() {
    String host = "admin.localhost:3000";
    var ownerBrowser = browser(host);
    assertThat(ownerBrowser.post(AUTH + "/login", login("access-owner@companybrain.test", PASSWORD)).text("next")).isEqualTo("enrol");
    var owner = enrol(ownerBrowser);
    String email = unique("sup") + "@companybrain.test";
    var invitation = Map.of("email", email, "role", "support", "reason", WHY);

    // Sensitive actions need a code from the last five minutes.
    codeWasEnteredLongAgo(owner.browser());
    var stale = owner.browser().post("/api/v1/platform/staff/invitations", invitation);
    assertThat(stale.status()).isEqualTo(428);
    assertThat(stale.text("code")).isEqualTo("fresh_code_required");
    assertThat(owner.browser().post("/api/v1/platform/account/confirm", Map.of("code", "000000x")).status()).isEqualTo(400);
    assertThat(owner.browser().post("/api/v1/platform/account/confirm", Map.of("code", totpNow(owner.secret()))).status()).isEqualTo(204);
    assertThat(owner.browser().post("/api/v1/platform/staff/invitations", invitation).status()).isEqualTo(200);

    // The link works once, and joining goes straight on to two-step.
    var accept = Map.of("token", token(email), "name", "Sam Support", "password", "sam's long password");
    var sam = browser(host);
    assertThat(sam.post(AUTH + "/invitations/accept", accept).text("next")).isEqualTo("enrol");
    assertThat(sam.get("/api/v1/platform/tenants").status()).isIn(401, 403);
    assertThat(browser(host).post(AUTH + "/invitations/accept", accept).text("code")).isEqualTo("invalid_invitation");
    var joined = enrol(sam);
    assertThat(sam.get(AUTH + "/me").text("role")).isEqualTo("support");

    // A recovery code signs in once.
    var other = browser(host);
    other.post(AUTH + "/login", login(email, "sam's long password"));
    assertThat(other.post(AUTH + "/mfa/verify", Map.of("code", joined.codes().getFirst())).text("next")).isEqualTo("done");
    assertThat(other.get(AUTH + "/me").body().path("recoveryCodesLeft").asInt()).isEqualTo(9);
    var again = browser(host);
    again.post(AUTH + "/login", login(email, "sam's long password"));
    assertThat(again.post(AUTH + "/mfa/verify", Map.of("code", joined.codes().getFirst())).status()).isEqualTo(400);

    // Changing the password ends the other sessions, not this one.
    assertThat(sam.post("/api/v1/platform/account/password", Map.of("currentPassword", "wrong", "newPassword", "sam's second password")).status()).isEqualTo(400);
    assertThat(sam.post("/api/v1/platform/account/password", Map.of("currentPassword", "sam's long password", "newPassword", "sam's second password")).status()).isEqualTo(204);
    assertThat(sam.get("/api/v1/platform/tenants").status()).isEqualTo(200);
    assertThat(other.get("/api/v1/platform/tenants").status()).isEqualTo(401);

    // A reset by email works once, says nothing about unknown addresses, and keeps two-step on.
    assertThat(browser(host).post(AUTH + "/password/forgot", Map.of("email", "nobody@companybrain.test")).status()).isEqualTo(202);
    assertThat(browser(host).post(AUTH + "/password/forgot", Map.of("email", email)).status()).isEqualTo(202);
    var reset = Map.of("token", token(email), "password", "sam's third password");
    assertThat(browser(host).post(AUTH + "/password/reset", reset).status()).isEqualTo(204);
    assertThat(browser(host).post(AUTH + "/password/reset", reset).text("code")).isEqualTo("invalid_reset_link");
    assertThat(sam.get("/api/v1/platform/tenants").status()).isEqualTo(401);
    var back = browser(host);
    assertThat(back.post(AUTH + "/login", login(email, "sam's third password")).text("next")).isEqualTo("mfa");
    assertThat(back.post(AUTH + "/mfa/verify", Map.of("code", totpNow(joined.secret()))).text("next")).isEqualTo("done");

    // Lost phone and codes: an Owner resets two-step, and it is set up again at the next sign-in.
    String id = back.get(AUTH + "/me").text("id");
    assertThat(owner.browser().post("/api/v1/platform/staff/" + id + "/two-step/reset", Map.of("reason", "Lost phone")).status()).isEqualTo(204);
    assertThat(back.get("/api/v1/platform/tenants").status()).isEqualTo(401);
    assertThat(browser(host).post(AUTH + "/login", login(email, "sam's third password")).text("next")).isEqualTo("enrol");
  }
}
