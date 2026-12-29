package com.companybrain.tenancy;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.tenancy.RequestHost.Kind;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** A host name never names a company (ADR 0052): a company's old subdomain is just an unknown host. */
class RequestHostTest {
  @ParameterizedTest
  @CsvSource({
      "localhost, ROOT",
      "localhost:3000, ROOT",
      "acme.localhost:3000, UNKNOWN",
      "ACME.Localhost, UNKNOWN",
      "acme.localhost., UNKNOWN",
      "admin.localhost:3000, PLATFORM",
      "app.localhost:3000, APP",
      "APP.localhost, APP",
      "app.localhost., APP",
      "'app.localhost, evil.example', APP",
      "'acme.localhost, app.localhost', UNKNOWN",
      "a.b.localhost, UNKNOWN",
      "app.app.localhost, UNKNOWN",
      "evil.example, UNKNOWN",
      "localhost.evil.example, UNKNOWN",
      "acmelocalhost, UNKNOWN",
      "[::1]:8080, UNKNOWN",
      "'', UNKNOWN"
  })
  void classifies(String host, Kind kind) {
    assertThat(RequestHost.classify(host, "localhost", "admin").kind()).isEqualTo(kind);
  }
}
