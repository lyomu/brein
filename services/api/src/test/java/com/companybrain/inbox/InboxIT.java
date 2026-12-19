package com.companybrain.inbox;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import tools.jackson.databind.JsonNode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The person's work queues: Inbox and Reviews (ADR 0038). */
class InboxIT extends IntegrationTest {
  private static final String OPS = "/api/v1/operations";

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static List<String> kinds(Browser who, String view) {
    var res = who.get("/api/v1/inbox?view=" + view);
    assertThat(res.status()).isEqualTo(200);
    var out = new ArrayList<String>();
    for (JsonNode i : res.body().path("items")) out.add(i.path("kind").asString());
    return out;
  }

  private static JsonNode counts(Browser who) {
    var res = who.get("/api/v1/inbox/counts");
    assertThat(res.status()).isEqualTo(200);
    return res.body();
  }

  private static LocalDate weekday() {
    LocalDate d = LocalDate.now().plusWeeks(2).with(DayOfWeek.MONDAY);
    return d.getYear() == LocalDate.now().getYear() ? d : LocalDate.now().with(DayOfWeek.MONDAY);
  }

  @Test
  void tasksApprovalsAndMentionsReachOnlyThePersonTheyWaitOn() {
    var ws = signUp("inbox");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "gus@" + ws.slug() + ".example.com", "guest", null);
    String kofiId = membershipOf(kofi);

    // a task assigned to Kofi
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "INB", "name", "Inbox project")).text("id");
    String t = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Write the brief")).text("id");
    assertThat(ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("assigneeId", kofiId, "status", "in_progress")).status()).isEqualTo(200);
    var items = kofi.get("/api/v1/inbox").body().path("items");
    assertThat(items).hasSize(1);
    assertThat(items.get(0).path("kind").asString()).isEqualTo("task");
    assertThat(items.get(0).path("link").asString()).isEqualTo("/work/projects/" + p + "?task=" + t);
    assertThat(kinds(kofi, "reviews")).isEmpty(); // a task is not a decision

    // a workflow approval for Kofi
    ws.owner().post("/api/v1/automation/rules", Map.of("name", "Approve big work", "trigger", "task.created",
        "conditions", List.of(Map.of("field", "priority", "op", "gt", "value", "2")),
        "actions", List.of(Map.of("type", "approval", "approverId", kofiId, "title", "Approve {{key}}?"))));
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Big", "priority", 4));
    assertThat(kinds(kofi, "inbox")).contains("task", "workflow_approval");
    assertThat(kinds(kofi, "reviews")).containsExactly("workflow_approval");

    // a chat mention for Kofi
    String ch = ws.owner().post("/api/v1/chat/channels", Map.of("name", "General")).text("id");
    kofi.post("/api/v1/chat/channels/" + ch + "/join", Map.of());
    ws.owner().post("/api/v1/chat/channels/" + ch + "/messages", Map.of("body", "Can you look?", "mentionIds", List.of(kofiId)));
    assertThat(kinds(kofi, "inbox")).contains("mention");
    var c = counts(kofi);
    assertThat(c.path("inbox").asInt()).isEqualTo(3);
    assertThat(c.path("reviews").asInt()).isEqualTo(1);

    // nobody else sees Kofi's queue
    for (Browser other : List.of(ws.owner(), zed, guest)) {
      assertThat(kinds(other, "inbox")).isEmpty();
      assertThat(counts(other).path("inbox").asInt()).isZero();
    }

    // acting at the source clears the item
    String approval = kofi.get("/api/v1/automation/approvals").body().get(0).path("id").asString();
    kofi.post("/api/v1/automation/approvals/" + approval, Map.of("approve", true));
    String mention = null;
    for (JsonNode i : kofi.get("/api/v1/inbox").body().path("items")) if (i.path("kind").asString().equals("mention")) mention = i.path("id").asString();
    assertThat(kofi.post("/api/v1/notifications/" + mention + "/read", Map.of()).status()).isLessThan(300);
    assertThat(kinds(kofi, "inbox")).containsExactly("task");
    assertThat(counts(kofi).path("reviews").asInt()).isZero();

    // another workspace sees none of it
    var other = signUp("inbox-other");
    assertThat(kinds(other.owner(), "inbox")).isEmpty();
  }

  @Test
  void leaveExpensesAndWikiReviewsFollowTheirOwnDecisionRules() {
    var ws = signUp("inbox-dec");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);

    // Kofi asks for leave: the owner (a manager) decides, not Kofi, not Zed
    ws.owner().post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 20));
    String type = ws.owner().get(OPS + "/leave/types").body().get(0).path("id").asString();
    LocalDate monday = weekday();
    assertThat(kofi.post(OPS + "/leave", Map.of("typeId", type, "from", monday.toString(), "to", monday.plusDays(1).toString())).status()).isEqualTo(201);
    assertThat(kinds(ws.owner(), "reviews")).containsExactly("leave");
    assertThat(kinds(kofi, "reviews")).isEmpty();
    assertThat(kinds(zed, "reviews")).isEmpty();

    // Kofi owns a small budget: within it, Kofi decides Zed's expense; over it, only a manager
    ws.owner().post(OPS + "/budgets", Map.of("name", "Team lunch", "year", LocalDate.now().getYear(), "amountCents", 10000, "ownerId", membershipOf(kofi)));
    String budget = zed.get(OPS + "/budgets").body().get(0).path("id").asString();
    zed.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 4000, "category", "Food"));
    assertThat(kinds(kofi, "reviews")).containsExactly("expense");
    zed.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 20000, "category", "Food"));
    assertThat(kinds(kofi, "reviews")).containsExactly("expense"); // the big one is not Kofi's to decide
    assertThat(counts(kofi).path("reviews").asInt()).isEqualTo(1);
    assertThat(kinds(ws.owner(), "reviews")).containsExactlyInAnyOrder("leave", "expense", "expense");
    assertThat(counts(ws.owner()).path("reviews").asInt()).isEqualTo(3);
    assertThat(kinds(zed, "reviews")).isEmpty(); // never your own

    // a suggested edit asks the page owner for a review
    String page = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Handbook")).text("id");
    ws.owner().put("/api/v1/wiki/pages/" + page + "/sharing", Map.of("workspaceAccess", "commenter",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner")), "includeSubpages", true));
    assertThat(kofi.post("/api/v1/wiki/pages/" + page + "/suggestions", Map.of("original", "recieve", "proposed", "receive")).status()).isEqualTo(201);
    var reviews = ws.owner().get("/api/v1/inbox?view=reviews").body().path("items");
    assertThat(reviews.toString()).contains("wiki_suggestion", "/knowledge/wiki/" + page);
    assertThat(kinds(kofi, "reviews")).doesNotContain("wiki_suggestion");
    assertThat(kinds(zed, "reviews")).isEmpty();
  }

  @Test
  void refusesUnknownViewsAndStrangers() {
    var ws = signUp("inbox-guard");
    assertThat(ws.owner().get("/api/v1/inbox?view=everything").status()).isEqualTo(400);
    assertThat(browser(ws.host()).get("/api/v1/inbox").status()).isIn(401, 403);
    assertThat(browser(ws.host()).get("/api/v1/inbox/counts").status()).isIn(401, 403);
  }
}
