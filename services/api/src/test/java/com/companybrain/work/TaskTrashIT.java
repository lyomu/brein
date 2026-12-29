package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Trash for tasks (B1-3): who can see and restore a deleted task, that it is gone from every list, count and search while
 * there, comes back whole, and is removed for good with its files once its time is up.
 */
class TaskTrashIT extends IntegrationTest {
  @Autowired TaskTrash trash;

  private static String project(Browser who, String key) {
    var res = who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key));
    assertThat(res.status()).isEqualTo(201);
    return res.text("id");
  }

  private static String task(Browser who, String projectId, String title, String parentId) {
    var body = parentId == null ? Map.<String, Object>of("title", title) : Map.<String, Object>of("title", title, "parentId", parentId);
    var res = who.post("/api/v1/work/projects/" + projectId + "/tasks", body);
    assertThat(res.status()).isEqualTo(201);
    return res.text("id");
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static void share(Browser owner, String projectId, String workspaceAccess, String otherId, String relation) {
    var grants = new java.util.ArrayList<Map<String, Object>>();
    grants.add(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"));
    if (otherId != null) grants.add(Map.of("subjectType", "membership", "subjectId", otherId, "relation", relation));
    assertThat(owner.put("/api/v1/work/projects/" + projectId + "/sharing", Map.of("workspaceAccess", workspaceAccess, "grants", grants)).status())
        .isEqualTo(200);
  }

  private static boolean inTrash(Browser who, String taskId) {
    for (var t : who.get("/api/v1/work/trash").body()) if (t.path("id").asString().equals(taskId)) return true;
    return false;
  }

  private static String tasksOf(Browser who, String projectId) {
    return who.get("/api/v1/work/projects/" + projectId + "/tasks").body().toString();
  }

  @Test
  void onlyPeopleWhoCanOpenTheProjectSeeTheTrashAndOnlyEditorsRestore() {
    var ws = signUp("trash-who");
    var owner = ws.owner();
    Browser viewer = invite(ws, "viewer@" + ws.slug() + ".example.com", "member", null);
    Browser outsider = invite(ws, "outsider@" + ws.slug() + ".example.com", "member", null);
    String p = project(owner, "TRW");
    share(owner, p, "none", membershipOf(viewer), "viewer");
    String t = task(owner, p, "Secret plan", null);

    // A viewer can't delete, just as before.
    assertThat(viewer.delete("/api/v1/work/tasks/" + t).status()).isEqualTo(403);
    assertThat(owner.delete("/api/v1/work/tasks/" + t).status()).isEqualTo(204);

    var row = owner.get("/api/v1/work/trash").body().get(0);
    assertThat(row.path("title").asString()).isEqualTo("Secret plan");
    assertThat(row.path("deletedByName").asString()).isEqualTo("Amara Okafor");
    assertThat(row.path("canRestore").asBoolean()).isTrue();
    assertThat(row.path("removedOn").asString()).isNotBlank();

    // The viewer sees it but can't restore; someone who can't open the project sees nothing and gets "not found".
    assertThat(inTrash(viewer, t)).isTrue();
    assertThat(viewer.post("/api/v1/work/trash/" + t + "/restore", Map.of()).status()).isEqualTo(403);
    assertThat(inTrash(outsider, t)).isFalse();
    assertThat(outsider.post("/api/v1/work/trash/" + t + "/restore", Map.of()).status()).isEqualTo(404);

    // Another company never sees it.
    var other = signUp("trash-other");
    assertThat(inTrash(other.owner(), t)).isFalse();
    assertThat(other.owner().post("/api/v1/work/trash/" + t + "/restore", Map.of()).status()).isEqualTo(404);
  }

  @Test
  void aDeletedTaskIsGoneEverywhereAndComesBackWhole() {
    var ws = signUp("trash-whole");
    var owner = ws.owner();
    String p = project(owner, "TWH");
    String parent = task(owner, p, "Quarterly zebra review", null);
    String child = task(owner, p, "Zebra subtask", parent);
    String blocked = task(owner, p, "Waits on the review", null);
    assertThat(owner.post("/api/v1/work/tasks/" + blocked + "/dependencies", Map.of("blockerId", parent)).status()).isIn(200, 201, 204);
    assertThat(owner.post("/api/v1/work/tasks/" + parent + "/comments", Map.of("body", "Keep this comment")).status()).isIn(200, 201);
    assertThat(owner.post("/api/v1/work/tasks/" + child + "/time", Map.of("minutes", 45, "workedOn", "2026-03-02")).status()).isEqualTo(201);
    String key = owner.get("/api/v1/work/tasks/" + parent).text("key");

    assertThat(owner.delete("/api/v1/work/tasks/" + parent).status()).isEqualTo(204);

    // Gone from the list, a direct link, search and the blocked task's blockers; the trash shows the parent once.
    assertThat(tasksOf(owner, p)).doesNotContain("Quarterly zebra review").doesNotContain("Zebra subtask");
    assertThat(owner.get("/api/v1/work/tasks/" + parent).status()).isEqualTo(404);
    assertThat(owner.get("/api/v1/work/tasks/" + child).status()).isEqualTo(404);
    assertThat(owner.get("/api/v1/search?q=zebra").body().path("results").toString()).doesNotContain(key);
    assertThat(owner.get("/api/v1/work/tasks/" + blocked).body().path("blockedByCount").asInt(0)).isZero();
    assertThat(owner.post("/api/v1/work/tasks/" + parent + "/comments", Map.of("body", "Too late")).status()).isEqualTo(404);
    var trashed = owner.get("/api/v1/work/trash").body();
    assertThat(trashed.size()).isEqualTo(1);
    assertThat(trashed.get(0).path("subtasks").asInt()).isEqualTo(1);

    // Restored whole: subtask, comment, time and the dependency.
    assertThat(owner.post("/api/v1/work/trash/" + parent + "/restore", Map.of()).status()).isEqualTo(204);
    assertThat(tasksOf(owner, p)).contains("Quarterly zebra review").contains("Zebra subtask");
    assertThat(owner.get("/api/v1/work/tasks/" + parent + "/comments").body().toString()).contains("Keep this comment");
    assertThat(owner.get("/api/v1/work/tasks/" + child + "/effort").body().path("loggedMinutes").asInt()).isEqualTo(45);
    assertThat(owner.get("/api/v1/work/tasks/" + blocked + "/dependencies").body().toString()).contains(parent);
    assertThat(owner.get("/api/v1/search?q=zebra").body().path("results").toString()).contains(key);
    assertThat(owner.get("/api/v1/work/trash").body().size()).isZero();
  }

  @Test
  void aSubtaskDeletedEarlierStaysInTheTrashAndComesBackAtTheTopWhenItsParentIsAway() {
    var ws = signUp("trash-sub");
    var owner = ws.owner();
    String p = project(owner, "TSU");
    String parent = task(owner, p, "Parent", null);
    String early = task(owner, p, "Deleted first", parent);
    String later = task(owner, p, "Deleted with parent", parent);
    assertThat(owner.delete("/api/v1/work/tasks/" + early).status()).isEqualTo(204);
    assertThat(owner.delete("/api/v1/work/tasks/" + parent).status()).isEqualTo(204);
    assertThat(inTrash(owner, early)).isTrue();
    assertThat(inTrash(owner, parent)).isTrue();
    assertThat(inTrash(owner, later)).isFalse(); // inside the parent's group

    // The early one comes back on its own, at the top, because its parent is still in the trash.
    assertThat(owner.post("/api/v1/work/trash/" + early + "/restore", Map.of()).status()).isEqualTo(204);
    var back = owner.get("/api/v1/work/tasks/" + early).body();
    assertThat(back.path("parentId").isNull() || back.path("parentId").isMissingNode()).isTrue();
    // Restoring the parent brings back only what went with it.
    assertThat(owner.post("/api/v1/work/trash/" + parent + "/restore", Map.of()).status()).isEqualTo(204);
    assertThat(tasksOf(owner, p)).contains("Deleted with parent");
  }

  @Test
  void itemsPastTheirTimeAreRemovedForGoodWithTheirFiles() throws Exception {
    var ws = signUp("trash-purge");
    var owner = ws.owner();
    String p = project(owner, "TPU");
    String old = task(owner, p, "Old", null);
    task(owner, p, "Old child", old);
    String fresh = task(owner, p, "Fresh", null);
    owner.delete("/api/v1/work/tasks/" + old);
    owner.delete("/api/v1/work/tasks/" + fresh);
    UUID tenant;
    try (var c = ownerConnection(); var st = c.prepareStatement("update tasks set deleted_at = now() - interval '31 days' where deleted_at is not null and project_id = ?")) {
      st.setObject(1, UUID.fromString(p));
      assertThat(st.executeUpdate()).isEqualTo(3);
      // Fresh was trashed now too; put it back inside the 30 days.
      try (var back = c.prepareStatement("update tasks set deleted_at = now() where id = ?")) {
        back.setObject(1, UUID.fromString(fresh));
        back.executeUpdate();
      }
      try (var q = c.prepareStatement("select tenant_id from projects where id = ?")) {
        q.setObject(1, UUID.fromString(p));
        try (var rs = q.executeQuery()) {
          rs.next();
          tenant = rs.getObject(1, UUID.class);
        }
      }
    }
    int removed = TenantContext.callAs(tenant, () -> trash.purgeOlderThan(TaskTrash.KEEP_DAYS));
    assertThat(removed).isEqualTo(2);
    assertThat(inTrash(owner, old)).isFalse();
    assertThat(inTrash(owner, fresh)).isTrue();
    try (var c = ownerConnection(); var st = c.prepareStatement("select count(*) from tasks where id = ?")) {
      st.setObject(1, UUID.fromString(old));
      try (var rs = st.executeQuery()) {
        rs.next();
        assertThat(rs.getInt(1)).isZero();
      }
    }
    try (var c = ownerConnection(); var st = c.prepareStatement(
        "select action from audit_log where tenant_id = ? and action in ('task.trashed', 'task.removed_for_good')")) {
      st.setObject(1, tenant);
      var actions = new java.util.ArrayList<String>();
      try (var rs = st.executeQuery()) { while (rs.next()) actions.add(rs.getString(1)); }
      assertThat(actions).contains("task.trashed", "task.removed_for_good");
    }
  }
}
