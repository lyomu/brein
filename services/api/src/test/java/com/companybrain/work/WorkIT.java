package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Projects and tasks: who sees and changes what, numbering, history, assignment and retries. */
class WorkIT extends IntegrationTest {
  private static String project(Browser who, String key) {
    var res = who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key));
    assertThat(res.status()).isEqualTo(201);
    return res.text("id");
  }

  private static String task(Browser who, String projectId, String title) {
    var res = who.post("/api/v1/work/projects/" + projectId + "/tasks", Map.of("title", title));
    assertThat(res.status()).isEqualTo(201);
    return res.text("id");
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static void share(Browser owner, String projectId, String workspaceAccess) {
    String me = membershipOf(owner);
    var res = owner.put("/api/v1/work/projects/" + projectId + "/sharing", Map.of("workspaceAccess", workspaceAccess,
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", me, "relation", "owner"))));
    assertThat(res.status()).isEqualTo(200);
  }

  @Test
  void tasksAreNumberedWithTheProjectKeyAndNeverReused() {
    var ws = signUp("work-number");
    String p = project(ws.owner(), "ENG");
    String a = task(ws.owner(), p, "First");
    String b = task(ws.owner(), p, "Second");
    assertThat(ws.owner().get("/api/v1/work/tasks/" + a).body().path("key").asString()).isEqualTo("ENG-1");
    assertThat(ws.owner().get("/api/v1/work/tasks/" + b).body().path("key").asString()).isEqualTo("ENG-2");
    assertThat(ws.owner().delete("/api/v1/work/tasks/" + b).status()).isEqualTo(204);
    String c = task(ws.owner(), p, "Third");
    assertThat(ws.owner().get("/api/v1/work/tasks/" + c).body().path("key").asString()).isEqualTo("ENG-3");
  }

  @Test
  void projectKeysAreCapitalsAndUniquePerWorkspace() {
    var ws = signUp("work-key");
    project(ws.owner(), "OPS");
    assertThat(ws.owner().post("/api/v1/work/projects", Map.of("key", "OPS", "name", "Again")).status()).isEqualTo(409);
    assertThat(ws.owner().post("/api/v1/work/projects", Map.of("key", "x", "name", "Bad")).status()).isEqualTo(400);
  }

  @Test
  void aProjectKeepsItsDescriptionAndCleanTags() {
    var ws = signUp("work-tags");
    var made = ws.owner().post("/api/v1/work/projects", Map.of("key", "TAG", "name", "Tagged", "description", "What it is for.",
        "labels", List.of("Customer", " Q1 ", "Customer", "")));
    assertThat(made.status()).isEqualTo(201);
    assertThat(made.body().path("description").asString()).isEqualTo("What it is for.");
    assertThat(made.body().path("labels").findValuesAsString("")).isEmpty();
    assertThat(made.body().path("labels")).hasSize(2);
    String id = made.text("id");
    var changed = ws.owner().patch("/api/v1/work/projects/" + id, Map.of("labels", List.of("Launch"), "description", "Updated."));
    assertThat(changed.status()).isEqualTo(200);
    assertThat(changed.body().path("labels").get(0).asString()).isEqualTo("Launch");
    assertThat(changed.body().path("description").asString()).isEqualTo("Updated.");
    assertThat(ws.owner().patch("/api/v1/work/projects/" + id, Map.of("labels", List.of("x".repeat(41)))).status()).isEqualTo(400);
  }

  @Test
  void recentActivityShowsTheLatestChangePerTaskAndNothingPrivate() {
    var ws = signUp("work-activity");
    String open = project(ws.owner(), "OPN");
    String shown = task(ws.owner(), open, "Shown");
    String hidden = ws.owner().post("/api/v1/work/projects", Map.of("key", "HID", "name", "Hidden", "workspaceAccess", "none")).text("id");
    task(ws.owner(), hidden, "Secret");
    assertThat(ws.owner().patch("/api/v1/work/tasks/" + shown, Map.of("priority", 1)).status()).isEqualTo(200);
    var mine = ws.owner().get("/api/v1/work/activity").body();
    assertThat(mine.size()).isEqualTo(2);
    assertThat(mine.path(0).path("taskKey").asString()).isEqualTo("OPN-1");
    assertThat(mine.path(0).path("field").asString()).isEqualTo("priority");
    var member = invite(ws, "watcher@example.com", "member", null);
    assertThat(member.get("/api/v1/work/activity").body().toString()).contains("Shown").doesNotContain("Secret");
  }

  @Test
  void aPrivateProjectIsHiddenFromMembersWithoutAGrant() {
    var ws = signUp("work-private");
    String p = project(ws.owner(), "SEC");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get("/api/v1/work/projects/" + p).status()).isEqualTo(200); // open by default
    share(ws.owner(), p, "none");
    assertThat(kofi.get("/api/v1/work/projects/" + p).status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/work/projects").body()).isEmpty();
  }

  @Test
  void viewerCommenterAndEditorLevelsApplyToTasks() {
    var ws = signUp("work-levels");
    String p = project(ws.owner(), "LVL");
    String t = task(ws.owner(), p, "Do it");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String tasks = "/api/v1/work/projects/" + p + "/tasks";

    share(ws.owner(), p, "viewer");
    assertThat(kofi.get(tasks).status()).isEqualTo(200);
    assertThat(kofi.post(tasks, Map.of("title", "Nope")).status()).isEqualTo(403);
    assertThat(kofi.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "hi")).status()).isEqualTo(403);

    share(ws.owner(), p, "commenter");
    assertThat(kofi.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "hi")).status()).isEqualTo(201);
    assertThat(kofi.patch("/api/v1/work/tasks/" + t, Map.of("status", "done")).status()).isEqualTo(403);

    share(ws.owner(), p, "editor");
    assertThat(kofi.patch("/api/v1/work/tasks/" + t, Map.of("status", "done")).status()).isEqualTo(200);
    assertThat(kofi.put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "none", "grants", List.of())).status())
        .isEqualTo(403);
  }

  @Test
  void anArchivedProjectIsReadOnly() {
    var ws = signUp("work-archive");
    String p = project(ws.owner(), "OLD");
    String t = task(ws.owner(), p, "Done long ago");
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/archive", Map.of()).status()).isEqualTo(204);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Late")).status()).isEqualTo(409);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t).status()).isEqualTo(200);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/restore", Map.of()).status()).isEqualTo(204);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Back")).status()).isEqualTo(201);
  }

  @Test
  void subtasksStopAtThreeLevelsAndStayInTheirProject() {
    var ws = signUp("work-depth");
    String p = project(ws.owner(), "DEP");
    String other = project(ws.owner(), "OTH");
    String l1 = task(ws.owner(), p, "L1");
    String l2 = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "L2", "parentId", l1)).text("id");
    String l3 = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "L3", "parentId", l2)).text("id");
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "L4", "parentId", l3)).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/work/projects/" + other + "/tasks", Map.of("title", "X", "parentId", l1)).status()).isEqualTo(400);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + l1).body().path("subtaskCount").asInt()).isEqualTo(1);
    ws.owner().delete("/api/v1/work/tasks/" + l1);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + l3).status()).isEqualTo(404);
  }

  @Test
  void assigningRecordsHistoryAndShowsInMyTasks() {
    var ws = signUp("work-assign");
    String p = project(ws.owner(), "ASG");
    String t = task(ws.owner(), p, "Write the report");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String kofiId = membershipOf(kofi);

    assertThat(ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("assigneeId", kofiId, "status", "in_progress", "priority", 3)).status()).isEqualTo(200);
    var mine = kofi.get("/api/v1/work/my-tasks").body();
    assertThat(mine).hasSize(1);
    assertThat(mine.get(0).path("key").asString()).isEqualTo("ASG-1");

    var fields = ws.owner().get("/api/v1/work/tasks/" + t + "/events").body();
    assertThat(fields.findValuesAsString("field")).contains("created", "status", "priority", "assignee");

    assertThat(ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("assigneeId", "00000000-0000-0000-0000-000000000001")).status()).isEqualTo(400);
    ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("status", "done"));
    assertThat(kofi.get("/api/v1/work/my-tasks").body()).isEmpty();
    assertThat(kofi.get("/api/v1/work/my-tasks?includeDone=true").body()).hasSize(1);
  }

  @Test
  void myTasksOmitsProjectsThePersonCanNoLongerSee() {
    var ws = signUp("work-mine");
    String p = project(ws.owner(), "HID");
    String t = task(ws.owner(), p, "Quietly assigned");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("assigneeId", membershipOf(kofi)));
    assertThat(kofi.get("/api/v1/work/my-tasks").body()).hasSize(1);
    share(ws.owner(), p, "none");
    assertThat(kofi.get("/api/v1/work/my-tasks").body()).isEmpty();
  }

  @Test
  void movingATaskChangesStatusAndOrder() {
    var ws = signUp("work-move");
    String p = project(ws.owner(), "MOV");
    String a = task(ws.owner(), p, "A");
    String b = task(ws.owner(), p, "B");
    var moved = ws.owner().post("/api/v1/work/tasks/" + b + "/move", Map.of("status", "todo", "position", -1.0));
    assertThat(moved.status()).isEqualTo(200);
    var order = ws.owner().get("/api/v1/work/projects/" + p + "/tasks?status=todo").body();
    assertThat(order.get(0).path("id").asString()).isEqualTo(b);
    assertThat(order.get(1).path("id").asString()).isEqualTo(a);
    assertThat(ws.owner().post("/api/v1/work/tasks/" + b + "/move", Map.of("status", "nonsense", "position", 1.0)).status()).isEqualTo(400);
  }

  @Test
  void aRetriedCreateWithTheSameKeyMakesOneTask() {
    var ws = signUp("work-idem");
    String p = project(ws.owner(), "IDM");
    var first = ws.owner().postWithHeader("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Once"), "Idempotency-Key", "retry-key-0001");
    var again = ws.owner().postWithHeader("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Once"), "Idempotency-Key", "retry-key-0001");
    assertThat(first.status()).isEqualTo(201);
    assertThat(again.text("id")).isEqualTo(first.text("id"));
    assertThat(ws.owner().get("/api/v1/work/projects/" + p + "/tasks").body()).hasSize(1);
    var clash = ws.owner().postWithHeader("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Different"), "Idempotency-Key", "retry-key-0001");
    assertThat(clash.status()).isEqualTo(409);
  }

  @Test
  void projectsAndTasksAreFoundBySearchOnlyByPeopleWhoCanOpenThem() {
    var ws = signUp("work-search");
    String p = project(ws.owner(), "FND");
    task(ws.owner(), p, "Zebracrossing audit");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get("/api/v1/search?q=Zebracrossing").body().toString()).contains("Zebracrossing");
    share(ws.owner(), p, "none");
    assertThat(kofi.get("/api/v1/search?q=Zebracrossing").body().path("results")).isEmpty();
    assertThat(ws.owner().get("/api/v1/search?q=Zebracrossing").body().toString()).contains("Zebracrossing");
  }

  @Test
  void aTaskOpensByItsKeyOnlyForPeopleWhoCanSeeIt() {
    var ws = signUp("work-bykey");
    var other = signUp("work-bykey2");
    String p = project(ws.owner(), "KEY");
    String t = task(ws.owner(), p, "Findable");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(ws.owner().get("/api/v1/work/tasks/by-key/KEY-1").body().path("id").asString()).isEqualTo(t);
    assertThat(kofi.get("/api/v1/work/tasks/by-key/key-1").body().path("id").asString()).isEqualTo(t); // any case
    assertThat(ws.owner().get("/api/v1/work/tasks/by-key/KEY-99").status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/work/tasks/by-key/nonsense").status()).isEqualTo(404);
    assertThat(other.owner().get("/api/v1/work/tasks/by-key/KEY-1").status()).isEqualTo(404); // another company
    share(ws.owner(), p, "none");
    assertThat(kofi.get("/api/v1/work/tasks/by-key/KEY-1").status()).isEqualTo(404);
  }
}
