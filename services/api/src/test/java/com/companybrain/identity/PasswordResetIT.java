package com.companybrain.identity;

import com.companybrain.shared.Mailer;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

class PasswordResetIT extends IntegrationTest {
  static final String NEW_PASSWORD = "a brand new long password";

  @MockitoSpyBean Mailer mailer;

  /** Asks for a reset on the workspace and returns the token from the email. */
  private String requestReset(Workspace ws) {
    clearInvocations(mailer);
    assertThat(browser(ws.host()).post("/api/v1/auth/password/forgot", Map.of("email", ws.email())).status())
        .isEqualTo(202);
    var body = ArgumentCaptor.forClass(String.class);
    verify(mailer, atLeastOnce()).send(eq(ws.email()), anyString(), body.capture());
    return body.getValue().replaceAll("(?s).*reset-password\\?token=(\\S+).*", "$1");
  }

  private int signIn(Workspace ws, String password) {
    return browser(ws.host()).post("/api/v1/auth/login", Map.of("email", ws.email(), "password", password)).status();
  }

  @Test
  void unknownAddressesGetTheSameAnswerAndNoEmail() {
    var ws = signUp("noenum");
    clearInvocations(mailer);
    var res = browser(ws.host()).post("/api/v1/auth/password/forgot", Map.of("email", "nobody-here@example.com"));
    assertThat(res.status()).isEqualTo(202);
    verify(mailer, never()).send(anyString(), anyString(), anyString());
  }

  @Test
  void aResetLinkSetsTheNewPasswordAndWorksOnce() {
    var ws = signUp("reset");
    String token = requestReset(ws);
    var b = browser(ws.host());
    assertThat(b.post("/api/v1/auth/password/reset", Map.of("token", token, "password", "short")).status())
        .isEqualTo(400);
    assertThat(b.post("/api/v1/auth/password/reset", Map.of("token", token, "password", NEW_PASSWORD)).status())
        .isEqualTo(204);
    assertThat(signIn(ws, ws.password())).isEqualTo(401);
    assertThat(signIn(ws, NEW_PASSWORD)).isEqualTo(200);
    var again = b.post("/api/v1/auth/password/reset", Map.of("token", token, "password", "yet another long password"));
    assertThat(again.status()).isEqualTo(400);
    assertThat(again.text("code")).isEqualTo("invalid_reset_link");
  }

  @Test
  void aLinkOnlyWorksOnTheWorkspaceItWasAskedFrom() {
    var ws = signUp("home");
    var other = signUp("away");
    String token = requestReset(ws);
    assertThat(browser(other.host()).post("/api/v1/auth/password/reset",
        Map.of("token", token, "password", NEW_PASSWORD)).status()).isEqualTo(400);
    assertThat(signIn(ws, ws.password())).isEqualTo(200);
  }

  @Test
  void expiredLinksAreRefused() throws Exception {
    var ws = signUp("expired");
    String token = requestReset(ws);
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.execute("update password_resets set expires_at = now() - interval '1 minute'");
    }
    assertThat(browser(ws.host()).post("/api/v1/auth/password/reset",
        Map.of("token", token, "password", NEW_PASSWORD)).status()).isEqualTo(400);
  }

  @Test
  void resettingEndsExistingSessions() {
    var ws = signUp("revoke");
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
    String token = requestReset(ws);
    assertThat(browser(ws.host()).post("/api/v1/auth/password/reset",
        Map.of("token", token, "password", NEW_PASSWORD)).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(401);
  }

  @Test
  void twoStepVerificationStillAppliesAfterAReset() {
    var ws = signUp("resetmfa");
    String secret = ws.owner().post("/api/v1/auth/mfa/setup", Map.of("password", ws.password())).text("secret");
    ws.owner().post("/api/v1/auth/mfa/enable", Map.of("code", totpNow(secret)));
    String token = requestReset(ws);
    browser(ws.host()).post("/api/v1/auth/password/reset", Map.of("token", token, "password", NEW_PASSWORD));
    var step1 = browser(ws.host()).post("/api/v1/auth/login", Map.of("email", ws.email(), "password", NEW_PASSWORD));
    assertThat(step1.body().path("mfaRequired").asBoolean()).isTrue();
  }

  @Test
  void requestsAreThrottled() {
    var ws = signUp("resetspam");
    var b = browser(ws.host());
    for (int i = 0; i < 10; i++) b.post("/api/v1/auth/password/forgot", Map.of("email", ws.email()));
    assertThat(b.post("/api/v1/auth/password/forgot", Map.of("email", ws.email())).status()).isEqualTo(429);
  }

  @Test
  void changingYourPasswordKeepsThisSessionAndEndsTheOthers() {
    var ws = signUp("change");
    var second = browser(ws.host());
    assertThat(second.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password())).status())
        .isEqualTo(200);
    var wrong = ws.owner().post("/api/v1/auth/password/change",
        Map.of("currentPassword", "not my password at all", "newPassword", NEW_PASSWORD));
    assertThat(wrong.status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/auth/password/change",
        Map.of("currentPassword", ws.password(), "newPassword", NEW_PASSWORD)).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(second.get("/api/v1/auth/me").status()).isEqualTo(401);
    assertThat(signIn(ws, NEW_PASSWORD)).isEqualTo(200);
  }
}
