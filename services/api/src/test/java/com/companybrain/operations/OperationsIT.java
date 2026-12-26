package com.companybrain.operations;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Service desk, lifecycle, assets, licences, budgets and expenses (ADR 0023). */
class OperationsIT extends IntegrationTest {
  private static final String OPS = "/api/v1/operations";
  @Autowired OperationsReminders reminders;
  @Autowired ServiceDesk desk;
  @Autowired FxRates fx;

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

  private static UUID tenantOf(Browser who) {
    return UUID.fromString(who.get("/api/v1/auth/me").body().path("tenant").path("id").asString());
  }

  private static <T> T as(UUID tenant, java.util.function.Supplier<T> work) {
    return TenantContext.callAs(tenant, work);
  }

  private void reportsTo(Browser report, Browser manager) throws Exception {
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.execute("insert into employee_profiles (id, tenant_id, membership_id, manager_membership_id) select gen_random_uuid(), m.tenant_id, m.id, '" + membershipOf(manager) + "' from memberships m where m.id = '"
          + membershipOf(report) + "' on conflict (membership_id) do update set manager_membership_id = excluded.manager_membership_id");
    }
  }

  @Test
  void overdueRequestsAreEscalatedOnceAndNearlyDueOnesWarnedOnce() throws Exception {
    var ws = signUp("desk-sla");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    UUID tenant = tenantOf(ws.owner());
    String formId = ws.owner().post(OPS + "/forms", form("Fast", true, 10)).text("id");
    String late = kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "Now"))).text("id");
    String close = kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "Soon"))).text("id");
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.execute("update requests set due_at = now() - interval '2 hours' where id = '" + late + "'");
      s.execute("update requests set created_at = now() - interval '9 hours', due_at = now() + interval '1 hour' where id = '" + close + "'");
    }
    // Nothing runs on reading the queue any more: the worker does it.
    assertThat(ws.owner().get(OPS + "/requests/" + late).body().path("escalated").asBoolean()).isFalse();
    assertThat(as(tenant, () -> desk.warnNearlyDue())).isEqualTo(1);
    assertThat(as(tenant, () -> desk.escalateOverdue())).isEqualTo(1);
    assertThat(as(tenant, () -> desk.escalateOverdue())).isZero();
    assertThat(as(tenant, () -> desk.warnNearlyDue())).isZero();
    var r = ws.owner().get(OPS + "/requests/" + late).body();
    assertThat(r.path("overdue").asBoolean()).isTrue();
    assertThat(r.path("escalated").asBoolean()).isTrue();
    assertThat(ws.owner().get(OPS + "/requests/" + close).body().path("warned").asBoolean()).isTrue();
    var kinds = ws.owner().get(OPS + "/requests/" + late + "/timeline").body().valueStream().map(e -> e.path("kind").asString()).toList();
    assertThat(kinds).contains("created", "escalated");
    assertThat(ws.owner().get(OPS + "/requests/queue?view=overdue").body()).hasSize(1);
    assertThat(ws.owner().get(OPS + "/requests/queue/counts").body().path("overdue").asInt()).isEqualTo(1);
  }

  @Test
  void internalNotesStayWithHandlersAndWaitingPausesTheClock() throws Exception {
    var ws = signUp("desk-notes");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String formId = ws.owner().post(OPS + "/forms", form("Access", true, 24)).text("id");
    var made = kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "VPN"))).body();
    String id = made.path("id").asString();
    assertThat(made.path("firstResponseDueAt").isNull()).isFalse();
    assertThat(ws.owner().get(OPS + "/requests/queue?view=unassigned").body()).hasSize(1);
    assertThat(ws.owner().get(OPS + "/requests/queue?view=mine").body()).isEmpty();
    assertThat(kofi.post(OPS + "/requests/" + id + "/comments", Map.of("body", "psst", "internal", true)).status()).isEqualTo(403);
    ws.owner().post(OPS + "/requests/" + id + "/comments", Map.of("body", "Check the licence count first", "internal", true));
    assertThat(ws.owner().get(OPS + "/requests/" + id).body().path("firstRespondedAt").isNull()).isTrue(); // a note is not an answer
    ws.owner().post(OPS + "/requests/" + id + "/comments", Map.of("body", "Which office?"));
    assertThat(ws.owner().get(OPS + "/requests/" + id).body().path("firstRespondedAt").isNull()).isFalse();
    var theirs = kofi.get(OPS + "/requests/" + id + "/timeline").body().valueStream().map(e -> e.path("type").asString()).toList();
    assertThat(theirs).contains("reply", "event").doesNotContain("note");
    assertThat(kofi.get(OPS + "/requests/" + id + "/comments").body().toString()).doesNotContain("licence count");
    assertThat(ws.owner().get(OPS + "/requests/" + id + "/timeline").body().toString()).contains("licence count");

    // Waiting for the requester stops the clock; their reply starts it again with the time added back.
    ws.owner().patch(OPS + "/requests/" + id, Map.of("status", "waiting", "assigneeId", membershipOf(ws.owner())));
    OffsetDateTime before = OffsetDateTime.parse(ws.owner().get(OPS + "/requests/" + id).body().path("dueAt").asString());
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.execute("update requests set waiting_since = now() - interval '3 hours' where id = '" + id + "'");
    }
    kofi.post(OPS + "/requests/" + id + "/comments", Map.of("body", "Accra"));
    var after = ws.owner().get(OPS + "/requests/" + id).body();
    assertThat(after.path("status").asString()).isEqualTo("in_progress");
    long added = java.time.Duration.between(before, OffsetDateTime.parse(after.path("dueAt").asString())).toMinutes();
    assertThat(added).isBetween(175L, 185L);

    // Files on a request: the requester and handlers, nobody else.
    String on = "/api/v1/files/on/request/" + id;
    assertThat(kofi.post(on + "?name=screenshot.png", new byte[] {1, 2, 3}).status()).isEqualTo(201);
    assertThat(zed.get(on).status()).isEqualTo(404);
    assertThat(ws.owner().get(on).body()).hasSize(1);
    ws.owner().patch(OPS + "/requests/" + id, Map.of("status", "closed"));
    assertThat(kofi.post(on + "?name=late.png", new byte[] {1}).status()).isEqualTo(409); // closed
    assertThat(kofi.post(OPS + "/requests/" + id + "/draft-reply", Map.of()).status()).isIn(403, 404); // AI is off, and only for handlers
  }

  @Test
  void whosOutTeamBalancesStepByStepReviewsAndOneToOnes() throws Exception {
    var ws = signUp("people-rebuild");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    reportsTo(kofi, ws.owner());
    String type = ws.owner().post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 20)).body().get(0).path("id").asString();
    String leave = kofi.post(OPS + "/leave", Map.of("typeId", type, "from", "2031-03-03", "to", "2031-03-05", "reason", "Wedding")).text("id");
    String month = OPS + "/leave/calendar?from=2031-03-01&to=2031-03-31";
    assertThat(zed.get(month).body()).isEmpty(); // pending leave is between the person and their approvers
    assertThat(ws.owner().get(month).body().get(0).path("type").asString()).isEqualTo("Annual");
    ws.owner().post(OPS + "/leave/" + leave + "/decision", Map.of("approve", true));
    var seen = zed.get(month).body().get(0);
    assertThat(seen.path("personName").asString()).isNotBlank();
    assertThat(seen.path("type").isNull()).isTrue(); // everyone sees who is out, not why
    assertThat(seen.path("reason").isNull()).isTrue();
    assertThat(kofi.get(month).body().get(0).path("reason").asString()).isEqualTo("Wedding");
    assertThat(ws.owner().get(OPS + "/leave/balances/team").body().toString()).contains(membershipOf(kofi));
    assertThat(zed.get(OPS + "/leave/balances/team").body()).isEmpty();

    var questions = List.of(Map.of("key", "q1", "label", "Overall", "type", "rating", "required", true), Map.of("key", "q2", "label", "What went well?", "type", "text", "required", true));
    assertThat(ws.owner().post(OPS + "/reviews/cycles", Map.of("name", "H1", "startsOn", "2031-01-01", "endsOn", "2031-06-30", "questions", questions, "selfReviews", true)).status()).isEqualTo(201);
    var self = kofi.get(OPS + "/reviews").body().valueStream().filter(r -> r.path("kind").asString().equals("self")).findFirst().orElseThrow();
    String selfId = self.path("id").asString();
    assertThat(self.path("questions")).hasSize(2);
    assertThat(kofi.patch(OPS + "/reviews/" + selfId, Map.of("answers", Map.of("q1", "4"))).body().path("answers").path("q1").asString()).isEqualTo("4");
    assertThat(kofi.post(OPS + "/reviews/" + selfId, Map.of()).status()).isEqualTo(400); // q2 is required
    assertThat(kofi.patch(OPS + "/reviews/" + selfId, Map.of("answers", Map.of("q1", "9"))).status()).isEqualTo(400);
    assertThat(kofi.post(OPS + "/reviews/" + selfId, Map.of("answers", Map.of("q1", "4", "q2", "Shipped the launch"))).status()).isEqualTo(200);
    assertThat(kofi.post(OPS + "/reviews/" + selfId, Map.of("answers", Map.of("q1", "5", "q2", "x"))).status()).isEqualTo(409);
    assertThat(ws.owner().get(OPS + "/reviews").body().toString()).contains(selfId).contains("Shipped the launch");
    assertThat(zed.get(OPS + "/reviews").body()).isEmpty();
    String managerReview = ws.owner().get(OPS + "/reviews").body().valueStream().filter(r -> r.path("kind").asString().equals("manager")).findFirst().orElseThrow().path("id").asString();
    ws.owner().post(OPS + "/reviews/" + managerReview, Map.of("answers", Map.of("q1", "3", "q2", "Steady")));
    var written = kofi.get(OPS + "/reviews").body().valueStream().filter(r -> r.path("id").asString().equals(managerReview)).findFirst().orElseThrow();
    assertThat(written.path("rating").asInt()).isEqualTo(3);

    String first = ws.owner().post(OPS + "/one-on-ones", Map.of("reportId", membershipOf(kofi), "scheduledFor", "2031-02-01")).text("id");
    String oo = OPS + "/one-on-ones/" + first;
    kofi.post(oo + "/points", Map.of("body", "Conference budget"));
    var both = ws.owner().post(oo + "/points", Map.of("body", "Hiring plan")).body();
    assertThat(both.path("points")).hasSize(2);
    String hiring = both.path("points").valueStream().filter(p -> p.path("body").asString().equals("Hiring plan")).findFirst().orElseThrow().path("id").asString();
    String conference = both.path("points").valueStream().filter(p -> p.path("body").asString().equals("Conference budget")).findFirst().orElseThrow().path("id").asString();
    assertThat(kofi.patch(oo + "/points/" + hiring, Map.of("done", true)).status()).isEqualTo(200); // either can tick
    assertThat(kofi.patch(oo + "/points/" + hiring, Map.of("body", "Reworded")).status()).isEqualTo(403); // only its author rewords
    assertThat(zed.post(oo + "/points", Map.of("body", "snoop")).status()).isEqualTo(404);
    kofi.put(oo + "/private-note", Map.of("body", "Ask about the promotion"));
    assertThat(kofi.get(oo).body().path("privateNote").asString()).isEqualTo("Ask about the promotion");
    assertThat(ws.owner().get(oo).body().path("privateNote").asString()).isEmpty();
    var next = ws.owner().post(OPS + "/one-on-ones", Map.of("reportId", membershipOf(kofi), "scheduledFor", "2031-02-15")).body();
    assertThat(next.path("points")).hasSize(1);
    assertThat(next.path("points").get(0).path("body").asString()).isEqualTo("Conference budget");
    assertThat(conference).isNotBlank();
  }

  @Test
  void expensesFollowTheirApprovalTiersAndCurrencies() throws Exception {
    var ws = signUp("money");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    int year = LocalDate.now().getYear();
    String budget = ws.owner().post(OPS + "/budgets", Map.of("name", "Events", "year", year, "amountCents", 200000, "ownerId", membershipOf(kofi))).body().get(0).path("id").asString();
    var tiers = Map.of("tiers", List.of(Map.of("minCents", 0, "approver", "owner"), Map.of("minCents", 50000, "approver", "finance")));
    assertThat(zed.put(OPS + "/finance/approval-tiers/expense", tiers).status()).isEqualTo(403);
    assertThat(ws.owner().put(OPS + "/finance/approval-tiers/expense", Map.of("tiers", List.of(Map.of("minCents", 100, "approver", "owner")))).status()).isEqualTo(400); // must start at zero
    assertThat(ws.owner().put(OPS + "/finance/approval-tiers/expense", tiers).status()).isEqualTo(200);

    var big = zed.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 60000, "category", "Venue")).body();
    String bigId = big.path("id").asString();
    assertThat(big.path("waitingOn").asString()).isEqualTo("owner");
    assertThat(kofi.get(OPS + "/approvals").body().toString()).contains(bigId);
    assertThat(kofi.get(OPS + "/home").body().path("approvals").toString()).contains(bigId);
    var stepOne = kofi.post(OPS + "/expenses/" + bigId + "/decision", Map.of("approve", true)).body();
    assertThat(stepOne.path("status").asString()).isEqualTo("pending");
    assertThat(stepOne.path("waitingOn").asString()).isEqualTo("finance");
    assertThat(kofi.post(OPS + "/expenses/" + bigId + "/decision", Map.of("approve", true)).status()).isEqualTo(403); // one step each
    assertThat(ws.owner().post(OPS + "/expenses/" + bigId + "/decision", Map.of("approve", true)).body().path("status").asString()).isEqualTo("approved");
    var detail = zed.get(OPS + "/expenses/" + bigId).body();
    assertThat(detail.path("steps")).hasSize(2);
    assertThat(detail.path("steps").get(1).path("status").asString()).isEqualTo("approved");
    // Finance never approves its own claim, even after the owner has.
    String own = ws.owner().post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 70000, "category", "Venue")).text("id");
    kofi.post(OPS + "/expenses/" + own + "/decision", Map.of("approve", true));
    assertThat(ws.owner().post(OPS + "/expenses/" + own + "/decision", Map.of("approve", true)).status()).isEqualTo(403);
    // Small ones still need only the owner.
    String small = zed.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 1000, "category", "Snacks")).text("id");
    assertThat(kofi.post(OPS + "/expenses/" + small + "/decision", Map.of("approve", true)).body().path("status").asString()).isEqualTo("approved");
    var b = ws.owner().get(OPS + "/budgets/" + budget).body();
    assertThat(b.path("budget").path("spentCents").asLong()).isEqualTo(61000);
    assertThat(b.path("byCategory").toString()).contains("Venue").contains("Snacks");
    assertThat(b.path("byMonth")).hasSize(12);
    assertThat(b.path("byMonth").get(LocalDate.now().getMonthValue() - 1).path("spentCents").asLong()).isEqualTo(61000);

    // Currencies: a rate finance sets wins; without any rate a foreign claim is refused; tax can't exceed the amount.
    assertThat(zed.post(OPS + "/expenses", Map.of("amountCents", 1000, "category", "Taxi", "currency", "MNT")).status()).isEqualTo(409);
    assertThat(zed.post(OPS + "/finance/rate-overrides", Map.of("currency", "EUR", "rateToHome", 1.1)).status()).isEqualTo(403);
    ws.owner().post(OPS + "/finance/rate-overrides", Map.of("currency", "EUR", "rateToHome", 1.1, "fromDate", LocalDate.now().minusDays(1).toString()));
    var euros = zed.post(OPS + "/expenses", Map.of("amountCents", 10000, "taxCents", 1900, "category", "Taxi", "currency", "eur")).body();
    assertThat(euros.path("currency").asString()).isEqualTo("EUR");
    assertThat(euros.path("homeAmountCents").asLong()).isEqualTo(11000);
    assertThat(euros.path("taxCents").asLong()).isEqualTo(1900);
    assertThat(zed.post(OPS + "/expenses", Map.of("amountCents", 1000, "taxCents", 2000, "category", "Taxi")).status()).isEqualTo(400);
    assertThat(ws.owner().get(OPS + "/finance/rates").body().toString()).contains("EUR").contains("override");
    // The home currency only changes while every record is in it.
    assertThat(ws.owner().put(OPS + "/finance/settings", Map.of("currency", "GBP")).status()).isEqualTo(409);
  }

  @Test
  void ecbRatesConvertThroughTheEuro() throws Exception {
    var ws = signUp("ecb");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var day = EcbFeed.parse("""
        <gesmes:Envelope><Cube><Cube time='%s'>
        <Cube currency='USD' rate='1.0800'/><Cube currency='GBP' rate='0.85'/><Cube currency='EUR' rate='1'/>
        </Cube></Cube></gesmes:Envelope>""".formatted(LocalDate.now().minusDays(1))).orElseThrow();
    assertThat(day.perEur()).containsOnlyKeys("USD", "GBP");
    fx.storeEcb(day.date(), day.perEur()); // global reference data: no workspace
    var pounds = kofi.post(OPS + "/expenses", Map.of("amountCents", 10000, "category", "Train", "currency", "GBP")).body();
    assertThat(pounds.path("homeAmountCents").asLong()).isEqualTo(12706); // 100 GBP at 1.08 / 0.85
    assertThat(new BigDecimal(pounds.path("fxRate").asString())).isBetween(new BigDecimal("1.2705"), new BigDecimal("1.2706"));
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

  // ---- Assets and licences completed (ADR 0023 update) ----

  private static List<String> kinds(tools.jackson.databind.JsonNode history) {
    return history.valueStream().map(e -> e.path("kind").asString()).toList();
  }

  @Test
  void anAssetCarriesItsWholeRecordAConditionAndATeam() {
    var ws = signUp("asset-full");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    assertThat(ws.owner().get(OPS + "/assets/next-tag").text("tag")).isEqualTo("AST-0001");
    var full = new java.util.HashMap<String, Object>(Map.of("name", "MacBook Pro", "category", "laptop", "make", "Apple", "model", "MacBook Pro 14", "serial", "C02XYZ",
        "location", "London office", "condition", "new", "supplier", "Apple Store", "purchasedOn", "2026-01-15", "costCents", 219900));
    full.put("warrantyUntil", "2029-01-15");
    var made = ws.owner().post(OPS + "/assets", full);
    assertThat(made.status()).isEqualTo(201);
    var a = made.body().get(0);
    assertThat(a.path("tag").asString()).isEqualTo("AST-0001"); // no tag given, so the next one
    assertThat(a.path("make").asString()).isEqualTo("Apple");
    assertThat(a.path("serial").asString()).isEqualTo("C02XYZ");
    assertThat(a.path("condition").asString()).isEqualTo("new");
    assertThat(a.path("status").asString()).isEqualTo("in_stock");
    assertThat(ws.owner().get(OPS + "/assets/next-tag").text("tag")).isEqualTo("AST-0002");
    assertThat(ws.owner().post(OPS + "/assets", Map.of("name", "Chair", "category", "furniture", "condition", "shiny")).status()).isEqualTo(400);
    assertThat(ws.owner().post(OPS + "/assets", Map.of("name", "Chair", "category", "furniture", "purchasedOn", "2026-02-01", "warrantyUntil", "2026-01-01")).status()).isEqualTo(400);
    String id = a.path("id").asString();

    // A team holds it: its members can see it, others can't.
    String dept = ws.owner().post("/api/v1/departments", Map.of("name", "Eng")).text("id");
    String team = ws.owner().post("/api/v1/teams", Map.of("name", "Core", "departmentId", dept)).text("id");
    ws.owner().post("/api/v1/teams/" + team + "/members", Map.of("membershipId", membershipOf(kofi)));
    assertThat(ws.owner().put(OPS + "/assets/" + id, Map.of("personId", membershipOf(zed), "teamId", team)).status()).isEqualTo(400);
    var held = ws.owner().put(OPS + "/assets/" + id, Map.of("teamId", team)).body().get(0);
    assertThat(held.path("teamName").asString()).isEqualTo("Core");
    assertThat(held.path("status").asString()).isEqualTo("in_use");
    assertThat(kofi.get(OPS + "/assets").body()).hasSize(1);
    assertThat(kofi.get(OPS + "/assets/" + id).status()).isEqualTo(200);
    assertThat(zed.get(OPS + "/assets/" + id).status()).isEqualTo(404);

    // Its condition is kept in the history, with the note.
    assertThat(kofi.put(OPS + "/assets/" + id + "/condition", Map.of("condition", "fair")).status()).isEqualTo(403);
    assertThat(ws.owner().put(OPS + "/assets/" + id + "/condition", Map.of("condition", "fair", "note", "Scratched lid")).text("condition")).isEqualTo("fair");
    // Handing it to a person takes it back from the team.
    ws.owner().put(OPS + "/assets/" + id, Map.of("personId", membershipOf(zed)));
    var history = ws.owner().get(OPS + "/assets/" + id).body().path("history");
    assertThat(kinds(history)).containsExactlyInAnyOrder("added", "assigned", "condition", "returned", "assigned");
    assertThat(history.valueStream().filter(e -> e.path("kind").asString().equals("condition")).findFirst().orElseThrow().path("detail").asString()).isEqualTo("fair\nScratched lid");
    assertThat(history.valueStream().filter(e -> e.path("kind").asString().equals("returned")).findFirst().orElseThrow().path("teamName").asString()).isEqualTo("Core");
    assertThat(kofi.get(OPS + "/assets/" + id).status()).isEqualTo(404);

    // Editing keeps the tag when none is given and records a changed condition.
    var edit = new java.util.HashMap<String, Object>(Map.of("name", "MacBook Pro 14", "category", "laptop", "location", "Berlin office", "condition", "poor"));
    var edited = ws.owner().put(OPS + "/assets/" + id + "/details", edit).body();
    assertThat(edited.path("tag").asString()).isEqualTo("AST-0001");
    assertThat(edited.path("location").asString()).isEqualTo("Berlin office");
    assertThat(edited.path("condition").asString()).isEqualTo("poor");
    assertThat(kinds(ws.owner().get(OPS + "/assets/" + id).body().path("history"))).contains("edited").filteredOn("condition"::equals).hasSize(2);
  }

  @Test
  void aLicenceHasItsOwnPageAndHistoryAndCanBeDeleted() {
    var ws = signUp("lic-page");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    var body = new java.util.HashMap<String, Object>(Map.of("name", "Figma", "vendor", "Figma Inc", "seats", 5, "costCents", 1500, "billing", "monthly", "costPerSeat", true, "renewal", "expires"));
    assertThat(ws.owner().post(OPS + "/licences", Map.of("name", "X", "seats", 1, "billing", "weekly")).status()).isEqualTo(400);
    var l = ws.owner().post(OPS + "/licences", body).body().get(0);
    assertThat(l.path("yearlyCostCents").asLong()).isEqualTo(1500L * 5 * 12);
    assertThat(l.path("billing").asString()).isEqualTo("monthly");
    assertThat(l.path("renewal").asString()).isEqualTo("expires");
    String id = l.path("id").asString();
    ws.owner().post(OPS + "/licences/" + id + "/seats", Map.of("personId", membershipOf(kofi)));

    var page = ws.owner().get(OPS + "/licences/" + id).body();
    assertThat(page.path("canEdit").asBoolean()).isTrue();
    assertThat(page.path("holders")).hasSize(1);
    assertThat(kinds(page.path("history"))).containsExactly("seat_given", "added");
    var theirs = kofi.get(OPS + "/licences/" + id);
    assertThat(theirs.status()).isEqualTo(200);
    assertThat(theirs.body().path("canEdit").asBoolean()).isFalse();
    assertThat(theirs.body().path("holders")).isEmpty();
    var cost = theirs.body().path("licence").path("costCents");
    assertThat(cost.isNull() || cost.isMissingNode()).isTrue();
    assertThat(zed.get(OPS + "/licences/" + id).status()).isEqualTo(404);

    body.put("seats", 6);
    ws.owner().put(OPS + "/licences/" + id, body);
    ws.owner().delete(OPS + "/licences/" + id + "/seats/" + membershipOf(kofi));
    var history = ws.owner().get(OPS + "/licences/" + id).body().path("history");
    assertThat(kinds(history)).containsExactly("seat_taken", "edited", "seat_given", "added");
    assertThat(history.get(1).path("detail").asString()).contains("seats 5 to 6");
    // Leaving the new fields out keeps them.
    assertThat(ws.owner().put(OPS + "/licences/" + id, Map.of("name", "Figma", "seats", 6)).body().get(0).path("billing").asString()).isEqualTo("monthly");

    assertThat(kofi.delete(OPS + "/licences/" + id).status()).isEqualTo(403);
    assertThat(ws.owner().delete(OPS + "/licences/" + id).body()).isEmpty();
    assertThat(ws.owner().get(OPS + "/licences/" + id).status()).isEqualTo(404);
  }

  @Test
  void assetsImportFromASpreadsheetAllOrNothing() {
    var ws = signUp("asset-import");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String kofiEmail = "kofi@" + ws.slug() + ".example.com";
    assertThat(ws.owner().getForText(OPS + "/assets/import/template").text()).startsWith("name,tag,category");
    String bad = "name,tag,category,purchased_on,cost,assigned_to\r\nDell monitor,IMP-9,monitor,2026-01-02,\"1,299.00\",\r\nDesk,,furniture,last week,,\r\nPhone,,phone,,$499," + kofiEmail + "\r\n";
    assertThat(kofi.post(OPS + "/assets/import", Map.of("csv", bad)).status()).isEqualTo(403);
    var refused = ws.owner().post(OPS + "/assets/import", Map.of("csv", bad)).body();
    assertThat(refused.path("saved").asBoolean()).isFalse();
    assertThat(refused.path("created").asInt()).isZero();
    assertThat(refused.path("rows").get(1).path("line").asInt()).isEqualTo(3);
    assertThat(refused.path("rows").get(1).path("ok").asBoolean()).isFalse();
    assertThat(refused.path("rows").get(1).path("message").asString()).contains("purchased_on");
    assertThat(ws.owner().get(OPS + "/assets").body()).isEmpty(); // nothing was added

    String good = bad.replace("last week", "2026-02-03");
    var checked = ws.owner().post(OPS + "/assets/import", Map.of("csv", good, "check", true)).body();
    assertThat(checked.path("rows").valueStream().allMatch(r -> r.path("ok").asBoolean())).isTrue();
    assertThat(checked.path("saved").asBoolean()).isFalse();
    assertThat(ws.owner().get(OPS + "/assets").body()).isEmpty();

    var done = ws.owner().post(OPS + "/assets/import", Map.of("csv", good)).body();
    assertThat(done.path("created").asInt()).isEqualTo(3);
    var assets = ws.owner().get(OPS + "/assets").body();
    assertThat(assets.valueStream().map(x -> x.path("tag").asString()).toList()).contains("IMP-9", "IMP-10", "IMP-11");
    assertThat(assets.valueStream().filter(x -> x.path("tag").asString().equals("IMP-9")).findFirst().orElseThrow().path("costCents").asLong()).isEqualTo(129900);
    assertThat(kofi.get(OPS + "/assets").body()).hasSize(1); // the phone was given to them

    var again = ws.owner().post(OPS + "/assets/import", Map.of("csv", "name,tag\r\nA,IMP-9\r\nB,X-1\r\nC,x-1\r\n")).body();
    assertThat(again.path("rows").get(0).path("message").asString()).contains("already has the tag");
    assertThat(again.path("rows").get(2).path("message").asString()).contains("twice");
    assertThat(ws.owner().post(OPS + "/assets/import", Map.of("csv", "tag,category\r\nA,b\r\n")).status()).isEqualTo(400);
  }

  @Test
  void takingEverythingBackTicksTheLeavingChecklist() {
    var ws = signUp("asset-return");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String kofiId = membershipOf(kofi);
    String asset = ws.owner().post(OPS + "/assets", Map.of("name", "Laptop", "tag", "L-1", "personId", kofiId)).body().get(0).path("id").asString();
    ws.owner().post(OPS + "/assets", Map.of("name", "Phone", "tag", "P-1", "personId", kofiId));
    String licence = ws.owner().post(OPS + "/licences", Map.of("name", "Slack", "seats", 3)).body().get(0).path("id").asString();
    ws.owner().post(OPS + "/licences/" + licence + "/seats", Map.of("personId", kofiId));
    ws.owner().post(OPS + "/lifecycle", Map.of("personId", kofiId, "kind", "offboarding"));

    var mine = kofi.get(OPS + "/people/" + kofiId + "/equipment").body();
    assertThat(mine.path("assets")).hasSize(2);
    assertThat(mine.path("licences")).hasSize(1);
    assertThat(mine.path("canReturn").asBoolean()).isFalse();
    assertThat(zed.get(OPS + "/people/" + kofiId + "/equipment").status()).isEqualTo(404);
    assertThat(kofi.post(OPS + "/people/" + kofiId + "/equipment/return", Map.of()).status()).isEqualTo(403);

    // Taking back one thing leaves the checklist step open.
    ws.owner().post(OPS + "/people/" + kofiId + "/equipment/return", Map.of("assetIds", List.of(asset), "licenceIds", List.of()));
    assertThat(ws.owner().get(OPS + "/people/" + kofiId + "/equipment").body().path("assets")).hasSize(1);
    java.util.function.Supplier<Boolean> stepDone = () -> ws.owner().get(OPS + "/lifecycle").body().get(0).path("items").valueStream()
        .filter(i -> i.path("title").asString().startsWith("Return devices")).findFirst().orElseThrow().path("done").asBoolean();
    assertThat(stepDone.get()).isFalse();

    var after = ws.owner().post(OPS + "/people/" + kofiId + "/equipment/return", Map.of()).body();
    assertThat(after.path("assets")).isEmpty();
    assertThat(after.path("licences")).isEmpty();
    assertThat(ws.owner().get(OPS + "/assets/" + asset).body().path("asset").path("status").asString()).isEqualTo("in_stock");
    assertThat(stepDone.get()).isTrue();
  }
}
