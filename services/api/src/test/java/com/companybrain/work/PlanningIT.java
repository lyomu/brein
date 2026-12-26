package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Estimates, time entries, timeline and critical path, workload, and goals (ADR 0021). */
class PlanningIT extends IntegrationTest {
  private static String project(Browser who, String key) {
    return who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
  }

  private static String task(Browser who, String projectId, String title) {
    return who.post("/api/v1/work/projects/" + projectId + "/tasks", Map.of("title", title)).text("id");
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void estimatesAndTimeEntriesAddUp() {
    var ws = signUp("eff-time");
    String p = project(ws.owner(), "EFF");
    String t = task(ws.owner(), p, "Write spec");
    var set = ws.owner().patch("/api/v1/work/tasks/" + t + "/schedule", Map.of("estimateMinutes", 240, "startDate", "2026-03-02"));
    assertThat(set.status()).isEqualTo(200);
    assertThat(set.body().path("estimateMinutes").asInt()).isEqualTo(240);
    assertThat(ws.owner().post("/api/v1/work/tasks/" + t + "/time", Map.of("minutes", 90, "workedOn", "2026-03-02", "note", "Draft")).status()).isEqualTo(201);
    var after = ws.owner().post("/api/v1/work/tasks/" + t + "/time", Map.of("minutes", 30, "workedOn", "2026-03-03")).body();
    assertThat(after.path("loggedMinutes").asInt()).isEqualTo(120);
    assertThat(after.path("entries")).hasSize(2);
    assertThat(ws.owner().post("/api/v1/work/tasks/" + t + "/time", Map.of("minutes", 0)).status()).isEqualTo(400);
    String entry = after.path("entries").get(0).path("id").asString();
    assertThat(ws.owner().delete("/api/v1/work/time/" + entry).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t + "/effort").body().path("entries")).hasSize(1);
  }

  @Test
  void aViewerCanReadEffortButNotChangeIt() {
    var ws = signUp("eff-view");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "VWR");
    ws.owner().put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "viewer",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    String t = task(ws.owner(), p, "Read only");
    assertThat(kofi.get("/api/v1/work/tasks/" + t + "/effort").status()).isEqualTo(200);
    assertThat(kofi.patch("/api/v1/work/tasks/" + t + "/schedule", Map.of("estimateMinutes", 60)).status()).isEqualTo(403);
    assertThat(kofi.post("/api/v1/work/tasks/" + t + "/time", Map.of("minutes", 15)).status()).isEqualTo(403);
    // private project: an outsider can't even see the effort
    String secret = project(ws.owner(), "SEC");
    ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    String hidden = task(ws.owner(), secret, "Hidden");
    assertThat(kofi.get("/api/v1/work/tasks/" + hidden + "/effort").status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/work/projects/" + secret + "/timeline").status()).isEqualTo(404);
  }

