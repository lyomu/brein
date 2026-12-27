package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * The same console on a self-hosted install (ADR 0043): billing, revenue and our licence records answer 404, and the
 * install's own check-in sends a version and two counts to a stand-in vendor and shows what came back.
 */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=selfhosted-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false",
    "cb.licence.required=true",
    "cb.version=1.0.0",
    "cb.install.check-in-token=cbi_install_test_token"})
class PlatformSelfHostedIT extends IntegrationTest {
  static final KeyPair VENDOR = PlatformExtensionsIT.keys();
  static final AtomicReference<String> RECEIVED = new AtomicReference<>();
  static final AtomicReference<String> RECEIVED_TOKEN = new AtomicReference<>();
  static final HttpServer STAND_IN = vendor();

  @MockitoBean Mailer mailer;

  static HttpServer vendor() {
    try {
      var s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      s.createContext("/check-in", ex -> {
        RECEIVED.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
        RECEIVED_TOKEN.set(ex.getRequestHeaders().getFirst("X-Check-In-Token"));
        byte[] out = "{\"latestVersion\":\"1.2.0\",\"notes\":\"Faster search.\",\"publishedAt\":null}".getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(200, out.length);
        ex.getResponseBody().write(out);
        ex.close();
      });
      s.start();
      return s;
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }

  @DynamicPropertySource
  static void install(DynamicPropertyRegistry r) {
    r.add("cb.licence.public-key", () -> Base64.getEncoder().encodeToString(VENDOR.getPublic().getEncoded()));
    r.add("cb.licence.key", () -> PlatformExtensionsIT.licence(VENDOR, "Self Hosted Co", 500, "2030-01-01T00:00:00Z"));
    r.add("cb.install.check-in-url", () -> "http://127.0.0.1:" + STAND_IN.getAddress().getPort() + "/check-in");
  }

  private Browser platform() {
    var b = browser("admin.localhost:3000");
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", "selfhosted-owner@companybrain.test", "password", "a long platform password")).text("next"))
        .isEqualTo("done");
    return b;
  }

  @Test
  void theConsoleHidesOurCloudsPartsAndChecksInWithOnlyAVersionAndCounts() {
    var p = platform();
    assertThat(p.get("/api/v1/platform/auth/me").body().path("selfHosted").asBoolean()).isTrue();
    for (String path : new String[] {"/api/v1/platform/revenue", "/api/v1/platform/billing", "/api/v1/platform/licences", "/api/v1/platform/installs",
        "/api/v1/platform/releases"}) {
      assertThat(p.get(path).status()).as(path).isEqualTo(404);
    }
    assertThat(browser("localhost").postWithHeader("/api/v1/webhooks/install-check-in",
        Map.of("installId", "abcdefgh-1234", "version", "1", "workspaces", 1, "people", 1), "X-Check-In-Token", "cbi_x").status()).isEqualTo(404);
    // the parts every install has are still here
    assertThat(p.get("/api/v1/platform/workspaces").status()).isEqualTo(200);

    var before = p.get("/api/v1/platform/install");
    assertThat(before.status()).isEqualTo(200);
    assertThat(before.body().path("licence").path("state").asString()).isEqualTo("valid");
    assertThat(before.body().path("checkInOn").asBoolean()).isTrue();
    assertThat(before.text("checkInTo")).isEqualTo("127.0.0.1");
    String installId = before.text("installId");

    var after = p.post("/api/v1/platform/install/check-in", Map.of());
    assertThat(after.status()).isEqualTo(200);
    assertThat(after.body().path("lastOkAt").isNull()).isFalse();
    assertThat(after.text("latestVersion")).isEqualTo("1.2.0");
    assertThat(after.body().path("upToDate").asBoolean()).isFalse();
    assertThat(RECEIVED_TOKEN.get()).isEqualTo("cbi_install_test_token");
    assertThat(RECEIVED.get()).contains("\"installId\":\"" + installId + "\"").contains("\"version\":\"1.0.0\"");
    assertThat(RECEIVED.get().replaceAll("\"(installId|version|workspaces|people)\":(\"[^\"]*\"|\\d+)", "").replaceAll("[{},\\s]", "")).isEmpty();
  }

  @Test
  void supportAccessIsOnlyOnOurCloud() {
    var p = platform();
    String console = "/api/v1/platform/workspaces/" + java.util.UUID.randomUUID() + "/support";
    assertThat(p.get(console).status()).isEqualTo(404);
    assertThat(p.post(console + "/requests", Map.of("reason", "a customer asked")).status()).isEqualTo(404);
    assertThat(p.post(console + "/break-glass", Map.of("reason", "an incident")).status()).isEqualTo(404);

    var ws = signUp("sh-support");
    assertThat(ws.owner().get("/api/v1/support-access").status()).isEqualTo(404);
    assertThat(ws.owner().post("/api/v1/support-access/offers", Map.of()).status()).isEqualTo(404);
    assertThat(browser(ws.host()).post("/api/v1/support/enter", Map.of("token", "made-up")).status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/support/repairs").status()).isEqualTo(404);
    // the rest of the workspace still answers
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
  }
}
