package com.companybrain.insights;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Reports are counts for managers, per workspace, and never carry titles or messages (ADR 0025). */
class InsightsIT extends IntegrationTest {
  private static long figure(tools.jackson.databind.JsonNode overview, String key) {
    for (var s : overview.path("sections")) for (var f : s.path("figures")) if (f.path("key").asString().equals(key)) return f.path("value").asLong();
    throw new AssertionError("no figure " + key);
  }

  @Test
  void managersSeeCountsAcrossTheWorkspaceAndOthersDoNot() {
    var ws = signUp("ins");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "INS", "name", "Secret launch plan")).text("id");
    String a = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Hidden task title", "dueDate", "2020-01-01")).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Another"));
    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("status", "done"));
    String ch = ws.owner().post("/api/v1/chat/channels", Map.of("name", "ops")).text("id");
    ws.owner().post("/api/v1/chat/channels/" + ch + "/messages", Map.of("body", "private words about layoffs"));

    var overview = ws.owner().get("/api/v1/insights/overview");
    assertThat(overview.status()).isEqualTo(200);
    assertThat(figure(overview.body(), "open")).isEqualTo(1);
    assertThat(figure(overview.body(), "done30")).isEqualTo(1);
    assertThat(figure(overview.body(), "messages7")).isEqualTo(1);
    assertThat(figure(overview.body(), "members")).isEqualTo(2);
    assertThat(overview.body().path("series")).hasSize(3);
    assertThat(overview.body().path("series").get(0).path("days")).hasSize(14);
    // counts only: no titles, no messages
    assertThat(overview.body().toString()).doesNotContain("Hidden task title").doesNotContain("Secret launch").doesNotContain("layoffs");

    assertThat(kofi.get("/api/v1/insights/overview").status()).isEqualTo(403);
    // another workspace sees only its own numbers
    var other = signUp("ins2");
    assertThat(figure(other.owner().get("/api/v1/insights/overview").body(), "open")).isZero();
  }

  private void sql(String statement, Object... args) {
    try (var c = ownerConnection(); var st = c.prepareStatement(statement)) {
      for (int i = 0; i < args.length; i++) st.setObject(i + 1, args[i]);
      st.executeUpdate();
    } catch (java.sql.SQLException e) {
      throw new IllegalStateException(e);
    }
  }

  @Test
  void aSprintBurndownIsRebuiltFromWhenTasksJoinedAndFinished() {
    var ws = signUp("bdn");
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "BDN", "name", "Burn")).text("id");
    var backlog = ws.owner().post("/api/v1/work/projects/" + p + "/sprints", Map.of("name", "Sprint 1", "startsOn", today.minusDays(4).toString(), "endsOn", today.plusDays(3).toString()));
    String sprint = backlog.body().path("sprints").get(0).path("id").asString();
    String a = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "A")).text("id");
    String b = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "B")).text("id");
    String c = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "C")).text("id");
    String d = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "D")).text("id");
    for (String t : List.of(a, b, c, d)) assertThat(ws.owner().put("/api/v1/work/tasks/" + t + "/sprint", Map.of("id", sprint)).status()).isEqualTo(200);
    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("status", "done"));
    // A, B and C were planned before the sprint began; D was added two days ago; A was finished on day two
    for (String t : List.of(a, b, c)) sql("update sprint_changes set created_at = now() - interval '5 days' where task_id = ?::uuid", t);
    sql("update sprint_changes set created_at = now() - interval '2 days' where task_id = ?::uuid", d);
    sql("update tasks set completed_at = now() - interval '3 days', estimate_minutes = 120 where id = ?::uuid", a);
    sql("update tasks set estimate_minutes = 90 where id = ?::uuid", b);

    var res = ws.owner().get("/api/v1/insights/sprints/" + sprint + "/burndown");
    assertThat(res.status()).isEqualTo(200);
    var days = res.body().path("days");
    assertThat(days).hasSize(8);
    assertThat(days.get(0).path("scope").asInt()).isEqualTo(3);
    assertThat(days.get(0).path("remaining").asInt()).isEqualTo(3);
    assertThat(days.get(0).path("ideal").asDouble()).isEqualTo(3.0);
    assertThat(days.get(1).path("remaining").asInt()).isEqualTo(2);
    assertThat(days.get(2).path("added").asInt()).isEqualTo(1);
    assertThat(days.get(2).path("scope").asInt()).isEqualTo(4);
    assertThat(days.get(4).path("remaining").asInt()).isEqualTo(3);
    assertThat(days.get(4).path("remainingHours").asDouble()).isEqualTo(1.5);
    assertThat(days.get(5).path("remaining").isNull()).isTrue();
    assertThat(days.get(7).path("ideal").asDouble()).isZero();
    assertThat(res.body().path("hasEstimates").asBoolean()).isTrue();
    assertThat(res.body().toString()).doesNotContain("\"title\"");

    // velocity counts what was in the sprint when it began, and what got completed
    ws.owner().patch("/api/v1/work/sprints/" + sprint, Map.of("status", "active"));
    var work = ws.owner().get("/api/v1/insights/work?projectId=" + p);
    assertThat(work.status()).isEqualTo(200);
    var v = work.body().path("velocity").get(0);
    assertThat(v.path("committed").asInt()).isEqualTo(3);
    assertThat(v.path("completed").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/insights/sprints?projectId=" + p).body().get(0).path("status").asString()).isEqualTo("active");
  }

  @Test
  void dashboardsAreScopedToWhatTheViewerCanSee() {
    var ws = signUp("dsc");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String open = ws.owner().post("/api/v1/work/projects", Map.of("key", "OPN", "name", "Open")).text("id");
    ws.owner().post("/api/v1/work/projects/" + open + "/tasks", Map.of("title", "Visible"));
    ws.owner().post("/api/v1/work/projects/" + open + "/tasks", Map.of("title", "A bug", "kind", "bug"));
    String secret = ws.owner().post("/api/v1/work/projects", Map.of("key", "SEC", "name", "Hidden plan")).text("id");
    assertThat(ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString(), "relation", "owner")))).status()).isEqualTo(200);
    ws.owner().post("/api/v1/work/projects/" + secret + "/tasks", Map.of("title", "Secret", "dueDate", "2020-01-01"));

    var mine = ws.owner().get("/api/v1/insights/work");
    assertThat(mine.body().path("headline").path("open").asInt()).isEqualTo(3);
    assertThat(mine.body().path("headline").path("created").asInt()).isEqualTo(3);
    assertThat(mine.body().path("createdResolved")).hasSize(30);
    var theirs = kofi.get("/api/v1/insights/work");
    assertThat(theirs.status()).isEqualTo(200);
    assertThat(theirs.body().path("headline").path("open").asInt()).isEqualTo(2);
    assertThat(theirs.body().path("overdueByProject")).isEmpty();
    assertThat(theirs.body().toString()).doesNotContain("Hidden plan");
    assertThat(kofi.get("/api/v1/insights/work?projectId=" + secret).body().path("headline").path("open").asInt()).isZero();
    // filters narrow every number
    assertThat(ws.owner().get("/api/v1/insights/work?projectId=" + open).body().path("headline").path("open").asInt()).isEqualTo(2);
    assertThat(ws.owner().get("/api/v1/insights/work?type=bug").body().path("headline").path("open").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/insights/work?from=2026-01-01&to=2025-01-01").status()).isEqualTo(400);
    assertThat(ws.owner().get("/api/v1/insights/work?from=2020-01-01&to=2025-01-01").status()).isEqualTo(400);

    // people and money are for the people who manage them
    var access = kofi.get("/api/v1/insights/access").body();
    assertThat(access.path("people").asBoolean()).isFalse();
    assertThat(access.path("money").asBoolean()).isFalse();
    assertThat(kofi.get("/api/v1/insights/people").status()).isEqualTo(403);
    assertThat(kofi.get("/api/v1/insights/money").status()).isEqualTo(403);
    assertThat(ws.owner().get("/api/v1/insights/people").body().path("headline").path("members").asInt()).isEqualTo(2);
    assertThat(ws.owner().get("/api/v1/insights/money").status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/insights/requests").status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/insights/goals").status()).isEqualTo(200);

    // another workspace counts only its own work
    var other = signUp("dsc2");
    assertThat(other.owner().get("/api/v1/insights/work").body().path("headline").path("open").asInt()).isZero();
  }
}
