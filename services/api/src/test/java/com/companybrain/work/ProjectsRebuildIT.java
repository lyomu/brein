package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** Projects in Linear's style (ADR 0016 update, December 2026): new fields, drafts, members, initiatives, list extras, progress and activity. */
class ProjectsRebuildIT extends IntegrationTest {
  private static final String PROJECTS = "/api/v1/work/projects";

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static List<String> names(JsonNode list) {
    var out = new ArrayList<String>();
    list.forEach(n -> out.add(n.path("name").asString()));
    return out;
  }

  private static JsonNode find(JsonNode list, String id) {
    for (JsonNode n : list) if (id.equals(n.path("id").asString())) return n;
    return null;
  }

  @Test
  void theNewFieldsRoundTripAndBadOnesAreRefused() {
    var ws = signUp("prj-fields");
    var made = ws.owner().post(PROJECTS, Map.of("key", "PAY", "name", "Payments", "priority", 4, "icon", "payments", "color", "green",
        "summary", "Move to the new provider"));
    assertThat(made.status()).isEqualTo(201);
    String id = made.text("id");
    var p = ws.owner().get(PROJECTS + "/" + id).body();
    assertThat(p.path("priority").asInt(0)).isEqualTo(4);
    assertThat(p.path("icon").asString()).isEqualTo("payments");
    assertThat(p.path("color").asString()).isEqualTo("green");
    assertThat(p.path("summary").asString()).isEqualTo("Move to the new provider");
    assertThat(p.path("draft").asBoolean()).isFalse();

    assertThat(ws.owner().post(PROJECTS, Map.of("key", "BAD", "name", "Bad icon", "icon", "<script>")).status()).isEqualTo(400);
    assertThat(ws.owner().post(PROJECTS, Map.of("key", "BAC", "name", "Bad colour", "color", "chartreuse")).status()).isEqualTo(400);
    assertThat(ws.owner().patch(PROJECTS + "/" + id, Map.of("priority", 9)).status()).isEqualTo(400);

    var changed = ws.owner().patch(PROJECTS + "/" + id, Map.of("priority", 1, "summary", "", "clearTargetDate", true));
    assertThat(changed.status()).isEqualTo(200);
    assertThat(changed.body().path("priority").asInt(0)).isEqualTo(1);
    assertThat(changed.body().path("summary").asString()).isEmpty();
  }

  @Test
  void aDraftIsSeenByItsCreatorAloneUntilPublished_AndCanBeDiscarded() {
    var ws = signUp("prj-drafts");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var draft = ws.owner().post(PROJECTS, Map.of("draft", true, "summary", "Half an idea"));
    assertThat(draft.status()).isEqualTo(201);
    String id = draft.text("id");
    assertThat(draft.text("name")).isEqualTo("Untitled project");
    assertThat(draft.body().path("draft").asBoolean()).isTrue();

    assertThat(names(ws.owner().get(PROJECTS).body())).doesNotContain("Untitled project");
    assertThat(names(ws.owner().get(PROJECTS + "/drafts").body())).containsExactly("Untitled project");
    assertThat(kofi.get(PROJECTS + "/" + id).status()).isEqualTo(404);
    assertThat(kofi.get(PROJECTS + "/drafts").body().size()).isZero();
    assertThat(kofi.delete(PROJECTS + "/" + id + "/draft").status()).isEqualTo(404);

    // It can't be published without a name; with one, it becomes an ordinary project everyone can open.
    assertThat(ws.owner().patch(PROJECTS + "/" + id, Map.of("draft", false)).status()).isEqualTo(400);
    var published = ws.owner().patch(PROJECTS + "/" + id, Map.of("name", "Launch site", "key", "LCH", "draft", false));
    assertThat(published.status()).isEqualTo(200);
    assertThat(published.text("key")).isEqualTo("LCH");
    assertThat(published.body().path("draft").asBoolean()).isFalse();
    assertThat(names(kofi.get(PROJECTS).body())).contains("Launch site");
    assertThat(ws.owner().delete(PROJECTS + "/" + id + "/draft").status()).isEqualTo(404); // no longer a draft

    String other = ws.owner().post(PROJECTS, Map.of("draft", true, "name", "Throwaway")).text("id");
    ws.owner().post(PROJECTS + "/" + other + "/milestones", Map.of("name", "Beta"));
    assertThat(ws.owner().delete(PROJECTS + "/" + other + "/draft").status()).isEqualTo(204);
    assertThat(ws.owner().get(PROJECTS + "/drafts").body().size()).isZero();
  }

