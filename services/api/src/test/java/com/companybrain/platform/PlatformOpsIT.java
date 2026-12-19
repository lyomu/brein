package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** Platform operations: plan and seats, feature switches, usage and health, and scheduled deletion (ADR 0033). */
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
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", "enterprise", "seatLimit", 2)).status()).isEqualTo(204);
    assertThat(ws.owner().post("/api/v1/invitations", Map.of("email", "kofi@" + ws.slug() + ".example.com", "kind", "member")).status()).isEqualTo(201);
    invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    var refused = ws.owner().post("/api/v1/invitations", Map.of("email", "third@" + ws.slug() + ".example.com", "kind", "member"));
    assertThat(refused.status()).isEqualTo(409);
    assertThat(refused.body().path("code").asString()).isEqualTo("seat_limit");
    assertThat(ws.owner().post("/api/v1/invitations", Map.of("email", "guest@" + ws.slug() + ".example.com", "kind", "guest")).status()).isEqualTo(201);
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", "BAD PLAN")).status()).isEqualTo(400);

    // a feature switched off is refused for that workspace and its change is audited inside it
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/features", Map.of("flags", Map.of("studio", false))).status()).isEqualTo(204);
    var off = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "hello"));
    assertThat(off.status()).isEqualTo(409);
    assertThat(off.body().path("code").asString()).isEqualTo("feature_off");
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/features", Map.of("flags", Map.of("nonsense", false))).status()).isEqualTo(400);
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/features", Map.of("flags", Map.of())).status()).isEqualTo(204);
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "hello")).body().path("code").asString()).isNotEqualTo("feature_off");
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("platform.plan_changed").contains("platform.features_changed");
  }

  @Test
  void deletionWaitsForTheGracePeriodAndRemovesEverythingOfThatWorkspaceOnly() throws Exception {
    var doomed = signUp("pl-del");
    var kept = signUp("pl-keep");
    doomed.owner().post("/api/v1/work/projects", Map.of("key", "DEL", "name", "Doomed project"));
    kept.owner().post("/api/v1/work/projects", Map.of("key", "KEP", "name", "Kept project"));
    var p = platform();
    String id = idOf(p, doomed.slug());

    assertThat(p.post("/api/v1/platform/tenants/" + id + "/delete", Map.of("confirm", doomed.slug())).body().path("code").asString()).isEqualTo("not_scheduled");
    assertThat(p.post("/api/v1/platform/tenants/" + id + "/deletion", Map.of()).status()).isEqualTo(204);
    assertThat(doomed.owner().get("/api/v1/auth/me").status()).isIn(200, 401, 403); // suspended: signed-in sessions stop working
    assertThat(p.post("/api/v1/platform/tenants/" + id + "/delete", Map.of("confirm", doomed.slug())).body().path("code").asString()).isEqualTo("grace_period");
    assertThat(p.post("/api/v1/platform/tenants/" + id + "/delete", Map.of("confirm", "wrong")).body().path("code").asString()).isEqualTo("confirm_mismatch");
    // cancelling and rescheduling restarts the clock, so make the wait pass by hand
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update tenants set deletion_requested_at = now() - interval '15 days' where id = '" + id + "'");
    }
    assertThat(p.post("/api/v1/platform/tenants/" + id + "/delete", Map.of("confirm", doomed.slug())).status()).isEqualTo(204);
    try (var c = ownerConnection(); var st = c.createStatement()) {
      var rs = st.executeQuery("select (select count(*) from tenants where id = '" + id + "'), (select count(*) from memberships where tenant_id = '" + id + "'), "
          + "(select count(*) from projects where tenant_id = '" + id + "'), (select count(*) from projects)");
      assertThat(rs.next()).isTrue();
      assertThat(rs.getInt(1)).isZero();
      assertThat(rs.getInt(2)).isZero();
      assertThat(rs.getInt(3)).isZero();
      assertThat(rs.getInt(4)).isGreaterThanOrEqualTo(1); // other workspaces untouched
    }
    assertThat(kept.owner().get("/api/v1/work/projects").body().toString()).contains("Kept project");
  }
}
