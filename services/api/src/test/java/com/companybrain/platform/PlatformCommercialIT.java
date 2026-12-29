package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.AccessStates;
import com.companybrain.tenancy.Entitlements;
import com.companybrain.tenancy.ReadOnlyMode;
import com.companybrain.tenancy.TenantDirectory;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * Stage 3 of the platform console (ADR 0041): one answer to "can this workspace do this?", overrides that end by themselves,
 * flags, kill switches, the plan catalogue, credits, AI cost, read-only mode and the late-payment steps against signed events
 * from a stand-in provider. Not run against a real payment provider.
 */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=commercial-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false",
    "cb.platform.limit-warnings=false",
    "cb.billing.payment-steps=false",
    "cb.billing.webhook-secret=" + PlatformCommercialIT.SECRET})
class PlatformCommercialIT extends IntegrationTest {
  static final String SECRET = "whsec_commercial_test_only";
  private static final String WHY = "Agreed with the customer";

  @MockitoBean Mailer mailer;
  @Autowired AccessStates access;
  @Autowired Entitlements entitlements;
  @Autowired TenantDirectory directory;
  @Autowired LimitWarnings warnings;
  @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

  private Browser platform() {
    var b = browser("admin.localhost:3000");
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", "commercial-owner@companybrain.test", "password", "a long platform password")).text("next"))
        .isEqualTo("done");
    return b;
  }

  private String idOf(Workspace ws) {
    return ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString();
  }

  private void sql(String statement, Object... params) throws SQLException {
    try (var c = ownerConnection(); var st = c.prepareStatement(statement)) {
      for (int i = 0; i < params.length; i++) st.setObject(i + 1, params[i]);
      st.executeUpdate();
    }
  }