  @Test
  void theTimelineMarksTheLongestChainAsCritical() {
    var ws = signUp("eff-crit");
    String p = project(ws.owner(), "CRT");
    String a = task(ws.owner(), p, "Design");
    String b = task(ws.owner(), p, "Build");
    String c = task(ws.owner(), p, "Test");
    String side = task(ws.owner(), p, "Side quest");
    String lone = task(ws.owner(), p, "Unlinked");
    ws.owner().patch("/api/v1/work/tasks/" + a + "/schedule", Map.of("startDate", "2026-03-02"));
    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("dueDate", "2026-03-04"));
    ws.owner().patch("/api/v1/work/tasks/" + b + "/schedule", Map.of("estimateMinutes", 2400)); // 5 working days
    ws.owner().post("/api/v1/work/tasks/" + b + "/dependencies", Map.of("blockedByTaskId", a));
    ws.owner().post("/api/v1/work/tasks/" + c + "/dependencies", Map.of("blockedByTaskId", b));
    ws.owner().post("/api/v1/work/tasks/" + side + "/dependencies", Map.of("blockedByTaskId", a));
    var tl = ws.owner().get("/api/v1/work/projects/" + p + "/timeline").body();
    assertThat(tl.path("edges")).hasSize(3);
    var critical = new java.util.HashSet<String>();
    for (var t : tl.path("tasks")) if (t.path("critical").asBoolean()) critical.add(t.path("id").asString());
    assertThat(critical).containsExactlyInAnyOrder(a, b, c);
    assertThat(critical).doesNotContain(side, lone);
    assertThat(tl.path("criticalDays").asInt()).isEqualTo(3 + 5 + 1);
    // finishing a task takes it off the path
    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("status", "done"));
    var again = ws.owner().get("/api/v1/work/projects/" + p + "/timeline").body();
    for (var t : again.path("tasks")) if (t.path("id").asString().equals(a)) assertThat(t.path("critical").asBoolean()).isFalse();
  }

  @Test
  void workloadFlagsAnOverloadedPersonAndHidesPrivateWork() {
    var ws = signUp("eff-load");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "LOD");
    LocalDate monday = LocalDate.now().with(DayOfWeek.MONDAY).plusWeeks(1);
    String me = membershipOf(ws.owner());
    for (int i = 0; i < 3; i++) {
      var t = new HashMap<String, Object>(Map.of("title", "Big " + i, "assigneeId", me, "dueDate", monday.plusDays(i).toString()));
      String id = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", t).text("id");
      ws.owner().patch("/api/v1/work/tasks/" + id + "/schedule", Map.of("estimateMinutes", 1000)); // 3000 > 2400
    }
    var weeks = ws.owner().get("/api/v1/work/workload?from=" + monday + "&weeks=2").body();
    var people = weeks.get(0).path("people");
    assertThat(people).hasSize(1);
    assertThat(people.get(0).path("estimatedMinutes").asInt()).isEqualTo(3000);
    assertThat(people.get(0).path("overloaded").asBoolean()).isTrue();
    assertThat(weeks.get(1).path("people")).isEmpty();
    // a private project's load doesn't show to someone who can't open it
    String secret = project(ws.owner(), "PRV");
    ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", me, "relation", "owner"))));
    String hidden = ws.owner().post("/api/v1/work/projects/" + secret + "/tasks", Map.of("title", "Private", "assigneeId", me, "dueDate", monday.toString())).text("id");
    ws.owner().patch("/api/v1/work/tasks/" + hidden + "/schedule", Map.of("estimateMinutes", 500));
    int asKofi = kofi.get("/api/v1/work/workload?from=" + monday + "&weeks=1").body().get(0).path("people").get(0).path("estimatedMinutes").asInt();
    assertThat(asKofi).isEqualTo(3000);
    assertThat(ws.owner().get("/api/v1/work/workload?from=" + monday + "&weeks=1").body().get(0).path("people").get(0).path("estimatedMinutes").asInt()).isEqualTo(3500);
  }

  @Test
  void goalProgressComesFromLinkedWorkUnlessOverridden() {
    var ws = signUp("goals");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "GLS");
    String t1 = task(ws.owner(), p, "One");
    task(ws.owner(), p, "Two");
    var goal = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Grow revenue"));
    assertThat(goal.status()).isEqualTo(201);
    String goalId = goal.body().path("goal").path("id").asString();
    var withKr = ws.owner().post("/api/v1/work/goals/" + goalId + "/key-results", Map.of("title", "Ship launch")).body();
    String kr = withKr.path("keyResults").get(0).path("id").asString();
    ws.owner().post("/api/v1/work/key-results/" + kr + "/links", Map.of("type", "project", "id", p));
    assertThat(ws.owner().get("/api/v1/work/goals/" + goalId).body().path("goal").path("progress").asInt()).isZero();
    ws.owner().patch("/api/v1/work/tasks/" + t1, Map.of("status", "done"));
    var half = ws.owner().get("/api/v1/work/goals/" + goalId).body();
    assertThat(half.path("keyResults").get(0).path("progress").asInt()).isEqualTo(50);
    assertThat(half.path("goal").path("progress").asInt()).isEqualTo(50);
    // manual override wins, then clearing it brings the calculation back
    var forced = ws.owner().patch("/api/v1/work/goals/" + goalId, Map.of("manualProgress", 80)).body();
    assertThat(forced.path("goal").path("progress").asInt()).isEqualTo(80);
    assertThat(forced.path("goal").path("overridden").asBoolean()).isTrue();
    var back = ws.owner().patch("/api/v1/work/goals/" + goalId, Map.of("clearManual", true)).body();
    assertThat(back.path("goal").path("progress").asInt()).isEqualTo(50);
    // a child goal joins the average
    var child = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Hire", "parentId", goalId));
    assertThat(child.status()).isEqualTo(201);
    assertThat(ws.owner().get("/api/v1/work/goals/" + goalId).body().path("goal").path("progress").asInt()).isEqualTo(25); // (50 + 0) / 2
    // other members read the tree but can't edit someone else's goal
    assertThat(kofi.get("/api/v1/work/goals").body()).hasSize(2);
    assertThat(kofi.patch("/api/v1/work/goals/" + goalId, Map.of("title", "Mine now")).status()).isEqualTo(403);
    assertThat(kofi.post("/api/v1/work/goals", Map.of("level", "company", "title", "Nope")).status()).isEqualTo(403);
  }

  @Test
  void deletingAGoalMovesItsSubGoalsUpEvenArchivedOnes() {
    var owner = signUp("goals-del").owner();
    String top = owner.post("/api/v1/work/goals", Map.of("level", "company", "title", "Top")).body().path("goal").path("id").asString();
    String middle = owner.post("/api/v1/work/goals", Map.of("level", "company", "title", "Middle", "parentId", top)).body().path("goal").path("id").asString();
    String open = owner.post("/api/v1/work/goals", Map.of("level", "company", "title", "Open", "parentId", middle)).body().path("goal").path("id").asString();
    String archived = owner.post("/api/v1/work/goals", Map.of("level", "company", "title", "Old", "parentId", middle)).body().path("goal").path("id").asString();
    owner.patch("/api/v1/work/goals/" + archived, Map.of("archived", true));

    assertThat(owner.delete("/api/v1/work/goals/" + middle).status()).isEqualTo(204);
    var all = owner.get("/api/v1/work/goals?includeArchived=true").body();
    var parents = new HashMap<String, String>();
    for (var g : all) parents.put(g.path("id").asString(), g.path("parentId").isString() ? g.path("parentId").asString() : null);
    assertThat(parents).doesNotContainKey(middle);
    assertThat(parents.get(open)).isEqualTo(top);
    assertThat(parents.get(archived)).isEqualTo(top);
  }

  @Test
  void projectsServingAGoalShowOnItWithoutCountingAndPrivateOnesStayNameless() {
    var ws = signUp("goals-init");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String goal = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Win customers")).body().path("goal").path("id").asString();
    var open = ws.owner().post("/api/v1/work/projects", Map.of("key", "OPN", "name", "Open launch", "goalIds", List.of(goal)));
    assertThat(open.status()).as(open.toString()).isIn(200, 201);
    String secret = ws.owner().post("/api/v1/work/projects", Map.of("key", "SEC", "name", "Secret deal", "goalIds", List.of(goal))).text("id");
    ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    task(ws.owner(), open.text("id"), "Done already");

    var mine = ws.owner().get("/api/v1/work/goals/" + goal).body();
    assertThat(mine.path("projects")).hasSize(2);
    assertThat(mine.path("goal").path("progress").asInt()).isZero(); // initiatives don't count
    var seen = kofi.get("/api/v1/work/goals/" + goal).body().path("projects");
    var names = new java.util.ArrayList<String>();
    for (var p : seen) names.add(p.path("visible").asBoolean() ? p.path("name").asString() : "private:" + p.path("name").isNull());
    assertThat(names).containsExactlyInAnyOrder("Open launch", "private:true");
  }

  @Test
  void aKeyResultCanBeMeasuredByANumberUpOrDown() {
    var owner = signUp("goals-metric").owner();
    String goal = owner.post("/api/v1/work/goals", Map.of("level", "company", "title", "Grow")).body().path("goal").path("id").asString();
    var made = owner.post("/api/v1/work/goals/" + goal + "/key-results",
        Map.of("title", "Paying customers", "kind", "metric", "startValue", 0, "targetValue", 50, "currentValue", 10, "unit", "customers"));
    assertThat(made.status()).as(made.toString()).isEqualTo(201);
    var kr = made.body().path("keyResults").get(0);
    assertThat(kr.path("kind").asString()).isEqualTo("metric");
    assertThat(kr.path("progress").asInt()).isEqualTo(20);
    assertThat(kr.path("unit").asString()).isEqualTo("customers");
    String id = kr.path("id").asString();
    assertThat(owner.patch("/api/v1/work/key-results/" + id, Map.of("currentValue", 25)).body().path("keyResults").get(0).path("progress").asInt()).isEqualTo(50);
    assertThat(owner.patch("/api/v1/work/key-results/" + id, Map.of("currentValue", 80)).body().path("keyResults").get(0).path("progress").asInt()).isEqualTo(100); // capped
    // a number to bring down: 800 ms to 500 ms, now at 650
    var down = owner.post("/api/v1/work/goals/" + goal + "/key-results",
        Map.of("title", "p95 latency", "kind", "metric", "startValue", 800, "targetValue", 500, "currentValue", 650, "unit", "ms")).body();
    assertThat(down.path("keyResults").get(1).path("progress").asInt()).isEqualTo(50);
    assertThat(down.path("goal").path("progress").asInt()).isEqualTo(75); // (100 + 50) / 2
    // no first figure yet: nothing measured, 0
    var fresh = owner.post("/api/v1/work/goals/" + goal + "/key-results", Map.of("title", "NPS", "kind", "metric", "startValue", 20, "targetValue", 40)).body();
    assertThat(fresh.path("keyResults").get(2).path("progress").asInt()).isZero();
    // back to linked work: the numbers go
    var plain = owner.patch("/api/v1/work/key-results/" + id, Map.of("kind", "percent")).body().path("keyResults").get(0);
    assertThat(plain.path("kind").asString()).isEqualTo("percent");
    assertThat(plain.path("targetValue").isNull() || plain.path("targetValue").isMissingNode()).isTrue();
    // shapes that make no sense are refused
    assertThat(owner.post("/api/v1/work/goals/" + goal + "/key-results", Map.of("title", "x", "kind", "metric", "startValue", 1)).status()).isEqualTo(400);
    assertThat(owner.post("/api/v1/work/goals/" + goal + "/key-results", Map.of("title", "x", "kind", "metric", "startValue", 5, "targetValue", 5)).status()).isEqualTo(400);
    assertThat(owner.post("/api/v1/work/goals/" + goal + "/key-results", Map.of("title", "x", "kind", "dice")).status()).isEqualTo(400);
  }

  @Test
  void personalGoalsBelongToThePersonWhoSetsThem() {
    var ws = signUp("goals-mine");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zainab = invite(ws, "zainab@" + ws.slug() + ".example.com", "member", null);
    var mine = kofi.post("/api/v1/work/goals", Map.of("level", "individual", "title", "Learn Elixir"));
    assertThat(mine.status()).as(mine.toString()).isEqualTo(201);
    assertThat(mine.body().path("goal").path("level").asString()).isEqualTo("individual");
    assertThat(mine.body().path("goal").path("ownerId").asString()).isEqualTo(membershipOf(kofi));
    // not for someone else, unless you manage the organisation
    assertThat(kofi.post("/api/v1/work/goals", Map.of("level", "individual", "title", "Yours", "ownerId", membershipOf(zainab))).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/work/goals", Map.of("level", "individual", "title", "Onboard", "ownerId", membershipOf(zainab))).status()).isEqualTo(201);
    // everyone reads them; only the owner changes one
    var seen = zainab.get("/api/v1/work/goals").body();
    var titles = new java.util.ArrayList<String>();
    for (var g : seen) titles.add(g.path("title").asString());
    assertThat(titles).contains("Learn Elixir", "Onboard");
    String id = mine.body().path("goal").path("id").asString();
    assertThat(zainab.patch("/api/v1/work/goals/" + id, Map.of("title", "Mine")).status()).isEqualTo(403);
    assertThat(kofi.patch("/api/v1/work/goals/" + id, Map.of("ownerId", membershipOf(zainab))).status()).isEqualTo(403);
  }

  @Test
  void checkInsAndChangesMakeAGoalsHistoryWithPrivateWorkNameless() {
    var ws = signUp("goals-history");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zainab = invite(ws, "zainab@" + ws.slug() + ".example.com", "member", null);
    String goal = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Launch v2", "ownerId", membershipOf(kofi)))
        .body().path("goal").path("id").asString();
    String kr = ws.owner().post("/api/v1/work/goals/" + goal + "/key-results", Map.of("title", "Ship")).body().path("keyResults").get(0).path("id").asString();
    String secret = project(ws.owner(), "HID");
    ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    ws.owner().post("/api/v1/work/key-results/" + kr + "/links", Map.of("type", "project", "id", secret));
    ws.owner().patch("/api/v1/work/goals/" + goal, Map.of("title", "Launch v2 to everyone", "manualProgress", 30));

    // a manager checks in at risk: kofi owns the goal, so he hears about it
    var posted = ws.owner().post("/api/v1/work/goals/" + goal + "/updates", Map.of("health", "at_risk", "body", "Payments slipped a week."));
    assertThat(posted.status()).as(posted.toString()).isEqualTo(201);
    assertThat(posted.body().path("progress").asInt()).isEqualTo(30);
    assertThat(kofi.get("/api/v1/notifications").body().toString()).contains("Launch v2 to everyone is at risk");
    // the owner's own check-in tells nobody; someone who can't edit the goal can't post one
    assertThat(kofi.post("/api/v1/work/goals/" + goal + "/updates", Map.of("health", "on_track")).status()).isEqualTo(201);
    assertThat(zainab.post("/api/v1/work/goals/" + goal + "/updates", Map.of("health", "on_track")).status()).isEqualTo(403);
    assertThat(kofi.post("/api/v1/work/goals/" + goal + "/updates", Map.of("health", "fine")).status()).isEqualTo(400);

    var summary = zainab.get("/api/v1/work/goals").body().get(0);
    assertThat(summary.path("health").asString()).isEqualTo("on_track");
    assertThat(summary.path("lastUpdateAt").isNull()).isFalse();

    var history = zainab.get("/api/v1/work/goals/" + goal + "/activity").body();
    var actions = new java.util.ArrayList<String>();
    for (var e : history) actions.add(e.path("action").asString());
    assertThat(actions).startsWith("goal.checked_in", "goal.checked_in");
    assertThat(actions).contains("goal.created", "goal.key_result_added", "goal.linked", "goal.updated", "goal.progress_set");
    for (var e : history) {
      if (e.path("action").asString().equals("goal.linked")) {
        assertThat(e.path("details").path("label").asString()).isEqualTo("Private work"); // zainab can't open the project
        assertThat(e.path("details").has("id")).isFalse();
      }
    }
    for (var e : ws.owner().get("/api/v1/work/goals/" + goal + "/activity").body()) {
      if (e.path("action").asString().equals("goal.linked")) assertThat(e.path("details").path("label").asString()).isEqualTo("Project HID");
    }
  }

  @Test
  void linkedPrivateWorkShowsNoNameAndCannotBeLinkedWithoutAccess() {
    var ws = signUp("goals-priv");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String secret = project(ws.owner(), "SCR");
    ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    String goalId = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Secret goal")).body().path("goal").path("id").asString();
    String kr = ws.owner().post("/api/v1/work/goals/" + goalId + "/key-results", Map.of("title", "KR")).body().path("keyResults").get(0).path("id").asString();
    assertThat(ws.owner().post("/api/v1/work/key-results/" + kr + "/links", Map.of("type", "project", "id", secret)).status()).isEqualTo(200);
    var seen = kofi.get("/api/v1/work/goals/" + goalId).body().path("keyResults").get(0).path("links").get(0);
    assertThat(seen.path("visible").asBoolean()).isFalse();
    assertThat(seen.path("label").isNull() || seen.path("label").isMissingNode()).isTrue();
    // kofi can't link what he can't open (and isn't the owner anyway)
    assertThat(kofi.post("/api/v1/work/key-results/" + kr + "/links", Map.of("type", "project", "id", secret)).status()).isIn(403, 404);
  }

  @Test
  void aGoalCanMoveToATeamAnotherOwnerAndOtherDates() {
    var ws = signUp("goals-edit");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String dept = ws.owner().post("/api/v1/departments", Map.of("name", "Engineering")).text("id");
    String team = ws.owner().post("/api/v1/teams", Map.of("name", "Platform", "departmentId", dept)).text("id");
    String kofiId = membershipOf(kofi);
    var made = ws.owner().post("/api/v1/work/goals", Map.of("level", "company", "title", "Faster releases", "ownerId", kofiId,
        "periodStart", "2027-01-01", "periodEnd", "2027-03-31"));
    assertThat(made.status()).isEqualTo(201);
    assertThat(made.body().path("goal").path("ownerId").asString()).isEqualTo(kofiId);
    String goal = made.body().path("goal").path("id").asString();
    // its owner edits it, but only a manager may make a goal the company's
    assertThat(kofi.patch("/api/v1/work/goals/" + goal, Map.of("title", "Faster, safer releases")).status()).isEqualTo(200);
    var moved = kofi.patch("/api/v1/work/goals/" + goal, Map.of("level", "team", "teamId", team, "clearPeriodStart", true));
    assertThat(moved.status()).as(moved.toString()).isEqualTo(200);
    assertThat(moved.body().path("goal").path("teamId").asString()).isEqualTo(team);
    assertThat(moved.body().path("goal").path("periodStart").isNull() || moved.body().path("goal").path("periodStart").isMissingNode()).isTrue();
    assertThat(kofi.patch("/api/v1/work/goals/" + goal, Map.of("level", "company")).status()).isEqualTo(403);
    assertThat(kofi.patch("/api/v1/work/goals/" + goal, Map.of("periodStart", "2027-04-01")).status()).isEqualTo(400);
    assertThat(kofi.patch("/api/v1/work/goals/" + goal, Map.of("ownerId", java.util.UUID.randomUUID())).status()).isEqualTo(404);
  }
}
