package com.companybrain.wiki;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import java.sql.SQLException;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Stale and duplicate detection, review marks and prompts (ADR 0030). */
class WikiMaintenanceIT extends IntegrationTest {
  @Autowired WikiMaintenance maintenance;
  @Autowired TenantDirectory tenants;

  private static final String POLICY = "Every employee must submit expense claims within thirty days of the purchase and attach the original receipt. "
      + "Claims above two hundred dollars need approval from the department head before they are paid by finance.";

  private static String page(Browser who, String title, String text) {
    String id = who.post("/api/v1/wiki/pages", Map.of("title", title)).text("id");
    String base = "/api/v1/wiki/pages/" + id;
    who.post(base + "/updates", Map.of("update", "AQID"));
    who.post(base + "/snapshot", Map.of("state", "AQID", "upToSeq", 1, "content", "{\"type\":\"doc\",\"content\":[]}", "text", text));
    return id;
  }

  private void sql(String statement) throws SQLException {
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.executeUpdate(statement);
    }
  }


  @Test
  void stalePagesAreListedOnlyForPeopleWhoCanOpenThemAndReviewingRestartsTheClock() throws SQLException {
    var ws = signUp("wm-stale");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    String old = page(ws.owner(), "Expense policy", POLICY);
    String fresh = page(ws.owner(), "Travel policy", "Book flights at least two weeks ahead and choose the lowest reasonable fare. Hotels must be booked through the travel desk.");
    String hidden = page(ws.owner(), "Salary bands", "Salary bands for every level are reviewed once a year by the leadership team and the board and are never shared outside it.");
    sql("update wiki_pages set updated_at = now() - interval '400 days' where id in ('" + old + "', '" + hidden + "')");
    sql("update wiki_pages set workspace_access = 'none' where id = '" + hidden + "'");

    var mine = ws.owner().get("/api/v1/wiki/maintenance/stale").body();
    assertThat(mine.toString()).contains(old).contains(hidden).doesNotContain(fresh);
    assertThat(mine.get(0).path("daysSince").asInt()).isGreaterThan(300);
    var kofis = kofi.get("/api/v1/wiki/maintenance/stale").body();
    assertThat(kofis.toString()).contains(old).doesNotContain(hidden);
    assertThat(guest.get("/api/v1/wiki/maintenance/stale").status()).isEqualTo(403);

    // a viewer can see it is stale but cannot mark it reviewed
    sql("update wiki_pages set workspace_access = 'viewer' where id = '" + old + "'");
    assertThat(kofi.get("/api/v1/wiki/maintenance/stale").body().get(0).path("canReview").asBoolean()).isFalse();
    assertThat(kofi.post("/api/v1/wiki/pages/" + old + "/review", Map.of()).status()).isEqualTo(403);

    assertThat(ws.owner().post("/api/v1/wiki/pages/" + old + "/review", Map.of()).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/wiki/maintenance/stale").body().toString()).doesNotContain(old);
    // a shorter review period brings it back once that period has passed
    assertThat(ws.owner().post("/api/v1/wiki/pages/" + old + "/review", Map.of("everyDays", 7)).status()).isEqualTo(204);
    sql("update wiki_reviews set reviewed_at = now() - interval '10 days' where page_id = '" + old + "'");
    var again = ws.owner().get("/api/v1/wiki/maintenance/stale").body();
    assertThat(again.toString()).contains(old);
    assertThat(again.toString()).contains("\"reviewEveryDays\":7");
    assertThat(ws.owner().post("/api/v1/wiki/pages/" + old + "/review", Map.of("everyDays", 3)).status()).isEqualTo(400);
  }

  @Test
  void copiesAreFoundButOnlyAmongPagesThePersonCanOpen() throws SQLException {
    var ws = signUp("wm-dupes");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String a = page(ws.owner(), "Expense policy", POLICY);
    String b = page(ws.owner(), "Expense policy (copy)", POLICY + " Contact finance with questions.");
    String c = page(ws.owner(), "Parking", "Visitor parking is behind the building and is free for the first two hours. Staff parking needs a permit from the front desk.");
    String secret = page(ws.owner(), "Expense policy draft", POLICY);
    sql("update wiki_pages set workspace_access = 'none' where id = '" + secret + "'");

    var mine = ws.owner().get("/api/v1/wiki/maintenance/duplicates").body();
    assertThat(mine.toString()).contains(a).contains(b).contains(secret).doesNotContain(c);
    assertThat(mine.get(0).path("similarity").asDouble()).isGreaterThan(0.6);
    var kofis = kofi.get("/api/v1/wiki/maintenance/duplicates").body();
    assertThat(kofis.toString()).contains(a).contains(b).doesNotContain(secret).doesNotContain(c);
    assertThat(ws.owner().get("/api/v1/wiki/maintenance/duplicates?threshold=1.0").body().toString()).contains(secret);
  }

  @Test
  void creatorsAreNudgedOncePerStaleSpell() throws SQLException {
    var ws = signUp("wm-prompt");
    var tenant = tenants.findBySlug(ws.slug()).orElseThrow().id();
    String old = page(ws.owner(), "Expense policy", POLICY);
    sql("update wiki_pages set updated_at = now() - interval '400 days' where id = '" + old + "'");
    assertThat(TenantContext.callAs(tenant, maintenance::promptStale)).isEqualTo(1);
    assertThat(TenantContext.callAs(tenant, maintenance::promptStale)).isZero();
    assertThat(ws.owner().get("/api/v1/notifications").body().path("items").toString()).contains("Is this page still right? Expense policy");
    // reviewed, then stale again: a fresh nudge
    ws.owner().post("/api/v1/wiki/pages/" + old + "/review", Map.of("everyDays", 7));
    sql("update wiki_reviews set reviewed_at = now() - interval '10 days', prompted_at = now() - interval '20 days' where page_id = '" + old + "'");
    assertThat(TenantContext.callAs(tenant, maintenance::promptStale)).isEqualTo(1);
  }
}