  @Test
  void membersGetAViewOfTheProject_AndInitiativesLinkGoals() {
    var ws = signUp("prj-members");
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String ama_ = membershipOf(ama);
    String id = ws.owner().post(PROJECTS, Map.of("key", "PRV", "name", "Private work", "workspaceAccess", "none")).text("id");
    assertThat(ama.get(PROJECTS + "/" + id).status()).isEqualTo(404);

    String goal = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Grow revenue")).body().path("goal").path("id").asString();
    var p = ws.owner().patch(PROJECTS + "/" + id, Map.of("memberIds", List.of(ama_), "goalIds", List.of(goal))).body();
    assertThat(p.path("members").get(0).path("id").asString()).isEqualTo(ama_);
    assertThat(p.path("goals").get(0).path("title").asString()).isEqualTo("Grow revenue");
    assertThat(ama.get(PROJECTS + "/" + id).body().path("access").asString()).isEqualTo("viewer");

    var activity = ws.owner().get(PROJECTS + "/" + id + "/activity").body();
    var actions = new ArrayList<String>();
    activity.forEach(e -> actions.add(e.path("action").asString()));
    assertThat(actions).contains("work.project_member_added", "work.project_created");
  }

  @Test
  void theListCarriesTheCurrentMilestoneHealthAndProgress() {
    var ws = signUp("prj-list");
    String id = ws.owner().post(PROJECTS, Map.of("key", "LST", "name", "Listed")).text("id");
    String ms = ws.owner().post(PROJECTS + "/" + id + "/milestones", Map.of("name", "Alpha", "dueDate", "2027-03-01")).text("id");
    ws.owner().post(PROJECTS + "/" + id + "/milestones", Map.of("name", "Beta"));
    String t1 = ws.owner().post(PROJECTS + "/" + id + "/tasks", Map.of("title", "One")).text("id");
    ws.owner().post(PROJECTS + "/" + id + "/tasks", Map.of("title", "Two"));
    ws.owner().patch("/api/v1/work/tasks/" + t1, Map.of("milestoneId", ms));
    ws.owner().post("/api/v1/work/tasks/" + t1 + "/move", Map.of("status", "done", "position", 1));
    assertThat(ws.owner().post(PROJECTS + "/" + id + "/status-reports", Map.of("health", "at_risk", "summary", "Late vendor")).status()).isEqualTo(201);

    var row = find(ws.owner().get(PROJECTS).body(), id);
    assertThat(row).isNotNull();
    assertThat(row.path("currentMilestone").path("name").asString()).isEqualTo("Alpha");
    assertThat(row.path("health").path("health").asString()).isEqualTo("at_risk");
    assertThat(row.path("taskCount").asInt(0)).isEqualTo(2);
    assertThat(row.path("doneCount").asInt(0)).isEqualTo(1);
    assertThat(row.path("progressSeries").size()).isEqualTo(8);

    var progress = ws.owner().get(PROJECTS + "/" + id + "/progress").body();
    assertThat(progress.path("scope").asInt(0)).isEqualTo(2);
    assertThat(progress.path("completed").asInt(0)).isEqualTo(1);
    assertThat(progress.path("byMilestone").toString()).contains("Alpha");
    assertThat(progress.path("series").size()).isGreaterThan(0);

    // The update remembers each milestone's share done when it was posted.
    var report = ws.owner().get(PROJECTS + "/" + id + "/status-reports").body().get(0);
    assertThat(report.path("milestoneProgress").toString()).contains("Alpha").contains("100");
  }

  @Test
  void activityMergesChangesUpdatesAndComments_AndRespectsAccess() {
    var ws = signUp("prj-activity");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String id = ws.owner().post(PROJECTS, Map.of("key", "ACT", "name", "Active")).text("id");
    ws.owner().patch(PROJECTS + "/" + id, Map.of("status", "active"));
    ws.owner().post(PROJECTS + "/" + id + "/status-reports", Map.of("health", "on_track", "summary", "Going well"));
    var comment = kofi.post(PROJECTS + "/" + id + "/comments", Map.of("body", "Looks good"));
    assertThat(comment.status()).isEqualTo(201);

    var kinds = new ArrayList<String>();
    ws.owner().get(PROJECTS + "/" + id + "/activity").body().forEach(e -> kinds.add(e.path("kind").asString() + ":" + e.path("action").asString()));
    assertThat(kinds.getFirst()).startsWith("comment");
    assertThat(kinds).anyMatch(k -> k.startsWith("update")).contains("event:work.project_updated", "event:work.project_created");

    // Only the author (or an owner) removes a comment.
    String commentId = comment.text("id");
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    assertThat(ama.delete(PROJECTS + "/" + id + "/comments/" + commentId).status()).isEqualTo(403);
    assertThat(kofi.delete(PROJECTS + "/" + id + "/comments/" + commentId).status()).isEqualTo(204);

    ws.owner().put(PROJECTS + "/" + id + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    assertThat(kofi.get(PROJECTS + "/" + id + "/activity").status()).isEqualTo(404);
    assertThat(kofi.post(PROJECTS + "/" + id + "/comments", Map.of("body", "Hello?")).status()).isEqualTo(404);
  }

  @Test
  void theAgentIsOffUnlessSwitchedOn() {
    var ws = signUp("prj-agent-off");
    assertThat(ws.owner().get("/api/v1/work/features").body().path("projectAgent").asBoolean()).isFalse();
    assertThat(ws.owner().post(PROJECTS + "/agent", Map.of("turns", List.of(Map.of("role", "person", "text", "A new site")))).status()).isEqualTo(404);
  }
}
