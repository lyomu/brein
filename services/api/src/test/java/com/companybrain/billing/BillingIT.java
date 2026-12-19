package com.companybrain.billing;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Subscriptions against a stand-in payment provider, and signed provider webhooks (ADR 0034). Not run against a real provider. */
class BillingIT extends IntegrationTest {
  private static final String SECRET = "whsec_test_only";
  private static final List<String> CALLS = new CopyOnWriteArrayList<>();
  private static final HttpServer PROVIDER = start();

  private static HttpServer start() {
    try {
      var s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      s.createContext("/", ex -> {
        String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        CALLS.add(ex.getRequestMethod() + " " + ex.getRequestURI().getPath() + " " + body);
        String path = ex.getRequestURI().getPath();
        byte[] out = switch (ex.getRequestMethod() + " " + path) {
          case "POST /customers" -> "{\"id\":\"cus_1\"}".getBytes(StandardCharsets.UTF_8);
          case "POST /subscriptions" -> "{\"id\":\"sub_1\",\"status\":\"active\",\"currentPeriodEnd\":\"2027-02-01T00:00:00Z\"}".getBytes(StandardCharsets.UTF_8);
          default -> new byte[0];
        };
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(200, out.length == 0 ? -1 : out.length);
        if (out.length > 0) ex.getResponseBody().write(out);
        ex.close();
      });
      s.start();
      return s;
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  @DynamicPropertySource
  static void provider(DynamicPropertyRegistry r) {
    r.add("cb.billing.provider-url", () -> "http://127.0.0.1:" + PROVIDER.getAddress().getPort());
    r.add("cb.billing.webhook-secret", () -> SECRET);
  }

  @AfterAll
  static void stop() {
    PROVIDER.stop(0);
  }

  private static String sign(String body) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
  }

  @Test
  void anOwnerSubscribesAndTheSeatLimitFollows() {
    var ws = signUp("bill");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get("/api/v1/billing").status()).isEqualTo(403);
    assertThat(ws.owner().get("/api/v1/billing").body().path("status").asString()).isEqualTo("none");
    assertThat(kofi.post("/api/v1/billing/subscribe", Map.of("plan", "team", "seats", 5)).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/billing/subscribe", Map.of("plan", "enterprise", "seats", 5)).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/billing/subscribe", Map.of("plan", "team", "seats", 1)).status()).isEqualTo(400); // two people are active
    var done = ws.owner().post("/api/v1/billing/subscribe", Map.of("plan", "team", "seats", 3));
    assertThat(done.status()).isEqualTo(200);
    assertThat(done.text("status")).isEqualTo("active");
    assertThat(done.body().path("monthlyCents").asLong()).isEqualTo(2400);
    assertThat(CALLS.stream().anyMatch(c -> c.startsWith("POST /subscriptions") && c.contains("\"seats\":3"))).isTrue();
    // the third seat is free, the fourth person is refused
    assertThat(invite(ws, "third@" + ws.slug() + ".example.com", "member", null)).isNotNull();
    assertThat(ws.owner().post("/api/v1/invitations", Map.of("email", "fourth@" + ws.slug() + ".example.com", "role", "member")).status()).isEqualTo(409);
    assertThat(ws.owner().post("/api/v1/billing/cancel", Map.of()).text("status")).isEqualTo("cancelled");
  }

  @Test
  void aProviderEventNeedsAGoodSignatureAndPaidInvoicesAreListedOnce() throws Exception {
    var ws = signUp("bill2");
    String event = "{\"id\":\"evt_1\",\"type\":\"invoice.paid\",\"data\":{\"description\":\"Team, January\",\"amountCents\":2400}}";
    assertThat(ws.owner().postWithHeader("/api/v1/webhooks/billing", event.getBytes(StandardCharsets.UTF_8), "X-Billing-Signature", "deadbeef").status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/webhooks/billing", event.getBytes(StandardCharsets.UTF_8)).status()).isEqualTo(403); // no signature
    for (int i = 0; i < 2; i++) {
      assertThat(ws.owner().postWithHeader("/api/v1/webhooks/billing", event.getBytes(StandardCharsets.UTF_8), "X-Billing-Signature", sign(event)).status()).isEqualTo(204);
    }
    assertThat(ws.owner().get("/api/v1/billing").body().path("invoices")).hasSize(1);
    String past = "{\"id\":\"evt_2\",\"type\":\"subscription.updated\",\"data\":{\"status\":\"past_due\"}}";
    ws.owner().post("/api/v1/billing/subscribe", Map.of("plan", "team", "seats", 2));
    assertThat(ws.owner().postWithHeader("/api/v1/webhooks/billing", past.getBytes(StandardCharsets.UTF_8), "X-Billing-Signature", sign(past)).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/billing").text("status")).isEqualTo("past_due");
  }
}
