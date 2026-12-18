package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Dependencies between tasks (across projects) and milestones. */
class WorkPlanIT extends IntegrationTest {
  private static String project(Browser who, String key) {
    return who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
  }

  private static String task(Browser who, String projectId, String title) {
    return who.post("/api/v1/work/projects/" + projectId + "/tasks", Map.of("title", title)).text("id");
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static void setAccess(Browser owner, String projectId, String workspaceAccess) {
    owner.put("/api/v1/work/projects/" + projectId + "/sharing", Map.of("workspaceAccess", workspaceAccess,
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"))));
  }

  private static String deps(String id) {
    return "/api/v1/work/tasks/" + id + "/dependencies";
  }

  @Test
  void aTaskCanWaitOnAnotherAndTheLinkIsListedBothWays() {
    var ws = signUp("plan-link");
    String p = project(ws.owner(), "ENG");
    String a = task(ws.owner(), p, "Build");
    String b = task(ws.owner(), p, "Ship");
    assertThat(ws.owner().post(deps(b), Map.of("blockedByTaskId", a)).status()).isEqualTo(204);
    assertThat(ws.owner().post(deps(b), Map.of("blockedByTaskId", a)).status()).isEqualTo(204); // again: no change

    var onB = ws.owner().get(deps(b)).body();
    assertThat(onB.path("blockedBy")).hasSize(1);
    assertThat(onB.path("blockedBy").get(0).path("key").asString()).isEqualTo("ENG-1");
    assertThat(ws.owner().get(deps(a)).body().path("blocks")).hasSize(1);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + b).body().path("blockedByCount").asInt()).isEqualTo(1);

    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("status", "done"));
    assertThat(ws.owner().get("/api/v1/work/tasks/" + b).body().path("blockedByCount").asInt()).isZero();
    assertThat(ws.owner().delete(deps(b) + "/" + a).status()).isEqualTo(204);
    assertThat(ws.owner().get(deps(b)).body().path("blockedBy")).isEmpty();
  }

  @Test
  void selfLinksAndLoopsAreRefusedEvenAcrossProjects() {
    var ws = signUp("plan-loop");
    String p1 = project(ws.owner(), "AAA");
    String p2 = project(ws.owner(), "BBB");
    String a = task(ws.owner(), p1, "A");
    String b = task(ws.owner(), p2, "B");
    String c = task(ws.owner(), p1, "C");
    assertThat(ws.owner().post(deps(a), Map.of("blockedByTaskId", a)).status()).isEqualTo(400);
    assertThat(ws.owner().post(deps(b), Map.of("blockedByTaskId", a)).status()).isEqualTo(204); // B waits on A
    assertThat(ws.owner().post(deps(c), Map.of("blockedByTaskId", b)).status()).isEqualTo(204); // C waits on B
    var loop = ws.owner().post(deps(a), Map.of("blockedByTaskId", c)); // A waits on C: a circle
    assertThat(loop.status()).isEqualTo(400);
    assertThat(loop.body().path("code").asString()).isEqualTo("dependency_cycle");
  }

  @Test
  void aViewerCannotAddBlockersToTheirReadOnlyProject() {
    var ws = signUp("plan-viewer");
    String p = project(ws.owner(), "VWR");
    String a = task(ws.owner(), p, "A");
    String b = task(ws.owner(), p, "B");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    setAccess(ws.owner(), p, "viewer");
    assertThat(kofi.post(deps(b), Map.of("blockedByTaskId", a)).status()).isEqualTo(403);
  }

  @Test
  void aBlockerInAProjectYouCannotOpenIsShownWithoutItsName() {
    var ws = signUp("plan-hidden");
    String open = project(ws.owner(), "OPN");
    String secret = project(ws.owner(), "SEC");
    String blocked = task(ws.owner(), open, "Public work");
    String blocker = task(ws.owner(), secret, "Layoff plan");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(ws.owner().post(deps(blocked), Map.of("blockedByTaskId", blocker)).status()).isEqualTo(204);
    setAccess(ws.owner(), secret, "none");

    var seen = kofi.get(deps(blocked));
    assertThat(seen.status()).isEqualTo(200);
    var link = seen.body().path("blockedBy").get(0);
    assertThat(link.path("visible").asBoolean()).isFalse();
    assertThat(seen.body().toString()).doesNotContain("Layoff").doesNotContain("SEC-1");
    assertThat(kofi.get("/api/v1/work/tasks/" + blocked).body().path("blockedByCount").asInt()).isEqualTo(1);
    // Nobody can make a link to a task they cannot open.
    String other = task(ws.owner(), open, "Other");
    assertThat(kofi.post(deps(other), Map.of("blockedByTaskId", blocker)).status()).isEqualTo(404);
  }