  private static String sign(String body) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
  }

  private int event(Workspace ws, String type, String status) throws Exception {
    String body = "{\"id\":\"evt_" + UUID.randomUUID() + "\",\"type\":\"" + type + "\",\"data\":{\"status\":\"" + status + "\"}}";
    return ws.owner().postWithHeader("/api/v1/webhooks/billing", body.getBytes(StandardCharsets.UTF_8), "X-Billing-Signature", sign(body)).status();
  }

  private static String studio(Workspace ws) {
    return ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "hello")).body().path("code").asString();
  }

  private static String source(Browser p, String id, String feature) {
    for (var f : p.get("/api/v1/platform/workspaces/" + id + "/entitlements").body().path("features")) {
      if (feature.equals(f.path("key").asString())) return f.path("enabled").asBoolean() + " " + f.path("source").asString();
    }
    throw new IllegalStateException("no feature " + feature);
  }

  // ---- Can this workspace do this? -----------------------------------------------------------------

  @Test
  void aFeatureIsDecidedByKillSwitchThenOverrideThenFlagThenPlan() throws SQLException {
    var ws = signUp("cm-order");
    var p = platform();
    String id = idOf(ws);
    assertThat(source(p, id, "studio")).isEqualTo("true default");

    // the plan switches it off
    var trial = p.get("/api/v1/platform/plans").body();
    assertThat(trial.toString()).contains("\"key\":\"trial\"");
    var plan = Map.<String, Object>of("name", "Trial", "seatPriceCents", 0, "aiAllowanceMicros", 5_000_000, "features", Map.of("studio", false), "reason", WHY);
    assertThat(p.put("/api/v1/platform/plans/trial", plan).status()).isEqualTo(200);
    assertThat(source(p, id, "studio")).isEqualTo("false plan");
    assertThat(studio(ws)).isEqualTo("feature_off");
    try {
      // a flag for chosen workspaces beats the plan
      assertThat(p.put("/api/v1/platform/flags/studio", Map.of("workspaces", java.util.List.of(id), "reason", WHY)).status()).isEqualTo(200);
      assertThat(source(p, id, "studio")).isEqualTo("true flag");
      // an override beats the flag
      var o = p.post("/api/v1/platform/workspaces/" + id + "/overrides/feature", Map.of("feature", "studio", "enabled", false, "reason", WHY));
      assertThat(o.status()).isEqualTo(201);
      assertThat(source(p, id, "studio")).isEqualTo("false override");
      assertThat(p.post("/api/v1/platform/workspaces/" + id + "/overrides/feature/" + o.text("id") + "/end", Map.of("reason", WHY)).status()).isEqualTo(204);
      assertThat(source(p, id, "studio")).isEqualTo("true flag");
      // a kill switch beats everything, and needs a reason
      assertThat(p.post("/api/v1/platform/kill-switches", Map.of("target", "feature:studio")).status()).isEqualTo(400);
      assertThat(p.post("/api/v1/platform/kill-switches", Map.of("target", "feature:nonsense", "reason", WHY)).status()).isEqualTo(400);
      assertThat(p.post("/api/v1/platform/kill-switches", Map.of("target", "feature:studio", "reason", WHY)).status()).isEqualTo(201);
      assertThat(source(p, id, "studio")).isEqualTo("false kill");
      assertThat(p.post("/api/v1/platform/kill-switches/remove", Map.of("target", "feature:studio", "reason", WHY)).status()).isEqualTo(204);
      assertThat(p.post("/api/v1/platform/flags/studio/remove", Map.of("reason", WHY)).status()).isEqualTo(204);
      assertThat(source(p, id, "studio")).isEqualTo("false plan");
    } finally {
      sql("delete from platform.kill_switches where target = 'feature:studio'");
      sql("delete from platform.flags where key = 'studio'");
      sql("update platform.plans set features = '{}' where key = 'trial'");
      entitlements.forget();
    }
    assertThat(p.get("/api/v1/platform/audit?q=kill_switch").body().toString()).contains("kill_switch.on").contains("kill_switch.off");
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("platform.override_added").contains("platform.override_ended");
  }

  @Test
  void aSwitchChangedAnywhereReachesTheWorkspaceWithinTenSeconds() throws Exception {
    var ws = signUp("cm-fast");
    assertThat(studio(ws)).isNotEqualTo("feature_off");
    try {
      // written straight to the database, as another instance would: this instance only learns of it from its cache expiring
      sql("insert into platform.kill_switches (target, reason, created_by) values ('feature:studio', 'Test', 'Test')");
      long start = System.nanoTime();
      while (!"feature_off".equals(studio(ws))) {
        assertThat((System.nanoTime() - start) / 1_000_000_000).isLessThan(10);
        Thread.sleep(250);
      }
    } finally {
      sql("delete from platform.kill_switches where target = 'feature:studio'");
      entitlements.forget();
    }
  }

  @Test
  void anOverrideEndsByItselfAndLimitsComeFromOverrideThenWhatWasBoughtThenThePlan() throws SQLException {
    var ws = signUp("cm-limit");
    var p = platform();
    String id = idOf(ws);
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/overrides/limit", Map.of("kind", "seats", "amount", 5)).status()).isEqualTo(400); // no reason
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/overrides/limit",
        Map.of("kind", "seats", "amount", 1, "endsAt", OffsetDateTime.now().minusDays(1).toString(), "reason", WHY)).status()).isEqualTo(400);
    var o = p.post("/api/v1/platform/workspaces/" + id + "/overrides/limit",
        Map.of("kind", "seats", "amount", 1, "endsAt", OffsetDateTime.now().plusDays(7).toString(), "reason", WHY));
    assertThat(o.status()).isEqualTo(201);
    var seats = p.get("/api/v1/platform/workspaces/" + id + "/entitlements").body().path("limits").get(0);
    assertThat(seats.path("limit").asLong()).isEqualTo(1);
    assertThat(seats.path("source").asString()).isEqualTo("override");
    assertThat(seats.path("used").asLong()).isEqualTo(1);
    var refused = ws.owner().post("/api/v1/invitations", Map.of("email", "kofi@" + ws.slug() + ".example.com", "kind", "member"));
    assertThat(refused.body().path("code").asString()).isEqualTo("seat_limit");

    // the end date passes: the override stops counting without anyone touching it
    sql("update platform.overrides set ends_at = now() - interval '1 second' where id = ?", UUID.fromString(o.text("id")));
    entitlements.forget();
    var after = p.get("/api/v1/platform/workspaces/" + id + "/entitlements").body();
    assertThat(after.path("limits").get(0).path("source").asString()).isIn("plan", "none", "bought");
    assertThat(after.path("overrides").get(0).path("active").asBoolean()).isFalse();
    assertThat(ws.owner().post("/api/v1/invitations", Map.of("email", "kofi@" + ws.slug() + ".example.com", "kind", "member")).status()).isEqualTo(201);

    // at 80% and 100% the owners hear once a month
    sql("insert into platform.overrides (id, workspace_id, kind, amount, reason, created_by) values (gen_random_uuid(), ?, 'seats', 2, 'Test', 'Test')",
        UUID.fromString(id));
    entitlements.forget();
    invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    assertThat(warnings.check(UUID.fromString(id))).isEqualTo(1);
    assertThat(warnings.check(UUID.fromString(id))).isZero();
    verify(mailer, atLeastOnce()).send(anyString(), contains("has used all its seats"), anyString());
  }

  @Test
  void aPriceChangeReachesAWorkspaceOnlyWhenItIsPutOnThePlanAgain() {
    var ws = signUp("cm-price");
    var p = platform();
    String id = idOf(ws);
    String key = "growth-x";
    assertThat(p.post("/api/v1/platform/plans", Map.of("key", key, "name", "Growth", "seatPriceCents", 1000)).status()).isEqualTo(400); // no reason
    assertThat(p.post("/api/v1/platform/plans", Map.of("key", key, "name", "Growth", "seatPriceCents", 1000, "reason", WHY)).status()).isEqualTo(201);
    assertThat(p.post("/api/v1/platform/plans", Map.of("key", key, "name", "Growth", "reason", WHY)).status()).isEqualTo(409);
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", "not-in-catalogue", "reason", WHY)).status()).isEqualTo(400);
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", key, "reason", WHY)).status()).isEqualTo(204);
    assertThat(p.get("/api/v1/platform/workspaces/" + id + "/billing").body().path("seatPriceCents").asLong()).isEqualTo(1000);
    var raise = Map.<String, Object>of("name", "Growth", "seatPriceCents", 1500, "reason", WHY);
    assertThat(p.put("/api/v1/platform/plans/" + key, raise).status()).isEqualTo(200);
    assertThat(p.get("/api/v1/platform/workspaces/" + id + "/billing").body().path("seatPriceCents").asLong()).isEqualTo(1000);
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", "trial", "reason", WHY)).status()).isEqualTo(204);
    assertThat(p.put("/api/v1/platform/tenants/" + id + "/plan", Map.of("plan", key, "reason", WHY)).status()).isEqualTo(204);
    assertThat(p.get("/api/v1/platform/workspaces/" + id + "/billing").body().path("seatPriceCents").asLong()).isEqualTo(1500);
    var lower = Map.<String, Object>of("name", "Growth", "seatPriceCents", 1000, "reason", WHY);
    assertThat(p.put("/api/v1/platform/plans/" + key, lower).status()).isEqualTo(200);
  }

  @Test
  void creditsNeedAReasonAndAiCostDownloadsAsCsv() {
    var ws = signUp("cm-credit");
    var p = platform();
    String id = idOf(ws);
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/credits", Map.of("amountCents", 500)).status()).isEqualTo(400);
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/credits", Map.of("amountCents", 0, "reason", WHY)).status()).isEqualTo(400);
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/credits", Map.of("amountCents", 500, "reason", "Outage on 3 May")).status()).isEqualTo(201);
    var billing = p.get("/api/v1/platform/workspaces/" + id + "/billing").body();
    assertThat(billing.path("creditCents").asLong()).isEqualTo(500);
    assertThat(p.get("/api/v1/platform/billing").body().path("credits").toString()).contains("Outage on 3 May");
    assertThat(p.get("/api/v1/platform/ai-cost?from=2026-01-01&to=2026-01-31").status()).isEqualTo(200);
    assertThat(p.get("/api/v1/platform/ai-cost?from=2026-02-01&to=2026-01-31").status()).isEqualTo(400);
    var csv = p.getForText("/api/v1/platform/ai-cost.csv");
    assertThat(csv.status()).isEqualTo(200);
    assertThat(csv.text()).startsWith("Workspace,Month,Model,Feature,Agent,Calls,Cost");
  }

  // ---- Read-only and late payment ------------------------------------------------------------------

  @Test
  void inReadOnlyModeEveryChangeIsRefusedApartFromTheShortList() throws SQLException {
    var ws = signUp("cm-ro");
    sql("update tenants set access_mode = 'read_only' where slug = ?", ws.slug());
    directory.evict(ws.slug());
    try {
      // reading still works (the sweep below signs the owner out, so first)
      assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
      assertThat(ws.owner().get("/api/v1/billing").status()).isEqualTo(200);
      var wrong = new ArrayList<String>();
      int refused = 0;
      int allowed = 0;
      for (var e : mappings.getHandlerMethods().entrySet()) {
        for (String path : e.getKey().getPatternValues()) {
          if (!path.startsWith("/api/") || path.startsWith("/api/v1/platform/")) continue;
          for (var m : e.getKey().getMethodsCondition().getMethods()) {
            String method = m.name();
            if (method.equals("GET") || method.equals("HEAD") || method.equals("OPTIONS")) continue;
            String concrete = path.replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
            // Read-only mode is a company's: calls outside any company (signing in and out, public forms) aren't its to refuse,
            // and signing out would close the company for the rest of the sweep (ADR 0052).
            if (com.companybrain.support.Browser.pathFor("x", concrete, false).equals(concrete)) continue;
            var res = ws.owner().raw(method, concrete, method.equals("DELETE") ? null : Map.of());
            boolean readOnly = res.status() == 403 && res.text().contains("workspace_read_only");
            boolean shouldPass = !ReadOnlyMode.refuses(method, concrete);
            if (readOnly == shouldPass) wrong.add(method + " " + path + " -> " + res.status());
            if (readOnly) refused++;
            else allowed++;
          }
        }
      }
      assertThat(wrong).isEmpty();
      assertThat(refused).isGreaterThan(200);
      // The short list: sign-in (including SAML), billing so a late payer can pay, and the providers' webhooks.
      assertThat(allowed).isLessThan(40);
    } finally {
      sql("update tenants set access_mode = 'full' where slug = ?", ws.slug());
      directory.evict(ws.slug());
    }
  }

  @Test
  void aFailedPaymentWarnsThenGoesReadOnlyThenSuspendsAndPayingRestoresItAtOnce() throws Exception {
    var ws = signUp("cm-late");
    var p = platform();
    UUID id = UUID.fromString(idOf(ws));
    var change = Map.of("name", "Still allowed");

    // day 0: reminders only, nothing is blocked
    assertThat(event(ws, "invoice.payment_failed", "")).isEqualTo(204);
    assertThat(access.state(id).stage()).isEqualTo("reminders");
    verify(mailer, atLeastOnce()).send(anyString(), contains("didn't go through"), anyString());
    assertThat(ws.owner().get("/api/v1/billing").body().path("paymentStage").asString()).isEqualTo("reminders");
    assertThat(ws.owner().post("/api/v1/work/projects", change).body().path("code").asString()).isNotEqualTo("workspace_read_only");

    // day 8: read-only, but people can sign in, read and pay
    sql("update tenants set payment_failed_at = now() - interval '8 days 1 hour' where id = ?", id);
    access.applyAll();
    assertThat(access.state(id).stage()).isEqualTo("read_only");
    assertThat(ws.owner().post("/api/v1/work/projects", change).body().path("code").asString()).isEqualTo("workspace_read_only");
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);

    // day 22: suspended
    sql("update tenants set payment_failed_at = now() - interval '22 days 1 hour' where id = ?", id);
    access.applyAll();
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("code").asString()).isEqualTo("tenant_suspended");

    // staff push every step back five days: day 17, so read-only again rather than suspended
    assertThat(p.post("/api/v1/platform/workspaces/" + id + "/payment/extend", Map.of("days", 5)).status()).isEqualTo(400);
    var extended = p.post("/api/v1/platform/workspaces/" + id + "/payment/extend", Map.of("days", 5, "reason", WHY));
    assertThat(extended.status()).isEqualTo(200);
    assertThat(extended.text("stage")).isEqualTo("read_only");
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(p.get("/api/v1/platform/billing").body().path("late").toString()).contains(ws.slug());

    // suspended again, then paid: full access at once, even from suspended
    sql("update tenants set payment_failed_at = now() - interval '40 days' where id = ?", id);
    access.applyAll();
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("code").asString()).isEqualTo("tenant_suspended");
    assertThat(event(ws, "subscription.updated", "active")).isEqualTo(204);
    assertThat(access.state(id).stage()).isEqualTo("none");
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(ws.owner().post("/api/v1/work/projects", change).body().path("code").asString()).isNotEqualTo("workspace_read_only");
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("billing.payment_failed").contains("billing.read_only")
        .contains("billing.payment_recovered");
  }
}
