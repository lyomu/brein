package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Configurable statuses: a default workflow, per-department workflows, kinds and remapping. */
class WorkflowsIT extends IntegrationTest {
  private static Map<String, Object> status(String key, String name, String kind) {
    var m = new java.util.HashMap<String, Object>();
    if (key != null) m.put("key", key);
    m.put("name", name);
    m.put("kind", kind);
    return m;
  }

  private static String project(Browser who, String key, String departmentId) {
    var body = new java.util.HashMap<String, Object>(Map.of("key", key, "name", "Project " + key));
    if (departmentId != null) body.put("departmentId", departmentId);
    return who.post("/api/v1/work/projects", body).text("id");
  }

  private static String task(Browser who, String projectId, String title) {
    return who.post("/api/v1/work/projects/" + projectId + "/tasks", Map.of("title", title)).text("id");
  }

  private static String defaultWorkflowId(Browser who) {
    for (var w : who.get("/api/v1/work/workflows").body()) {
      if (w.path("isDefault").asBoolean()) return w.path("id").asString();
    }
    throw new AssertionError("no default workflow");
  }

  private static List<Map<String, Object>> keep(Browser who, String workflowId) {
    var out = new ArrayList<Map<String, Object>>();
    for (var w : who.get("/api/v1/work/workflows").body()) {
      if (!w.path("id").asString().equals(workflowId)) continue;
      for (var s : w.path("statuses")) {
        out.add(status(s.path("key").asString(), s.path("name").asString(), s.path("kind").asString()));
      }
    }
    return out;
  }

  private static String department(Browser who, String name) {
    return who.post("/api/v1/departments", Map.of("name", name)).text("id");
  }

  /** A department workflow with "Design review" (started) added. */
  private static String designWorkflow(Browser owner, String departmentId) {
    String id = owner.post("/api/v1/work/workflows", Map.of("departmentId", departmentId)).text("id");
    var list = keep(owner, id);
    list.add(2, status(null, "Design review", "started"));
    assertThat(owner.put("/api/v1/work/workflows/" + id, Map.of("statuses", list)).status()).isEqualTo(200);
    return id;
  }

  @Test
  void aNewWorkspaceStartsWithTheSixDefaultStatuses() {
    var ws = signUp("wf-default");
    var statuses = ws.owner().get("/api/v1/work/projects/" + project(ws.owner(), "ENG", null) + "/statuses").body();
    assertThat(statuses).hasSize(6);
    assertThat(statuses.get(1).path("key").asString()).isEqualTo("todo");
    assertThat(statuses.get(4).path("kind").asString()).isEqualTo("completed");
  }

