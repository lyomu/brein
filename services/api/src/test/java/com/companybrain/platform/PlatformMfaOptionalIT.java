package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** With PLATFORM_REQUIRE_MFA=false (local development), the password alone signs a platform admin in. */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=dev-ops@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false"})
class PlatformMfaOptionalIT extends IntegrationTest {
  @Test
  void passwordAloneIsEnoughWhenMfaIsOff() {
    var b = browser("admin.localhost:3000");
    var step = b.post("/api/v1/platform/auth/login",
        Map.of("email", "dev-ops@companybrain.test", "password", "a long platform password"));
    assertThat(step.text("next")).isEqualTo("done");
    assertThat(b.get("/api/v1/platform/tenants").status()).isEqualTo(200);
    assertThat(b.post("/api/v1/platform/auth/login",
        Map.of("email", "dev-ops@companybrain.test", "password", "wrong password here")).status()).isEqualTo(401);
  }
}
