package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Portfolios, project templates, risks and status reports (ADR 0036). */
class PortfoliosIT extends IntegrationTest {
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static String project(Browser who, String key) {
    return who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
  }

  private static void makePrivate(Browser owner, String projectId) {
    owner.put("/api/v1/work/projects/" + projectId + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"))));
  }

  @Test
  void portfolioRollUpOnlyCountsProjectsTheReaderCanSee() {
    var ws = signUp("pf-roll");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String open = project(ws.owner(), "OPN");
    String hidden = project(ws.owner(), "HID");
    makePrivate(ws.owner(), hidden);
    ws.owner().post("/api/v1/work/projects/" + open + "/tasks", Map.of("title", "One"));
    String pf = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Launch")).body().path("portfolio").path("id").asString();
    assertThat(ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Launch")).status()).isEqualTo(409);
    ws.owner().post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", open));
    var addHidden = ws.owner().post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", hidden));
    assertThat(addHidden.status()).as(addHidden.toString()).isEqualTo(200);
    var detail = addHidden.body();
    assertThat(detail.path("projects")).hasSize(2);
    var seen = kofi.get("/api/v1/work/portfolios/" + pf).body();
    assertThat(seen.path("projects")).hasSize(1);
    assertThat(seen.path("projects").get(0).path("key").asString()).isEqualTo("OPN");
    assertThat(seen.path("portfolio").path("hiddenProjects").asInt()).isEqualTo(1);
    // a member can't change someone else's portfolio, nor pull a project they can't edit into it
    assertThat(kofi.post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", open)).status()).isEqualTo(403);
    assertThat(kofi.delete("/api/v1/work/portfolios/" + pf).status()).isEqualTo(403);
    assertThat(ws.owner().delete("/api/v1/work/portfolios/" + pf + "/projects/" + hidden).body().path("projects")).hasSize(1);
    assertThat(ws.owner().delete("/api/v1/work/portfolios/" + pf).status()).isEqualTo(204);
  }

  @Test
  void aTemplateRebuildsTheShapeOfAProject() {
    var ws = signUp("pf-tpl");
    String p = project(ws.owner(), "SRC");
    ws.owner().post("/api/v1/work/projects/" + p + "/milestones", Map.of("name", "Beta", "dueDate", "2026-06-10"));
    String parent = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Plan", "labels", List.of("core"))).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Sub step", "parentId", parent));
    var saved = ws.owner().post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Standard launch"));
    assertThat(saved.status()).isEqualTo(201);
    assertThat(saved.body().path("taskCount").asInt()).isEqualTo(2);
    assertThat(saved.body().path("milestoneCount").asInt()).isEqualTo(1);
    String tpl = saved.text("id");
    var made = ws.owner().post("/api/v1/work/project-templates/" + tpl + "/projects", Map.of("key", "NEW", "name", "Second launch", "startDate", "2026-09-01"));
    assertThat(made.status()).isEqualTo(201);
    String np = made.text("id");
    assertThat(ws.owner().get("/api/v1/work/projects/" + np + "/milestones").body()).hasSize(1);
    assertThat(ws.owner().get("/api/v1/work/projects/" + np + "/tasks").body().toString()).contains("Sub step");
    assertThat(ws.owner().get("/api/v1/work/project-templates").body()).hasSize(1);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Standard launch")).status()).isEqualTo(409);
  }

  @Test
  void savingATemplateNeedsEditRightsOnTheProject() {
    var ws = signUp("pf-tplacl");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "ACL");
    makePrivate(ws.owner(), p);
    assertThat(kofi.post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Nope")).status()).isEqualTo(404);
    String shared = project(ws.owner(), "VWR");
    ws.owner().put("/api/v1/work/projects/" + shared + "/sharing", Map.of("workspaceAccess", "viewer",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    assertThat(kofi.post("/api/v1/work/projects/" + shared + "/save-as-template", Map.of("name", "Nope")).status()).isEqualTo(403);
  }

  @Test
  void risksAndStatusReportsFollowProjectAccess() {
    var ws = signUp("pf-risk");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "RSK");
    ws.owner().put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "viewer",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    var risk = ws.owner().post("/api/v1/work/projects/" + p + "/risks", Map.of("title", "Vendor delay", "likelihood", 3, "impact", 2));
    assertThat(risk.status()).isEqualTo(201);
    assertThat(risk.body().path("score").asInt()).isEqualTo(6);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/risks", Map.of("title", "Bad", "likelihood", 4, "impact", 1)).status()).isEqualTo(400);
    assertThat(kofi.get("/api/v1/work/projects/" + p + "/risks").body()).hasSize(1);
    assertThat(kofi.post("/api/v1/work/projects/" + p + "/risks", Map.of("title", "x", "likelihood", 1, "impact", 1)).status()).isEqualTo(403);
    String id = risk.text("id");
    assertThat(kofi.patch("/api/v1/work/risks/" + id, Map.of("status", "closed")).status()).isEqualTo(403);
    assertThat(ws.owner().patch("/api/v1/work/risks/" + id, Map.of("status", "mitigating")).body().path("status").asString()).isEqualTo("mitigating");
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/status-reports", Map.of("health", "fine", "summary", "x")).status()).isEqualTo(400);
    assertThat(kofi.post("/api/v1/work/projects/" + p + "/status-reports", Map.of("health", "on_track", "summary", "x")).status()).isEqualTo(403);
    var rep = ws.owner().post("/api/v1/work/projects/" + p + "/status-reports", Map.of("health", "at_risk", "summary", "Vendor is late"));
    assertThat(rep.status()).isEqualTo(201);
    assertThat(kofi.get("/api/v1/work/projects/" + p + "/status-reports").body()).hasSize(1);
    // the latest report's health shows in a portfolio
    String pf = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Health")).body().path("portfolio").path("id").asString();
    var detail = ws.owner().post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", p)).body();
    assertThat(detail.path("projects").get(0).path("health").asString()).isEqualTo("at_risk");
    assertThat(detail.path("projects").get(0).path("openRisks").asInt()).isEqualTo(1);
    // a private project's risks are hidden from an outsider
    String secret = project(ws.owner(), "PRV");
    makePrivate(ws.owner(), secret);
    assertThat(kofi.get("/api/v1/work/projects/" + secret + "/risks").status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/work/projects/" + secret + "/status-reports").status()).isEqualTo(404);
  }

  @Test
  void aGuestCannotUsePortfolios() {
    var ws = signUp("pf-guest");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(guest.get("/api/v1/work/portfolios").status()).isEqualTo(403);
    assertThat(guest.get("/api/v1/work/project-templates").status()).isEqualTo(403);
  }

  @Test
  void aPortfolioIsSetUpWithItsOwnerAndProjectsAtOnce() {
    var ws = signUp("pf-setup");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String a = project(ws.owner(), "AAA");
    String hidden = project(ws.owner(), "HDN");
    makePrivate(ws.owner(), hidden);
    var made = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Priorities", "ownerId", membershipOf(kofi), "projectIds", List.of(a)));
    assertThat(made.status()).as(made.toString()).isEqualTo(201);
    assertThat(made.body().path("projects")).hasSize(1);
    String pf = made.body().path("portfolio").path("id").asString();
    // the new owner runs it, keeps its name, and can't take a name that is in use
    assertThat(kofi.patch("/api/v1/work/portfolios/" + pf, Map.of("name", "Priorities", "description", "What matters")).status()).isEqualTo(200);
    ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Other"));
    assertThat(kofi.patch("/api/v1/work/portfolios/" + pf, Map.of("name", "Other")).status()).isEqualTo(409);
    assertThat(kofi.patch("/api/v1/work/portfolios/" + pf, Map.of("ownerId", java.util.UUID.randomUUID())).status()).isEqualTo(404);
    // a project they can't open leaves nothing behind
    assertThat(kofi.post("/api/v1/work/portfolios", Map.of("name", "Sneaky", "projectIds", List.of(hidden))).status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/work/portfolios").body().toString()).doesNotContain("Sneaky");
  }

  @Test
  void aProgrammeRollsUpItsPortfoliosCountingEachProjectOnce() {
    var ws = signUp("pf-programme");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String a = project(ws.owner(), "PRA");
    String b = project(ws.owner(), "PRB");
    String hidden = project(ws.owner(), "PRH");
    makePrivate(ws.owner(), hidden);
    ws.owner().post("/api/v1/work/projects/" + a + "/tasks", Map.of("title", "One"));
    ws.owner().post("/api/v1/work/projects/" + b + "/tasks", Map.of("title", "Two"));
    ws.owner().post("/api/v1/work/projects/" + b + "/status-reports", Map.of("health", "at_risk", "summary", "Late"));
    String programme = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "2027 programme", "projectIds", List.of(a)))
        .body().path("portfolio").path("id").asString();
    var child = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Launch", "parentId", programme, "projectIds", List.of(a, b, hidden)));
    assertThat(child.status()).as(child.toString()).isEqualTo(201);
    assertThat(child.body().path("parentName").asString()).isEqualTo("2027 programme");
    String launch = child.body().path("portfolio").path("id").asString();

    var top = kofi.get("/api/v1/work/portfolios/" + programme).body();
    assertThat(top.path("projects")).hasSize(1); // its own projects
    assertThat(top.path("children")).hasSize(1);
    var roll = top.path("portfolio");
    assertThat(roll.path("visibleProjects").asInt()).isEqualTo(2); // a counted once, b, and not the hidden one
    assertThat(roll.path("hiddenProjects").asInt()).isEqualTo(1);
    assertThat(roll.path("openTasks").asInt()).isEqualTo(2);
    assertThat(roll.path("needAttention").asInt()).isEqualTo(1);
    assertThat(roll.path("childCount").asInt()).isEqualTo(1);

    // one level deep, never inside itself, and only into a programme you may change
    String other = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Other")).body().path("portfolio").path("id").asString();
    assertThat(ws.owner().patch("/api/v1/work/portfolios/" + other, Map.of("parentId", launch)).status()).isEqualTo(400);
    assertThat(ws.owner().patch("/api/v1/work/portfolios/" + programme, Map.of("parentId", other)).status()).isEqualTo(400);
    assertThat(ws.owner().patch("/api/v1/work/portfolios/" + other, Map.of("parentId", other)).status()).isEqualTo(400);
    String kofis = kofi.post("/api/v1/work/portfolios", Map.of("name", "Kofi's")).body().path("portfolio").path("id").asString();
    assertThat(kofi.patch("/api/v1/work/portfolios/" + kofis, Map.of("parentId", programme)).status()).isEqualTo(403);
    // leaving the programme, and deleting a programme frees its portfolios
    assertThat(ws.owner().patch("/api/v1/work/portfolios/" + launch, Map.of("clearParent", true)).body().path("portfolio").path("parentId").isNull()).isTrue();
    ws.owner().patch("/api/v1/work/portfolios/" + other, Map.of("parentId", programme));
    assertThat(ws.owner().delete("/api/v1/work/portfolios/" + programme).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/work/portfolios/" + other).body().path("portfolio").path("parentId").isNull()).isTrue();
  }

  @Test
  void aPortfolioNamesTheGoalsItServesAndTheGoalShowsIt() {
    var ws = signUp("pf-goals");
    String goal = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Win the market")).body().path("goal").path("id").asString();
    String old = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Old")).body().path("goal").path("id").asString();
    ws.owner().patch("/api/v1/work/goals/" + old, Map.of("archived", true));
    var made = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Growth", "goalIds", List.of(goal)));
    assertThat(made.status()).as(made.toString()).isEqualTo(201);
    assertThat(made.body().path("goals").get(0).path("title").asString()).isEqualTo("Win the market");
    String pf = made.body().path("portfolio").path("id").asString();
    assertThat(ws.owner().get("/api/v1/work/goals/" + goal).body().path("portfolios").get(0).path("name").asString()).isEqualTo("Growth");
    assertThat(ws.owner().patch("/api/v1/work/portfolios/" + pf, Map.of("goalIds", List.of(old))).status()).isEqualTo(400);
    assertThat(ws.owner().patch("/api/v1/work/portfolios/" + pf, Map.of("goalIds", List.of())).body().path("goals")).isEmpty();
    assertThat(ws.owner().get("/api/v1/work/goals/" + goal).body().path("portfolios")).isEmpty();
  }

  @Test
  void aTemplateIsEditedByItsAuthorAndKeepsAShapeThatMakesSense() {
    var ws = signUp("pf-tpledit");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "TED");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Kick off"));
    String tpl = ws.owner().post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Launch")).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Other"));

    var read = kofi.get("/api/v1/work/project-templates/" + tpl);
    assertThat(read.status()).isEqualTo(200);
    assertThat(read.body().path("canEdit").asBoolean()).isFalse();
    assertThat(read.body().path("spec").path("tasks")).hasSize(1);
    assertThat(kofi.patch("/api/v1/work/project-templates/" + tpl, Map.of("name", "Mine")).status()).isEqualTo(403);
    assertThat(ws.owner().get("/api/v1/work/project-templates/" + tpl).body().path("canEdit").asBoolean()).isTrue();

    var spec = Map.of(
        "milestones", List.of(Map.of("name", "Beta", "description", "", "offsetDays", 14)),
        "tasks", List.of(
            Map.of("title", "Design", "description", "", "priority", 2, "labels", List.of("core"), "offsetDays", 3),
            Map.of("title", "Review design", "description", "", "priority", 0, "labels", List.of(), "parent", 0)));
    var edited = ws.owner().patch("/api/v1/work/project-templates/" + tpl, Map.of("name", "Launch v2", "spec", spec));
    assertThat(edited.status()).isEqualTo(200);
    assertThat(edited.body().path("name").asString()).isEqualTo("Launch v2");
    assertThat(edited.body().path("spec").path("tasks").get(1).path("parent").asInt()).isZero();
    var summary = ws.owner().get("/api/v1/work/project-templates").body().toString();
    assertThat(summary).contains("Launch v2").doesNotContain("\"Launch\"");

    // a subtask's parent has to come earlier, priorities are 0 to 4, names stay unique, milestones need names
    var forward = Map.of("milestones", List.of(), "tasks", List.of(
        Map.of("title", "A", "description", "", "priority", 0, "labels", List.of(), "parent", 1),
        Map.of("title", "B", "description", "", "priority", 0, "labels", List.of())));
    assertThat(ws.owner().patch("/api/v1/work/project-templates/" + tpl, Map.of("spec", forward)).status()).isEqualTo(400);
    var loud = Map.of("milestones", List.of(), "tasks", List.of(Map.of("title", "A", "description", "", "priority", 5, "labels", List.of())));
    assertThat(ws.owner().patch("/api/v1/work/project-templates/" + tpl, Map.of("spec", loud)).status()).isEqualTo(400);
    var nameless = Map.of("milestones", List.of(Map.of("name", " ", "description", "")), "tasks", List.of());
    assertThat(ws.owner().patch("/api/v1/work/project-templates/" + tpl, Map.of("spec", nameless)).status()).isEqualTo(400);
    assertThat(ws.owner().patch("/api/v1/work/project-templates/" + tpl, Map.of("name", "Other")).status()).isEqualTo(409);

    // a new project starts from the edited shape
    String np = ws.owner().post("/api/v1/work/project-templates/" + tpl + "/projects", Map.of("key", "NXT", "name", "Next", "startDate", "2026-09-01")).text("id");
    assertThat(ws.owner().get("/api/v1/work/projects/" + np + "/milestones").body().get(0).path("dueDate").asString()).isEqualTo("2026-09-15");
    var tasks = ws.owner().get("/api/v1/work/projects/" + np + "/tasks").body().toString();
    assertThat(tasks).contains("Design", "Review design").doesNotContain("Kick off");
  }