  @Test
  void aDepartmentWorkflowIsUsedByItsProjectsAndAddsStatuses() {
    var ws = signUp("wf-dept");
    String dept = department(ws.owner(), "Design");
    designWorkflow(ws.owner(), dept);
    String p = project(ws.owner(), "DSN", dept);
    var statuses = ws.owner().get("/api/v1/work/projects/" + p + "/statuses").body();
    assertThat(statuses).hasSize(7);
    assertThat(statuses.get(2).path("name").asString()).isEqualTo("Design review");

    String t = task(ws.owner(), p, "Logo");
    var moved = ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("status", statuses.get(2).path("key").asString()));
    assertThat(moved.status()).isEqualTo(200);
    var got = ws.owner().get("/api/v1/work/tasks/" + t).body();
    assertThat(got.path("statusName").asString()).isEqualTo("Design review");
    assertThat(got.path("statusKind").asString()).isEqualTo("started");
  }

  @Test
  void aSecondWorkflowForTheSameDepartmentIsRefused() {
    var ws = signUp("wf-twice");
    String dept = department(ws.owner(), "Support");
    assertThat(ws.owner().post("/api/v1/work/workflows", Map.of("departmentId", dept)).status()).isIn(200, 201);
    var again = ws.owner().post("/api/v1/work/workflows", Map.of("departmentId", dept));
    assertThat(again.status()).isEqualTo(409);
    assertThat(again.body().path("code").asString()).isEqualTo("workflow_exists");
  }

  @Test
  void aTaskCannotTakeAStatusFromAnotherWorkflow() {
    var ws = signUp("wf-foreign");
    String dept = department(ws.owner(), "Design");
    designWorkflow(ws.owner(), dept);
    String plain = project(ws.owner(), "PLN", null);
    String t = task(ws.owner(), plain, "Task");
    assertThat(ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("status", "design_review")).status()).isEqualTo(400);
  }

  @Test
  void removingAStatusInUseNeedsAPlaceToMoveItsTasks() {
    var ws = signUp("wf-remove");
    String dept = department(ws.owner(), "Design");
    String wf = designWorkflow(ws.owner(), dept);
    String p = project(ws.owner(), "DSN", dept);
    String t = task(ws.owner(), p, "Logo");
    ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("status", "design_review"));

    var without = new ArrayList<>(keep(ws.owner(), wf));
    without.removeIf(s -> "design_review".equals(s.get("key")));
    var refused = ws.owner().put("/api/v1/work/workflows/" + wf, Map.of("statuses", without));
    assertThat(refused.status()).isEqualTo(409);
    assertThat(refused.body().path("code").asString()).isEqualTo("status_in_use");

    var ok = ws.owner().put("/api/v1/work/workflows/" + wf,
        Map.of("statuses", without, "moves", List.of(Map.of("key", "design_review", "moveTo", "in_progress"))));
    assertThat(ok.status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t).body().path("status").asString()).isEqualTo("in_progress");
  }

  @Test
  void aWorkflowNeedsADoneAndACancelledStatus() {
    var ws = signUp("wf-kinds");
    String wf = defaultWorkflowId(ws.owner());
    var list = keep(ws.owner(), wf);
    list.removeIf(s -> "completed".equals(s.get("kind")));
    assertThat(ws.owner().put("/api/v1/work/workflows/" + wf, Map.of("statuses", list)).status()).isEqualTo(400);
  }

  @Test
  void renamingKeepsTheKeyAndAKindChangeUpdatesProgress() {
    var ws = signUp("wf-rename");
    String wf = defaultWorkflowId(ws.owner());
    String p = project(ws.owner(), "REN", null);
    String t = task(ws.owner(), p, "Ship");
    ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("status", "in_review"));

    var list = keep(ws.owner(), wf);
    for (var s : list) {
      if ("in_review".equals(s.get("key"))) {
        s.put("name", "Approved");
        s.put("kind", "completed");
      }
    }
    assertThat(ws.owner().put("/api/v1/work/workflows/" + wf, Map.of("statuses", list)).status()).isEqualTo(200);
    var got = ws.owner().get("/api/v1/work/tasks/" + t).body();
    assertThat(got.path("status").asString()).isEqualTo("in_review");
    assertThat(got.path("statusName").asString()).isEqualTo("Approved");
    assertThat(got.path("statusKind").asString()).isEqualTo("completed");
    assertThat(ws.owner().get("/api/v1/work/projects/" + p).body().path("doneCount").asInt()).isEqualTo(1);
  }

  @Test
  void aCustomDoneStatusUnblocksDependentTasks() {
    var ws = signUp("wf-block");
    String wf = defaultWorkflowId(ws.owner());
    var list = keep(ws.owner(), wf);
    for (var s : list) {
      if ("in_review".equals(s.get("key"))) s.put("kind", "completed");
    }
    ws.owner().put("/api/v1/work/workflows/" + wf, Map.of("statuses", list));
    String p = project(ws.owner(), "BLK", null);
    String a = task(ws.owner(), p, "A");
    String b = task(ws.owner(), p, "B");
    ws.owner().post("/api/v1/work/tasks/" + b + "/dependencies", Map.of("blockedByTaskId", a));
    assertThat(ws.owner().get("/api/v1/work/tasks/" + b).body().path("blockedByCount").asInt()).isEqualTo(1);
    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("status", "in_review"));
    assertThat(ws.owner().get("/api/v1/work/tasks/" + b).body().path("blockedByCount").asInt()).isZero();
  }

  @Test
  void movingAProjectToAnotherDepartmentMapsTasksByKindWithHistory() {
    var ws = signUp("wf-switch");
    String dept = department(ws.owner(), "Design");
    designWorkflow(ws.owner(), dept);
    String p = project(ws.owner(), "SWT", dept);
    String t = task(ws.owner(), p, "Logo");
    ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("status", "design_review"));
    String done = task(ws.owner(), p, "Brand");
    ws.owner().patch("/api/v1/work/tasks/" + done, Map.of("status", "done"));

    assertThat(ws.owner().patch("/api/v1/work/projects/" + p, Map.of("clearDepartment", true)).status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/work/projects/" + p + "/statuses").body()).hasSize(6);
    var started = ws.owner().get("/api/v1/work/tasks/" + t).body();
    assertThat(started.path("statusKind").asString()).isEqualTo("started");
    assertThat(started.path("status").asString()).isEqualTo("in_progress");
    assertThat(ws.owner().get("/api/v1/work/tasks/" + done).body().path("status").asString()).isEqualTo("done");
    var history = ws.owner().get("/api/v1/work/tasks/" + t + "/events").body();
    assertThat(history.toString()).contains("in_progress");
  }

  @Test
  void onlyAdministratorsEditWorkflows() {
    var ws = signUp("wf-perm");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String wf = defaultWorkflowId(ws.owner());
    assertThat(kofi.get("/api/v1/work/workflows").status()).isEqualTo(200);
    assertThat(kofi.put("/api/v1/work/workflows/" + wf, Map.of("statuses", keep(ws.owner(), wf))).status()).isEqualTo(403);
    String dept = department(ws.owner(), "Design");
    assertThat(kofi.post("/api/v1/work/workflows", Map.of("departmentId", dept)).status()).isEqualTo(403);
  }
}
