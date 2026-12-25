package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** Platform operations: plan and seats, feature switches, usage and health (ADR 0033). Deletion is in {@link PlatformSafetyIT}. */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=ops-two@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false"})
class PlatformOpsIT extends IntegrationTest {
  private Browser platform() {
    var b = browser("admin.localhost:3000");
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", "ops-two@companybrain.test", "password", "a long platform password")).text("next")).isEqualTo("done");
    return b;
  }

  private static String idOf(Browser platform, String slug) {
    for (var t : platform.get("/api/v1/platform/operations").body()) if (slug.equals(t.path("slug").asString())) return t.path("id").asString();
    throw new IllegalStateException("no such workspace " + slug);
  }

  @Test
  void seatLimitsAndFeatureSwitchesApplyToTheWorkspaceAndOnlyPlatformAdminsSetThem() {
    var ws = signUp("pl-ops");
    var p = platform();
    String id = idOf(p, ws.slug());
    assertThat(ws.owner().get("/api/v1/platform/operations").status()).isIn(401, 403, 404);
    assertThat(ws.owner().put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", "enterprise", "seatLimit", 2)).status()).isIn(401, 403, 404);

    var row = p.get("/api/v1/platform/operations").body();
    assertThat(row.toString()).contains(ws.slug());
    assertThat(p.get("/api/v1/platform/health").body().path("schemaVersion").asString()).isNotEqualTo("0");
    assertThat(p.get("/api/v1/platform/features").body().toString()).contains("studio");

    // seats: the owner takes one, one more member fits, the next is refused; guests don't count
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", "enterprise", "seatLimit", 2, "reason", "Agreed with the customer")).status()).isEqualTo(204);
    assertThat(ws.owner().post("/api/v1/invitations", Map.of("email", "kofi@" + ws.slug() + ".example.com", "kind", "member")).status()).isEqualTo(201);
    invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    var refused = ws.owner().post("/api/v1/invitations", Map.of("email", "third@" + ws.slug() + ".example.com", "kind", "member"));
    assertThat(refused.status()).isEqualTo(409);
    assertThat(refused.body().path("code").asString()).isEqualTo("seat_limit");
    assertThat(ws.owner().post("/api/v1/invitations", Map.of("email", "guest@" + ws.slug() + ".example.com", "kind", "guest")).status()).isEqualTo(201);
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", "BAD PLAN", "reason", "Agreed with the customer")).status()).isEqualTo(400);

    // a feature switched off for this workspace is refused, and its change is audited inside it (stage 3: an override)
    var off = p.post("/api/v1/platform/workspaces/" + id + "/overrides/feature", Map.of("feature", "studio", "enabled", false, "reason", "Agreed with the customer"));
    assertThat(off.status()).isEqualTo(201);
    var refusedStudio = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "hello"));
    assertThat(refusedStudio.status()).isEqualTo(409);
    assertThat(refusedStudio.body().path("code").asString()).isEqualTo("feature_off");
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/overrides/feature", Map.of("feature", "nonsense", "enabled", false, "reason", "Agreed with the customer")).status()).isEqualTo(400);
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/overrides/feature/" + off.text("id") + "/end", Map.of("reason", "Agreed with the customer")).status()).isEqualTo(204);
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "hello")).body().path("code").asString()).isNotEqualTo("feature_off");
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("platform.plan_changed").contains("platform.override_added");
  }
}
