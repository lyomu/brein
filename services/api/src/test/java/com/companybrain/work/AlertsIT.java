package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Proactive alerts: what each rule finds, who may see it, and that it clears and returns (ADR 0031). */
class AlertsIT extends IntegrationTest {
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private void sql(String statement) throws SQLException {
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.executeUpdate(statement);
    }
  }

  private static boolean has(Browser who, String text) {
    return who.get("/api/v1/alerts").body().toString().contains(text);
  }

  @Test
  void aProjectFallingBehindAlertsOnlyPeopleWhoCanOpenItAndClearsWhenFixed() {
    var ws = signUp("al-project");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "ALP", "name", "Late launch")).text("id");
    var ids = new java.util.ArrayList<String>();
    for (int i = 0; i < 4; i++) ids.add(ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Late " + i, "dueDate", "2020-01-0" + (i + 1))).text("id"));
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Fine"));

    assertThat(kofi.post("/api/v1/alerts/scan", Map.of()).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/alerts/scan", Map.of()).body().path("found").asInt()).isEqualTo(1);
    var alert = ws.owner().get("/api/v1/alerts").body().get(0);
    assertThat(alert.path("title").asString()).isEqualTo("Late launch is falling behind");
    assertThat(alert.path("detail").asString()).isEqualTo("4 of its 5 open tasks are overdue.");
    assertThat(alert.path("severity").asString()).isEqualTo("critical");
    assertThat(has(kofi, "Late launch")).isTrue();

    // the owner of the project is told once, however often it is scanned
    ws.owner().post("/api/v1/alerts/scan", Map.of());
    assertThat(ws.owner().get("/api/v1/notifications").body().path("items").toString().split("Late launch is falling behind", -1).length - 1).isEqualTo(1);

    // made private, Kofi no longer sees it
    assertThat(ws.owner().put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner")))).status()).isEqualTo(200);
    assertThat(has(kofi, "Late launch")).isFalse();
    assertThat(has(ws.owner(), "Late launch")).isTrue();

    // fixing the work clears it; falling behind again opens a new one
    for (String id : ids) ws.owner().patch("/api/v1/work/tasks/" + id, Map.of("dueDate", "2099-01-01"));
    ws.owner().post("/api/v1/alerts/scan", Map.of());
    assertThat(has(ws.owner(), "Late launch")).isFalse();
    for (String id : ids) ws.owner().patch("/api/v1/work/tasks/" + id, Map.of("dueDate", "2020-02-01"));
    ws.owner().post("/api/v1/alerts/scan", Map.of());
    assertThat(has(ws.owner(), "Late launch")).isTrue();
  }

  @Test
  void overloadIsShownToThePersonAndManagersOnly() throws SQLException {
    var ws = signUp("al-load");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zainab = invite(ws, "zainab@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "ALL", "name", "Heavy")).text("id");
    String kofiId = membershipOf(kofi);
    for (int i = 0; i < 5; i++) {
      String t = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Big " + i, "assigneeType", "membership", "assigneeId", kofiId)).text("id");
      sql("update tasks set estimate_minutes = 540, due_date = date_trunc('week', current_date)::date + 4 where id = '" + t + "'");
    }
    ws.owner().post("/api/v1/alerts/scan", Map.of());
    assertThat(has(kofi, "has more work than a week allows")).isTrue();
    assertThat(has(ws.owner(), "has more work than a week allows")).isTrue();
    assertThat(has(zainab, "has more work than a week allows")).isFalse();
    assertThat(ws.owner().get("/api/v1/alerts").body().toString()).contains("45 hours of estimated work");
  }

  @Test
  void aLateTaskHoldingUpOthersAndAStalledDecisionAreFound() throws SQLException {
    var ws = signUp("al-block");
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "ALB", "name", "Chain")).text("id");
    String a = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Foundation work")).text("id");
    String b = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Walls")).text("id");
    String c = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Roof")).text("id");
    String me = membershipOf(ws.owner());
    sql("insert into task_dependencies (id, tenant_id, blocker_id, blocked_id, created_by) select gen_random_uuid(), tenant_id, '" + a + "', '" + b + "', '" + me + "' from tasks where id = '" + a + "'");
    sql("insert into task_dependencies (id, tenant_id, blocker_id, blocked_id, created_by) select gen_random_uuid(), tenant_id, '" + a + "', '" + c + "', '" + me + "' from tasks where id = '" + a + "'");
    String decision = ws.owner().post("/api/v1/meetings/decisions", Map.of("title", "Pick the roofing supplier")).text("id");
    sql("update decisions set status = 'proposed', created_at = now() - interval '20 days' where id = '" + decision + "'");

    ws.owner().post("/api/v1/alerts/scan", Map.of());
    var all = ws.owner().get("/api/v1/alerts").body().toString();
    assertThat(all).contains("is holding up 2 tasks").contains("has no owner").contains("A decision has been open for weeks").contains("Pick the roofing supplier");
  }
}