  @Test
  void aRisksChangesAreKeptInItsHistoryAndTheProjectActivity() {
    var ws = signUp("pf-riskhist");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "RHS");
    String id = ws.owner().post("/api/v1/work/projects/" + p + "/risks", Map.of("title", "Vendor delay", "likelihood", 1, "impact", 2)).text("id");
    ws.owner().patch("/api/v1/work/risks/" + id, Map.of("likelihood", 3, "status", "mitigating"));
    ws.owner().patch("/api/v1/work/risks/" + id, Map.of("mitigation", "Second supplier lined up"));
    ws.owner().patch("/api/v1/work/risks/" + id, Map.of("status", "mitigating")); // nothing changes, nothing recorded

    var history = kofi.get("/api/v1/work/risks/" + id + "/history");
    assertThat(history.status()).isEqualTo(200);
    var events = history.body();
    assertThat(events).hasSize(3);
    assertThat(events.get(0).path("action").asString()).isEqualTo("risk.updated");
    assertThat(events.get(0).path("details").path("changes").get(0).path("field").asString()).isEqualTo("mitigation");
    var first = events.get(1).path("details").path("changes");
    assertThat(first.toString()).contains("\"field\":\"likelihood\"", "\"from\":1", "\"to\":3", "\"from\":\"open\"", "\"to\":\"mitigating\"");
    assertThat(events.get(2).path("action").asString()).isEqualTo("risk.created");

    var activity = ws.owner().get("/api/v1/work/projects/" + p + "/activity").body().toString();
    assertThat(activity).contains("risk.created", "risk.updated");
    ws.owner().delete("/api/v1/work/risks/" + id);
    assertThat(ws.owner().get("/api/v1/work/projects/" + p + "/activity").body().toString()).contains("risk.deleted", "Vendor delay");

    // a private project's risk history stays hidden from someone who can't open it
    String secret = project(ws.owner(), "RHX");
    makePrivate(ws.owner(), secret);
    String hidden = ws.owner().post("/api/v1/work/projects/" + secret + "/risks", Map.of("title", "Quiet", "likelihood", 1, "impact", 1)).text("id");
    assertThat(kofi.get("/api/v1/work/risks/" + hidden + "/history").status()).isEqualTo(404);
  }
}
