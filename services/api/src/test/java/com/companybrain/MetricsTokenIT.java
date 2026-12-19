package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** Prometheus metrics are served only to a scraper that sends the configured bearer token (ADR 0036). */
@TestPropertySource(properties = "cb.metrics-token=scrape-secret-0001")
class MetricsTokenIT extends IntegrationTest {
  private HttpResponse<String> scrape(String authorization) throws Exception {
    var b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/actuator/prometheus"));
    if (authorization != null) b.header("Authorization", authorization);
    return HttpClient.newHttpClient().send(b.build(), HttpResponse.BodyHandlers.ofString());
  }

  @Test
  void onlyTheRightTokenGetsTheMetrics() throws Exception {
    assertThat(scrape(null).statusCode()).isIn(401, 403);
    assertThat(scrape("Bearer wrong").statusCode()).isIn(401, 403);
    assertThat(scrape("scrape-secret-0001").statusCode()).isIn(401, 403);
    var ok = scrape("Bearer scrape-secret-0001");
    assertThat(ok.statusCode()).isEqualTo(200);
    assertThat(ok.body()).contains("jvm_memory_used_bytes").contains("http_server_requests");
    // The metrics never carry tenant names or people
    assertThat(ok.body()).doesNotContain("@");
  }
}