  @Test
  void deletingATaskRemovesItsLinks() {
    var ws = signUp("plan-delete");
    String p = project(ws.owner(), "DEL");
    String a = task(ws.owner(), p, "A");
    String b = task(ws.owner(), p, "B");
    ws.owner().post(deps(b), Map.of("blockedByTaskId", a));
    assertThat(ws.owner().delete("/api/v1/work/tasks/" + a).status()).isEqualTo(204);
    assertThat(ws.owner().get(deps(b)).body().path("blockedBy")).isEmpty();
    assertThat(ws.owner().get("/api/v1/work/tasks/" + b).body().path("blockedByCount").asInt()).isZero();
  }

  @Test
  void theAssigneeIsToldWhenTheLastBlockerFinishes() {
    var ws = signUp("plan-notify");
    String p = project(ws.owner(), "NTF");
    String a = task(ws.owner(), p, "First");
    String b = task(ws.owner(), p, "Second");
    String c = task(ws.owner(), p, "Third");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    ws.owner().patch("/api/v1/work/tasks/" + c, Map.of("assigneeId", membershipOf(kofi)));
    ws.owner().post(deps(c), Map.of("blockedByTaskId", a));
    ws.owner().post(deps(c), Map.of("blockedByTaskId", b));

    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("status", "done"));
    assertThat(unblocked(kofi)).isZero(); // one blocker still open
    ws.owner().patch("/api/v1/work/tasks/" + b, Map.of("status", "done"));
    assertThat(unblocked(kofi)).isEqualTo(1);
  }

  private static long unblocked(Browser who) {
    return who.get("/api/v1/notifications").body().path("items").findValuesAsString("type").stream()
        .filter(t -> t.equals("task.unblocked") || t.equals("TASK_UNBLOCKED")).count();
  }

  @Test
  void milestonesCountTheirTasksAndLeaveThemWhenDeleted() {
    var ws = signUp("plan-milestone");
    String p = project(ws.owner(), "MIL");
    String other = project(ws.owner(), "OTH");
    String t1 = task(ws.owner(), p, "One");
    String t2 = task(ws.owner(), p, "Two");
    String foreign = task(ws.owner(), other, "Elsewhere");
    var made = ws.owner().post("/api/v1/work/projects/" + p + "/milestones", Map.of("name", "Beta", "dueDate", "2020-01-01"));
    assertThat(made.status()).isEqualTo(201);
    String m = made.text("id");
    assertThat(made.body().path("overdue").asBoolean()).isTrue();

    assertThat(ws.owner().patch("/api/v1/work/tasks/" + t1, Map.of("milestoneId", m)).status()).isEqualTo(200);
    assertThat(ws.owner().patch("/api/v1/work/tasks/" + t2, Map.of("milestoneId", m)).status()).isEqualTo(200);
    assertThat(ws.owner().patch("/api/v1/work/tasks/" + foreign, Map.of("milestoneId", m)).status()).isEqualTo(400);
    ws.owner().patch("/api/v1/work/tasks/" + t1, Map.of("status", "done"));

    var listed = ws.owner().get("/api/v1/work/projects/" + p + "/milestones").body().get(0);
    assertThat(listed.path("taskCount").asInt()).isEqualTo(2);
    assertThat(listed.path("doneCount").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t1).body().path("milestoneName").asString()).isEqualTo("Beta");

    var reached = ws.owner().patch("/api/v1/work/milestones/" + m, Map.of("status", "reached"));
    assertThat(reached.body().path("status").asString()).isEqualTo("reached");
    assertThat(ws.owner().delete("/api/v1/work/milestones/" + m).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t1).body().path("milestoneId").isNull()).isTrue();
  }

  @Test
  void onlyEditorsChangeMilestones() {
    var ws = signUp("plan-ms-access");
    String p = project(ws.owner(), "ACC");
    String m = ws.owner().post("/api/v1/work/projects/" + p + "/milestones", Map.of("name", "Gate")).text("id");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    setAccess(ws.owner(), p, "commenter");
    assertThat(kofi.get("/api/v1/work/projects/" + p + "/milestones").status()).isEqualTo(200);
    assertThat(kofi.post("/api/v1/work/projects/" + p + "/milestones", Map.of("name", "Mine")).status()).isEqualTo(403);
    assertThat(kofi.patch("/api/v1/work/milestones/" + m, Map.of("name", "Renamed")).status()).isEqualTo(403);
    assertThat(kofi.delete("/api/v1/work/milestones/" + m).status()).isEqualTo(403);
  }
}
