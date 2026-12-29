package com.companybrain.tenancy;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.tenancy.RequestHost.Kind;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class RequestHostTest {
  @ParameterizedTest
  @CsvSource({
      "localhost, ROOT, ",
      "localhost:3000, ROOT, ",
      "acme.localhost:3000, TENANT, acme",
      "ACME.Localhost, TENANT, acme",
      "acme.localhost., TENANT, acme",
      "admin.localhost:3000, PLATFORM, ",
      "app.localhost:3000, APP, ",
      "APP.localhost, APP, ",
      "'acme.localhost, evil.example', TENANT, acme",
      "a.b.localhost, UNKNOWN, ",
      "evil.example, UNKNOWN, ",
      "localhost.evil.example, UNKNOWN, ",
      "acmelocalhost, UNKNOWN, ",
      "[::1]:8080, UNKNOWN, ",
      "'', UNKNOWN, "
  })
  void classifies(String host, Kind kind, String slug) {
    var result = RequestHost.classify(host, "localhost", "admin");
    assertThat(result.kind()).isEqualTo(kind);
    assertThat(result.slug()).isEqualTo(slug);
  }
}
