package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;

/** Request ids for tracing, and service metrics that only platform operators may read (p6-14). */
class ObservabilityIT extends IntegrationTest {
  private HttpResponse<String> get(String path, String requestId, String host) throws Exception {
    var b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + com.companybrain.support.Browser.pathFor(com.companybrain.support.Browser.companyOf(host), path, false)))
        .header("X-Forwarded-Host", com.companybrain.support.Browser.hostFor(host));
    if (requestId != null) b.header("X-Request-Id", requestId);
    return HttpClient.newHttpClient().send(b.build(), HttpResponse.BodyHandlers.ofString());
  }

  @Test
  void everyAnswerCarriesARequestIdAndOnlyPlainOnesAreKept() throws Exception {
    var plain = get("/actuator/health", "trace-abc12345", "localhost");
    assertThat(plain.headers().firstValue("X-Request-Id")).contains("trace-abc12345");
    var forged = get("/actuator/health", "bad id; forged log line {x}", "localhost");
    String made = forged.headers().firstValue("X-Request-Id").orElseThrow();
    assertThat(made).matches("[0-9a-f-]{36}");
    assertThat(get("/actuator/health", null, "localhost").headers().firstValue("X-Request-Id")).isPresent();
  }

  @Test
  void metricsAreClosedToStrangersAndWorkspaceOwners() throws Exception {
    var ws = signUp("obs");
    assertThat(get("/actuator/metrics", null, ws.host()).statusCode()).isIn(401, 403);
    assertThat(ws.owner().getForText("/actuator/metrics").status()).isIn(401, 403);
    assertThat(get("/actuator/env", null, ws.host()).statusCode()).isIn(401, 403, 404);
  }

  @Test
  void prometheusIsClosedWhenNoTokenIsConfigured() throws Exception {
    assertThat(get("/actuator/prometheus", null, "localhost").statusCode()).isIn(401, 403);
  }
}
