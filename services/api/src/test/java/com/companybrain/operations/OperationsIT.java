package com.companybrain.operations;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Service desk, lifecycle, assets, licences, budgets and expenses (ADR 0023). */
class OperationsIT extends IntegrationTest {
  private static final String OPS = "/api/v1/operations";
  @Autowired OperationsReminders reminders;

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static Map<String, Object> form(String name, boolean published, Integer sla) {
    var m = new java.util.HashMap<String, Object>();
    m.put("name", name);
    m.put("category", "it");
    m.put("fields", List.of(Map.of("key", "what", "label", "What do you need?", "type", "text", "required", true, "options", List.of()),
        Map.of("key", "urgency", "label", "Urgency", "type", "select", "required", false, "options", List.of("low", "high"))));
    m.put("published", published);
    if (sla != null) m.put("slaHours", sla);
    return m;
  }

  @Test
  void aRequestFollowsItsFormAndOnlyHandlersWorkTheQueue() {
    var ws = signUp("desk");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post(OPS + "/forms", form("Laptop", true, 24)).status()).isEqualTo(403);
    String formId = ws.owner().post(OPS + "/forms", form("Laptop request", true, 24)).text("id");
    ws.owner().post(OPS + "/forms", form("Draft form", false, null));
    assertThat(kofi.get(OPS + "/forms").body()).hasSize(1); // drafts hidden from members
    assertThat(kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("urgency", "low"))).status()).isEqualTo(400); // required field
    assertThat(kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "New laptop", "urgency", "extreme"))).status()).isEqualTo(400);
    var made = kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "New laptop", "urgency", "high")));
    assertThat(made.status()).isEqualTo(201);
    String id = made.text("id");
    assertThat(made.text("title")).isEqualTo("Laptop request: New laptop");
    assertThat(kofi.get(OPS + "/requests/mine").body()).hasSize(1);
    assertThat(zed.get(OPS + "/requests/" + id).status()).isEqualTo(404); // not theirs, not a handler
    assertThat(zed.get(OPS + "/requests/queue").body()).isEmpty();
    assertThat(kofi.patch(OPS + "/requests/" + id, Map.of("status", "resolved")).status()).isEqualTo(403);
    assertThat(ws.owner().get(OPS + "/requests/queue").body()).hasSize(1);
    var working = ws.owner().patch(OPS + "/requests/" + id, Map.of("status", "in_progress", "assigneeId", membershipOf(ws.owner())));
    assertThat(working.status()).isEqualTo(200);
    assertThat(kofi.post(OPS + "/requests/" + id + "/comments", Map.of("body", "Any news?")).status()).isEqualTo(201);
    assertThat(ws.owner().post(OPS + "/requests/" + id + "/comments", Map.of("body", "On it")).body()).hasSize(2);
    ws.owner().patch(OPS + "/requests/" + id, Map.of("status", "resolved"));
    assertThat(kofi.get(OPS + "/requests/" + id).body().path("status").asString()).isEqualTo("resolved");
  }

  @Test
  void overdueRequestsAreEscalatedOnce() throws Exception {
    var ws = signUp("desk-sla");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String formId = ws.owner().post(OPS + "/forms", form("Fast", true, 1)).text("id");
    String id = kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "Now"))).text("id");
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.execute("update requests set due_at = now() - interval '2 hours' where id = '" + id + "'");
    }
    var q = ws.owner().get(OPS + "/requests/queue").body();
    assertThat(q.get(0).path("overdue").asBoolean()).isTrue();
    assertThat(q.get(0).path("escalated").asBoolean()).isTrue();
  }

  @Test
  void leaveBalancesAndManagerApproval() {
    var ws = signUp("leave");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 5)).status()).isEqualTo(403);
    ws.owner().post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 5));
    String type = ws.owner().get(OPS + "/leave/types").body().get(0).path("id").asString();
    LocalDate monday = LocalDate.now().plusYears(0).withMonth(12).withDayOfMonth(1);
    monday = monday.with(DayOfWeek.MONDAY);
    if (monday.getYear() != LocalDate.now().getYear()) monday = monday.minusWeeks(1);
    var req = kofi.post(OPS + "/leave", Map.of("typeId", type, "from", monday.toString(), "to", monday.plusDays(2).toString(), "reason", "Rest"));
    assertThat(req.status()).isEqualTo(201);
    assertThat(req.body().path("days").asInt()).isEqualTo(3);
    assertThat(kofi.post(OPS + "/leave/" + req.text("id") + "/decision", Map.of("approve", true)).status()).isEqualTo(403); // own leave
    assertThat(ws.owner().post(OPS + "/leave/" + req.text("id") + "/decision", Map.of("approve", true)).body().path("status").asString()).isEqualTo("approved");
    assertThat(kofi.get(OPS + "/leave/balances").body().get(0).path("remaining").asInt()).isEqualTo(2);
    var tooMuch = kofi.post(OPS + "/leave", Map.of("typeId", type, "from", monday.plusWeeks(1).toString(), "to", monday.plusWeeks(1).plusDays(4).toString()));
    assertThat(tooMuch.status()).isEqualTo(409);
    assertThat(kofi.post(OPS + "/leave", Map.of("typeId", type, "from", monday.plusDays(5).toString(), "to", monday.plusDays(6).toString())).status()).isEqualTo(400); // weekend only
  }

  @Test
  void onboardingChecklistAssignsStepsAndFinishes() {
    var ws = signUp("onboard");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post(OPS + "/lifecycle", Map.of("personId", membershipOf(kofi), "kind", "onboarding")).status()).isEqualTo(403);
    var p = ws.owner().post(OPS + "/lifecycle", Map.of("personId", membershipOf(kofi), "kind", "onboarding"));
    assertThat(p.status()).isEqualTo(201);
    assertThat(p.body().path("items")).hasSize(4);
    assertThat(kofi.get(OPS + "/lifecycle").body()).hasSize(1);
    for (var item : p.body().path("items")) {
      var tick = ws.owner().put(OPS + "/lifecycle/items/" + item.path("id").asString(), Map.of("done", true));
      assertThat(tick.status()).isEqualTo(200);
    }
    assertThat(ws.owner().get(OPS + "/lifecycle").body().get(0).path("status").asString()).isEqualTo("done");
  }

  @Test
  void reviewsAreVisibleToTheReviewerAndToTheSubjectOnlyOnceSubmitted() throws Exception {
    var ws = signUp("review");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String owner = membershipOf(ws.owner());
    String kofiId = membershipOf(kofi);
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.execute("insert into employee_profiles (id, tenant_id, membership_id, manager_membership_id) select gen_random_uuid(), m.tenant_id, m.id, '" + owner + "' from memberships m where m.id = '" + kofiId + "' on conflict (membership_id) do update set manager_membership_id = excluded.manager_membership_id");
    }
    assertThat(ws.owner().post(OPS + "/reviews/cycles", Map.of("name", "H1", "startsOn", "2026-01-01", "endsOn", "2026-06-30")).status()).isEqualTo(201);
    var reviews = ws.owner().get(OPS + "/reviews").body();
    assertThat(reviews).hasSize(1);
    String id = reviews.get(0).path("id").asString();
    assertThat(kofi.get(OPS + "/reviews").body()).isEmpty(); // not submitted yet
    assertThat(kofi.post(OPS + "/reviews/" + id, Map.of("rating", 5)).status()).isEqualTo(404); // only the reviewer
    assertThat(ws.owner().post(OPS + "/reviews/" + id, Map.of("rating", 9)).status()).isEqualTo(400);
    ws.owner().post(OPS + "/reviews/" + id, Map.of("rating", 4, "notes", "Strong half"));
    assertThat(kofi.get(OPS + "/reviews").body().get(0).path("rating").asInt()).isEqualTo(4);
    // one-to-ones belong to the two people only
    var oo = ws.owner().post(OPS + "/one-on-ones", Map.of("reportId", kofiId, "agenda", "Growth"));
    assertThat(oo.status()).isEqualTo(201);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    assertThat(zed.get(OPS + "/one-on-ones").body()).isEmpty();
    assertThat(zed.patch(OPS + "/one-on-ones/" + oo.text("id"), Map.of("notes", "snoop")).status()).isEqualTo(404);
    assertThat(kofi.patch(OPS + "/one-on-ones/" + oo.text("id"), Map.of("notes", "Thanks")).body().path("notes").asString()).isEqualTo("Thanks");
    assertThat(kofi.post(OPS + "/one-on-ones", Map.of("reportId", owner)).status()).isEqualTo(403); // not their report
  }

  @Test
  void assetsLicencesAndExpensesRespectRoles() {
    var ws = signUp("fin");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post(OPS + "/assets", Map.of("name", "Laptop", "tag", "A-1")).status()).isEqualTo(403);
    var assets = ws.owner().post(OPS + "/assets", Map.of("name", "Laptop", "tag", "A-1", "costCents", 120000)).body();
    assertThat(ws.owner().post(OPS + "/assets", Map.of("name", "Other", "tag", "a-1")).status()).isEqualTo(409);
    ws.owner().put(OPS + "/assets/" + assets.get(0).path("id").asString(), Map.of("personId", membershipOf(kofi)));
    assertThat(kofi.get(OPS + "/assets").body()).hasSize(1); // their own
    assertThat(zed.get(OPS + "/assets").body()).isEmpty();
    // seats
    var lic = ws.owner().post(OPS + "/licences", Map.of("name", "Design tool", "seats", 1)).body().get(0).path("id").asString();
    assertThat(ws.owner().post(OPS + "/licences/" + lic + "/seats", Map.of("personId", membershipOf(kofi))).status()).isEqualTo(200);
    assertThat(ws.owner().post(OPS + "/licences/" + lic + "/seats", Map.of("personId", membershipOf(zed))).status()).isEqualTo(409);
    assertThat(kofi.get(OPS + "/licences").body()).hasSize(1);
    assertThat(zed.get(OPS + "/licences").body()).isEmpty();
    // budgets and expenses: kofi owns a small budget
    ws.owner().post(OPS + "/budgets", Map.of("name", "Team lunch", "year", 2026, "amountCents", 10000, "ownerId", membershipOf(kofi)));
    String budget = zed.get(OPS + "/budgets").body().get(0).path("id").asString();
    var small = zed.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 4000, "category", "Food"));
    assertThat(small.status()).isEqualTo(201);
    assertThat(zed.post(OPS + "/expenses/" + small.text("id") + "/decision", Map.of("approve", true)).status()).isEqualTo(403); // own
    assertThat(kofi.post(OPS + "/expenses/" + small.text("id") + "/decision", Map.of("approve", true)).body().path("status").asString()).isEqualTo("approved");
    var big = zed.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 9000, "category", "Food")).body();
    assertThat(big.path("overBudget").asBoolean()).isTrue();
    assertThat(kofi.post(OPS + "/expenses/" + big.path("id").asString() + "/decision", Map.of("approve", true)).status()).isEqualTo(403); // needs a manager
    assertThat(ws.owner().post(OPS + "/expenses/" + big.path("id").asString() + "/decision", Map.of("approve", true)).status()).isEqualTo(200);
    assertThat(ws.owner().post(OPS + "/expenses/" + small.text("id") + "/paid", Map.of()).body().path("status").asString()).isEqualTo("paid");
    assertThat(zed.get(OPS + "/expenses").body()).hasSize(2);
    assertThat(kofi.post(OPS + "/expenses", Map.of("amountCents", 0, "category", "x")).status()).isEqualTo(400);
  }

  @Test
  void aServiceRequestCanTriggerAWorkflow() {
    var ws = signUp("desk-flow");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String formId = ws.owner().post(OPS + "/forms", form("Access", true, null)).text("id");
    String rule = ws.owner().post("/api/v1/automation/rules", Map.of("name", "Tell the owner", "trigger", "request.created",
        "conditions", List.of(Map.of("field", "category", "op", "eq", "value", "it")),
        "actions", List.of(Map.of("type", "notify", "membershipId", membershipOf(ws.owner()), "message", "New request: {{title}}")))).text("id");
    kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "VPN")));
    assertThat(ws.owner().get("/api/v1/automation/runs?ruleId=" + rule).body().toString()).contains("Notified");
  }

  private static List<String> told(Browser who, String type) {
    return who.get("/api/v1/notifications").body().path("items").valueStream().filter(n -> n.path("type").asString().equals(type)).map(n -> n.path("title").asString()).toList();
  }

  @Test
  void anAssetKeepsItsHistoryAndMaintenance() {
    var ws = signUp("care");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String id = ws.owner().post(OPS + "/assets", Map.of("name", "Van", "tag", "V-1", "category", "vehicle")).body().get(0).path("id").asString();
    ws.owner().put(OPS + "/assets/" + id, Map.of("personId", membershipOf(kofi)));
    assertThat(kofi.get(OPS + "/assets/" + id).status()).isEqualTo(200); // its holder can read it
    assertThat(zed.get(OPS + "/assets/" + id).status()).isEqualTo(404);
    var change = Map.of("name", "Delivery van", "tag", "V-1", "category", "vehicle", "warrantyUntil", LocalDate.now().plusDays(5).toString(), "notes", "Blue");
    assertThat(kofi.put(OPS + "/assets/" + id + "/details", change).status()).isEqualTo(403);
    assertThat(ws.owner().put(OPS + "/assets/" + id + "/details", change).text("name")).isEqualTo("Delivery van");

    String care = OPS + "/assets/" + id + "/maintenance";
    assertThat(kofi.post(care, Map.of("title", "Service", "dueOn", LocalDate.now().toString())).status()).isEqualTo(403);
    var planned = ws.owner().post(care, Map.of("title", "Service", "dueOn", LocalDate.now().plusDays(3).toString(), "everyMonths", 6)).body();
    String item = planned.path("maintenance").get(0).path("id").asString();
    var after = ws.owner().post(care + "/" + item + "/done", Map.of("doneOn", "2031-01-31", "costCents", 25000)).body();
    assertThat(after.path("maintenance")).hasSize(2);
    assertThat(after.path("maintenance").get(0).path("dueOn").asString()).isEqualTo("2031-07-31"); // the next one is planned
    assertThat(after.path("asset").path("nextMaintenance").asString()).isEqualTo("2031-07-31");
    assertThat(ws.owner().post(care + "/" + item + "/done", Map.of()).status()).isEqualTo(409);

    ws.owner().put(OPS + "/assets/" + id, Map.of("status", "repair"));
    var kinds = ws.owner().get(OPS + "/assets/" + id).body().path("history").valueStream().map(e -> e.path("kind").asString()).toList();
    assertThat(kinds).containsExactlyInAnyOrder("added", "assigned", "edited", "maintenance", "returned", "status");
    assertThat(kofi.get(OPS + "/assets/" + id).status()).isEqualTo(404); // no longer theirs
  }

  @Test
  void licencesAndMaintenanceAreRemindedOnceAndSeatsInUseAreKept() {
    var ws = signUp("renew");
    UUID tenant = UUID.fromString(ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
    String licence = ws.owner().post(OPS + "/licences", Map.of("name", "Figma", "seats", 2, "renewsOn", LocalDate.now().plusDays(10).toString())).body().get(0).path("id").asString();
    ws.owner().post(OPS + "/licences/" + licence + "/seats", Map.of("personId", membershipOf(ws.owner())));
    assertThat(ws.owner().get(OPS + "/licences/" + licence + "/seats").body()).hasSize(1);
    assertThat(ws.owner().put(OPS + "/licences/" + licence, Map.of("name", "Figma", "seats", 0)).status()).isEqualTo(400);
    assertThat(ws.owner().put(OPS + "/licences/" + licence, Map.of("name", "Figma", "seats", 1, "renewsOn", LocalDate.now().plusDays(12).toString(), "notes", "Design team")).body().get(0).path("notes").asString()).isEqualTo("Design team");
    String asset = ws.owner().post(OPS + "/assets", Map.of("name", "Printer", "tag", "P-1")).body().get(0).path("id").asString();
    ws.owner().post(OPS + "/assets/" + asset + "/maintenance", Map.of("title", "Clean the rollers", "dueOn", LocalDate.now().plusDays(2).toString()));
    for (int i = 0; i < 2; i++) {
      TenantContext.callAs(tenant, () -> {
        reminders.run();
        return null;
      });
    }
    assertThat(told(ws.owner(), "reminder.due")).hasSize(2).anyMatch(t -> t.startsWith("Figma renews")).anyMatch(t -> t.startsWith("Clean the rollers"));
  }

  @Test
  void aBudgetWarnsItsOwnerAt80PercentAndAgainWhenSpent() {
    var ws = signUp("alerts");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String budget = ws.owner().post(OPS + "/budgets", Map.of("name", "Travel", "year", 2031, "amountCents", 10000, "ownerId", membershipOf(zed))).body().get(0).path("id").asString();
    for (int cents : new int[] {8000, 500, 1500}) {
      String e = kofi.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", cents, "category", "Trains", "description", "=cmd")).text("id");
      assertThat(ws.owner().post(OPS + "/expenses/" + e + "/decision", Map.of("approve", true, "note", "Fine")).status()).isEqualTo(200);
    }
    assertThat(told(zed, "budget.alert")).containsExactlyInAnyOrder("Travel is 80% spent", "Travel is fully spent");
    assertThat(kofi.put(OPS + "/budgets/" + budget, Map.of("name", "Mine", "year", 2031, "amountCents", 1, "ownerId", membershipOf(kofi))).status()).isEqualTo(403);
    assertThat(ws.owner().put(OPS + "/budgets/" + budget, Map.of("name", "Travel", "year", 2031, "amountCents", 50000, "ownerId", membershipOf(zed))).body().get(0).path("remainingCents").asLong()).isEqualTo(40000);

    assertThat(kofi.get(OPS + "/expenses/export").status()).isEqualTo(403);
    assertThat(ws.owner().getForText(OPS + "/expenses/export").text()).contains("\"'=cmd\"").contains("80.00");

    // A receipt: the person claiming adds it until it is decided, and nobody unrelated sees it.
    String open = kofi.post(OPS + "/expenses", Map.of("amountCents", 100, "category", "Taxi")).text("id");
    String on = "/api/v1/files/on/expense/" + open;
    assertThat(kofi.post(on + "?name=receipt.png", new byte[] {1, 2, 3}).status()).isEqualTo(201);
    assertThat(zed.get(on).status()).isEqualTo(404);
    ws.owner().post(OPS + "/expenses/" + open + "/decision", Map.of("approve", true));
    assertThat(kofi.post(on + "?name=late.png", new byte[] {1}).status()).isEqualTo(403);
  }

  @Test
  void requestsHavePrioritiesAndAReport() {
    var ws = signUp("prio");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String form = ws.owner().post(OPS + "/forms", form("Laptop", true, 24)).text("id");
    kofi.post(OPS + "/forms/" + form + "/submit", Map.of("data", Map.of("what", "Mouse")));
    var urgent = kofi.post(OPS + "/forms/" + form + "/submit", Map.of("data", Map.of("what", "Screen"), "priority", "urgent"));
    assertThat(urgent.text("priority")).isEqualTo("urgent");
    assertThat(kofi.post(OPS + "/forms/" + form + "/submit", Map.of("data", Map.of("what", "x"), "priority", "now")).status()).isEqualTo(400);
    assertThat(ws.owner().get(OPS + "/requests/queue").body().get(0).path("id").asString()).isEqualTo(urgent.text("id")); // urgent first
    String id = urgent.text("id");
    ws.owner().patch(OPS + "/requests/" + id, Map.of("assigneeId", membershipOf(ws.owner()), "priority", "high"));
    var free = ws.owner().patch(OPS + "/requests/" + id, Map.of("unassign", true)).body();
    assertThat(free.path("assigneeId").isNull()).isTrue();
    assertThat(free.path("priority").asString()).isEqualTo("high");
    ws.owner().patch(OPS + "/requests/" + id, Map.of("status", "resolved"));
    assertThat(kofi.get(OPS + "/requests/report").status()).isEqualTo(403);
    var report = ws.owner().get(OPS + "/requests/report?days=7").body();
    assertThat(report.path("opened").asInt()).isEqualTo(2);
    assertThat(report.path("finished").asInt()).isEqualTo(1);
    assertThat(report.path("openNow").asInt()).isEqualTo(1);
    assertThat(report.path("withinDeadlinePercent").asInt()).isEqualTo(100);
    assertThat(report.path("byPriority").get(0).path("name").asString()).isEqualTo("high");
  }

  @Test
  void checklistsLeaveTypesAndReviewCyclesCanBeChanged() {
    var ws = signUp("people2");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var p = ws.owner().post(OPS + "/lifecycle", Map.of("personId", membershipOf(kofi), "kind", "onboarding"));
    assertThat(kofi.post(OPS + "/lifecycle/" + p.text("id") + "/items", Map.of("title", "Free lunch")).status()).isEqualTo(403);
    var more = ws.owner().post(OPS + "/lifecycle/" + p.text("id") + "/items", Map.of("title", "Order a chair", "assigneeId", membershipOf(kofi))).body();
    assertThat(more.path("items")).hasSize(5);
    for (var item : more.path("items")) ws.owner().delete(OPS + "/lifecycle/items/" + item.path("id").asString());
    assertThat(ws.owner().get(OPS + "/lifecycle").body().get(0).path("status").asString()).isEqualTo("done");

    String type = ws.owner().post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 10)).body().get(0).path("id").asString();
    assertThat(kofi.put(OPS + "/leave/types/" + type, Map.of("name", "Annual", "daysPerYear", 300)).status()).isEqualTo(403);
    assertThat(ws.owner().put(OPS + "/leave/types/" + type, Map.of("name", "Holiday", "daysPerYear", 25)).body().get(0).path("daysPerYear").asInt()).isEqualTo(25);
    String leave = kofi.post(OPS + "/leave", Map.of("typeId", type, "from", "2031-03-03", "to", "2031-03-04")).text("id");
    var no = ws.owner().post(OPS + "/leave/" + leave + "/decision", Map.of("approve", false, "note", "Launch week")).body();
    assertThat(no.path("decisionNote").asString()).isEqualTo("Launch week");

    String cycle = ws.owner().post(OPS + "/reviews/cycles", Map.of("name", "H1", "startsOn", "2031-01-01", "endsOn", "2031-06-30")).text("id");
    assertThat(kofi.post(OPS + "/reviews/cycles/" + cycle + "/close", Map.of()).status()).isEqualTo(403);
    assertThat(ws.owner().post(OPS + "/reviews/cycles/" + cycle + "/close", Map.of()).body().get(0).path("status").asString()).isEqualTo("closed");
  }
}
