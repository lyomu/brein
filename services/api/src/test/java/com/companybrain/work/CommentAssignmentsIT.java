package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * Assigned task comments (B1-4): who can assign, read and resolve them, the one notification the
 * person assigned gets, and that an open one stays in their Inbox until it's resolved, leaving it
 * while its task is in the trash or the person can't open the project.
 */
class CommentAssignmentsIT extends IntegrationTest {

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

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

  private static void share(Browser owner, String projectId, String workspaceAccess, Map<String, String> people) {
    var grants = new ArrayList<Map<String, Object>>();
    grants.add(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"));
    people.forEach((id, relation) -> grants.add(Map.of("subjectType", "membership", "subjectId", id, "relation", relation)));
    assertThat(owner.put("/api/v1/work/projects/" + projectId + "/sharing", Map.of("workspaceAccess", workspaceAccess, "grants", grants)).status())
        .isEqualTo(200);
  }

  private static List<String> assigned(Browser who) {
    var out = new ArrayList<String>();
    for (var c : who.get("/api/v1/work/comments/assigned").body()) out.add(c.path("id").asString());
    return out;
  }

  private static boolean inInbox(Browser who, String commentId) {
    for (var i : who.get("/api/v1/inbox?view=inbox").body().path("items")) {
      if (i.path("kind").asString().equals("task_comment") && i.path("id").asString().equals(commentId)) return true;
    }
    return false;
  }

  private static List<String> notificationTypes(Browser who) {
    var out = new ArrayList<String>();
    for (var n : who.get("/api/v1/notifications").body().path("items")) out.add(n.path("type").asString());
    return out;
  }

  @Test
  void anAssignedCommentStaysWithItsPersonUntilResolved() {
    var ws = signUp("cmt-assign");
    var owner = ws.owner();
    Browser dev = invite(ws, "dev@" + ws.slug() + ".example.com", "member", null);
    String devId = membershipOf(dev);
    String p = project(owner, "CMA");
    share(owner, p, "none", Map.of(devId, "editor"));
    String t = task(owner, p, "Ship the banner");

    // Given while writing it, with the person also mentioned: they hear once, as a comment given to them.
    var made = owner.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "<@" + devId + "> please check the copy", "assigneeId", devId));
    assertThat(made.status()).isIn(200, 201);
    String c = made.text("id");
    assertThat(made.body().path("assigneeId").asString()).isEqualTo(devId);
    assertThat(made.body().path("assigneeCanOpen").asBoolean()).isTrue();
    var types = notificationTypes(dev);
    assertThat(types).contains("task.comment_assigned").doesNotContain("task.mentioned", "task.comment");

    assertThat(assigned(dev)).containsExactly(c);
    assertThat(inInbox(dev, c)).isTrue();
    assertThat(assigned(owner)).isEmpty();

    // The person assigned resolves it; it leaves their list, recording who and when. Reopening brings it back.
    assertThat(dev.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", true)).status()).isEqualTo(204);
    var row = owner.get("/api/v1/work/tasks/" + t + "/comments").body().get(0);
    assertThat(row.path("resolvedAt").asString()).isNotBlank();
    assertThat(row.path("resolvedByName").asString()).isNotBlank();
    assertThat(assigned(dev)).isEmpty();
    assertThat(inInbox(dev, c)).isFalse();
    assertThat(owner.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", false)).status()).isEqualTo(204);
    assertThat(assigned(dev)).containsExactly(c);

    // While its task is in the trash it leaves the list, and comes back on restore.
    assertThat(owner.delete("/api/v1/work/tasks/" + t).status()).isEqualTo(204);
    assertThat(assigned(dev)).isEmpty();
    assertThat(owner.post("/api/v1/work/trash/" + t + "/restore", Map.of()).status()).isEqualTo(204);
    assertThat(assigned(dev)).containsExactly(c);
  }

  @Test
  void nobodyAssignsOrReadsOneInAProjectTheyCannotOpen() {
    var ws = signUp("cmt-guard");
    var owner = ws.owner();
    Browser commenter = invite(ws, "commenter@" + ws.slug() + ".example.com", "member", null);
    Browser outsider = invite(ws, "outsider@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    String commenterId = membershipOf(commenter);
    String outsiderId = membershipOf(outsider);
    String p = project(owner, "CMG");
    share(owner, p, "none", Map.of(commenterId, "commenter"));
    String t = task(owner, p, "Private work");

    // Only someone who can open the project can be given a comment.
    assertThat(owner.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "For you", "assigneeId", outsiderId)).status()).isEqualTo(400);
    assertThat(owner.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "For you", "assigneeId", membershipOf(guest))).status()).isEqualTo(400);
    String c = owner.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "Plain note")).text("id");

    // Anyone who can comment can assign; people outside the project, a guest and another company get "not found".
    assertThat(commenter.put("/api/v1/work/comments/" + c + "/assignee", Map.of("assigneeId", commenterId)).status()).isEqualTo(204);
    assertThat(outsider.put("/api/v1/work/comments/" + c + "/assignee", Map.of("assigneeId", outsiderId)).status()).isEqualTo(404);
    assertThat(outsider.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", true)).status()).isEqualTo(404);
    assertThat(guest.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", true)).status()).isEqualTo(404);
    var other = signUp("cmt-other").owner();
    assertThat(other.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", true)).status()).isEqualTo(404);
    assertThat(assigned(outsider)).isEmpty();

    // A comment given to nobody can't be resolved.
    String loose = owner.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "Nobody's")).text("id");
    assertThat(owner.put("/api/v1/work/comments/" + loose + "/resolved", Map.of("resolved", true)).status()).isEqualTo(409);
  }

  @Test
  void onlyThePersonAssignedTheAuthorOrAnOwnerResolves() {
    var ws = signUp("cmt-resolve");
    var owner = ws.owner();
    Browser author = invite(ws, "author@" + ws.slug() + ".example.com", "member", null);
    Browser doer = invite(ws, "doer@" + ws.slug() + ".example.com", "member", null);
    Browser bystander = invite(ws, "bystander@" + ws.slug() + ".example.com", "member", null);
    String doerId = membershipOf(doer);
    String p = project(owner, "CMR");
    share(owner, p, "none", Map.of(membershipOf(author), "commenter", doerId, "commenter", membershipOf(bystander), "editor"));
    String t = task(owner, p, "Review");
    String c = author.post("/api/v1/work/tasks/" + t + "/comments", Map.of("body", "Your turn", "assigneeId", doerId)).text("id");

    assertThat(bystander.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", true)).status()).isEqualTo(403);
    assertThat(author.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", true)).status()).isEqualTo(204);
    assertThat(owner.put("/api/v1/work/comments/" + c + "/resolved", Map.of("resolved", false)).status()).isEqualTo(204);

    // When the person loses access, the comment shows it, leaves their list, and can go to someone else.
    share(owner, p, "none", Map.of(membershipOf(author), "commenter", membershipOf(bystander), "editor"));
    assertThat(assigned(doer)).isEmpty();
    var row = owner.get("/api/v1/work/tasks/" + t + "/comments").body().get(0);
    assertThat(row.path("assigneeCanOpen").asBoolean()).isFalse();
    assertThat(bystander.put("/api/v1/work/comments/" + c + "/assignee", Map.of("assigneeId", membershipOf(bystander))).status()).isEqualTo(204);
    assertThat(assigned(bystander)).containsExactly(c);
  }
}
