package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.test.context.TestPropertySource;

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=ops@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password"})
class PlatformAdminIT extends IntegrationTest {
  private static final String HOST = "admin.localhost:3000";
  private String secret;

  /** Signs in as the bootstrap admin, enrolling MFA on first use. */
  private Browser admin() {
    var b = browser(HOST);
    var step = b.post("/api/v1/platform/auth/login", Map.of("email", "ops@companybrain.test", "password", "a long platform password"));
    assertThat(step.status()).isEqualTo(200);
    if ("enrol".equals(step.text("next"))) {
      // Until enrolled, nothing else is reachable.
      assertThat(b.get("/api/v1/platform/tenants").status()).isIn(401, 403);
      secret = b.post("/api/v1/platform/auth/mfa/setup", Map.of()).text("secret");
      assertThat(b.post("/api/v1/platform/auth/mfa/enable", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    } else {
      assertThat(step.text("next")).isEqualTo("mfa");
      assertThat(b.get("/api/v1/platform/tenants").status()).isIn(401, 403);
      assertThat(b.post("/api/v1/platform/auth/mfa/verify", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    }
    assertThat(b.get("/api/v1/platform/auth/me").status()).isEqualTo(200);
    return b;
  }

  @Test
  void adminCreatesATenantAndItsOwnerAcceptsTheInvitation() {
    var b = admin();
    String slug = unique("ops");
    var created = b.post("/api/v1/platform/tenants",
        Map.of("name", "Ops Created", "subdomain", slug, "ownerEmail", "founder@" + slug + ".example.com"));
    assertThat(created.status()).isEqualTo(201);
    String token = created.text("ownerInviteLink").replaceAll(".*/invite/", "");
    var owner = browser(slug + ".localhost:3000");
    assertThat(owner.post("/api/v1/invitations/" + token + "/accept",
        Map.of("name", "Zainab Yusuf", "password", "a very long password")).status()).isEqualTo(200);
    assertThat(owner.get("/api/v1/auth/me").body().path("roles").toString()).contains("owner");
    assertThat(b.get("/api/v1/platform/tenants").body().toString()).contains(slug);
  }

  @Test
  void suspendingATenantLocksEveryoneOutUntilReactivated() {
    var ws = signUp("suspend");
    var b = admin();
    String id = ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString();
    assertThat(b.post("/api/v1/platform/tenants/" + id + "/suspend", Map.of()).text("code")).isEqualTo("reason_required");
    assertThat(b.post("/api/v1/platform/tenants/" + id + "/suspend", Map.of("reason", "Unpaid since May")).text("status")).isEqualTo("suspended");
    var blocked = ws.owner().get("/api/v1/auth/me");
    assertThat(blocked.status()).isEqualTo(403);
    assertThat(blocked.text("code")).isEqualTo("tenant_suspended");
    assertThat(b.post("/api/v1/platform/tenants/" + id + "/reactivate", Map.of("reason", "Paid up")).text("status")).isEqualTo("active");
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
  }

  @Test
  void platformSessionsOnlyWorkOnThePlatformHost() {
    var b = admin();
    var ws = signUp("noadmin");
    b.on(ws.host());
    // On the shared address a staff session is nobody: the company answers as one that doesn't exist (ADR 0052).
    assertThat(b.get("/api/v1/auth/me").status()).isEqualTo(404);
    assertThat(b.get("/api/v1/members").status()).isEqualTo(404);
    b.on("localhost");
    assertThat(b.get("/api/v1/platform/tenants").status()).isIn(401, 403);
  }

  @Test
  void platformAdminsCantReadTenantContent() {
    var b = admin();
    assertThat(b.get("/api/v1/departments").status()).isIn(401, 403, 404);
    assertThat(b.get("/api/v1/audit").status()).isIn(401, 403, 404);
  }
}
