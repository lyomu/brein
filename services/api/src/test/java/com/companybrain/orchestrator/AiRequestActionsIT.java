package com.companybrain.orchestrator;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * Requests, leave and money as AI actions (AA-1 part 4, ADR 0054), with the scripted stand-in model
 * from {@link AiActionsIT}. The card only sends the request in the person's name; the approvals each
 * area already has still decide it. An amount must be in the person's own words.
 */
@Import(AiActionsIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.chat=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a"})
class AiRequestActionsIT extends IntegrationTest {
  private static final String OPS = "/api/v1/operations";
  private static final String BIZ = "/api/v1/business";

  @Autowired AiActionsIT.Script model;

  @BeforeEach
  void reset() {
    model.replies.clear();
  }

  private static AiMessage call(String name, Map<String, Object> input) {
    return new AiMessage(AiMessage.Role.ASSISTANT, List.of(new AiMessage.ToolCall("c-" + UUID.randomUUID(), name, input)));
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static JsonNode act(Browser who, String request) {
    var res = who.post("/api/v1/assistant/act", Map.of("request", request));
    assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
    return res.body().path("proposal");
  }

  private static boolean none(JsonNode card) {
    return card.isNull() || card.isMissingNode();
  }

  private static JsonNode decide(Browser who, JsonNode card) {
    return who.post("/api/v1/ai/proposals/" + card.path("id").asString() + "/decision", Map.of("approve", true, "version", card.path("version").asInt())).body();
  }

  private static LocalDate nextMonday() {
    return LocalDate.now().plusWeeks(2).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
  }

  @Test
  void leaveIsAskedForOnlyAfterApprovalAndTheManagerStillDecides() {
    var ws = signUp("act-leave");
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String type = ws.owner().post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 20)).body().get(0).path("id").asString();
    String from = nextMonday().toString();
    String to = nextMonday().plusDays(2).toString();

    // More days than are left: no card.
    model.replies.add(call("request_leave", Map.of("leaveTypeId", type, "from", from, "to", nextMonday().plusWeeks(6).toString())));
    assertThat(none(act(ama, "Book six weeks off"))).isTrue();

    model.replies.add(call("request_leave", Map.of("leaveTypeId", type, "from", from, "to", to, "reason", "Family visit")));
    var card = act(ama, "Book annual leave from " + from + " to " + to + " for a family visit");
    assertThat(card.path("approvals")).hasSize(1);
    assertThat(card.path("steps").get(0).path("fields").toString()).contains("Annual", "3 working days");
    assertThat(ama.get(OPS + "/leave").body().toString()).doesNotContain("Family visit");

    var done = decide(ama, card);
    assertThat(done.path("status").asString()).isEqualTo("done");
    var leave = ama.get(OPS + "/leave").body();
    assertThat(leave.toString()).contains("Family visit", "\"status\":\"pending\"");
    // Approving twice asks once.
    decide(ama, done);
    assertThat(ama.get(OPS + "/leave").body()).hasSize(1);

    // Someone from another company can't use this company's leave types.
    var other = signUp("act-leave-other");
    model.replies.add(call("request_leave", Map.of("leaveTypeId", type, "from", from, "to", to)));
    assertThat(none(act(other.owner(), "Book leave"))).isTrue();
  }

  @Test
  void anExpenseAmountMustBeWhatThePersonSaid() {
    var ws = signUp("act-expense");
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);

    // The AI made the amount up: no card.
    model.replies.add(call("claim_expense", Map.of("amount", "52.40", "category", "Meals")));
    assertThat(none(act(ama, "Claim my lunch with the client yesterday"))).isTrue();

    var input = new HashMap<String, Object>(Map.of("amount", "45.50", "category", "Meals", "merchant", "Java House"));
    model.replies.add(call("claim_expense", input));
    var card = act(ama, "Claim 45.50 for lunch at Java House");
    assertThat(card.path("approvals")).hasSize(1);
    assertThat(ama.get(OPS + "/expenses").body()).isEmpty();

    // The person corrects the amount on the card; the edited amount is what is claimed.
    input.put("amount", "47.50");
    var edited = ama.put("/api/v1/ai/proposals/" + card.path("id").asString(), Map.of("version", card.path("version").asInt(),
        "steps", List.of(Map.of("position", 1, "included", true, "input", input))));
    assertThat(edited.status()).as(edited.body().toString()).isEqualTo(200);
    assertThat(decide(ama, edited.body()).path("status").asString()).isEqualTo("done");
    var claims = ama.get(OPS + "/expenses").body();
    assertThat(claims).hasSize(1);
    assertThat(claims.get(0).path("amountCents").asLong()).isEqualTo(4750);
    assertThat(claims.get(0).path("status").asString()).isEqualTo("pending");
  }

  @Test
  void aPurchaseOrderGoesToItsOwnApprovalsAfterTheCard() {
    var ws = signUp("act-order");
    var owner = ws.owner();
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    owner.post(BIZ + "/vendors", Map.of("name", "Office Supplies Ltd"));
    String vendor = owner.get(BIZ + "/vendors").body().get(0).path("id").asString();
    owner.post(BIZ + "/cost-centres", Map.of("code", "OPS", "name", "Operations", "ownerId", membershipOf(owner)));
    String centre = owner.get(BIZ + "/cost-centres").body().get(0).path("id").asString();

    model.replies.add(call("request_purchase_order", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Ten office chairs", "amount", "1200")));
    var card = act(ama, "Order ten office chairs from Office Supplies for 1,200 on the Operations cost centre");
    // One approval on the card: the cost centre's owner decides the order itself.
    assertThat(card.path("approvals")).hasSize(1);
    assertThat(card.path("steps").get(0).path("fields").toString()).contains("Office Supplies Ltd", "OPS Operations");
    assertThat(decide(ama, card).path("status").asString()).isEqualTo("done");

    var orders = owner.get(BIZ + "/orders").body();
    assertThat(orders).hasSize(1);
    assertThat(orders.get(0).path("status").asString()).isEqualTo("submitted");
    assertThat(orders.get(0).path("amountCents").asLong()).isEqualTo(120_000);
    assertThat(orders.get(0).path("canDecide").asBoolean()).isTrue();
  }

  @Test
  void aServiceRequestNeedsTheFormsRequiredAnswers() {
    var ws = signUp("act-request");
    var owner = ws.owner();
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    var fields = List.of(
        Map.of("key", "what", "label", "What is broken", "type", "text", "required", true, "options", List.of()),
        Map.of("key", "where", "label", "Where", "type", "select", "required", false, "options", List.of("Office", "Home")));
    String form = owner.post(OPS + "/forms", Map.of("name", "IT help", "category", "it", "fields", fields, "published", true)).text("id");

    model.replies.add(call("submit_request", Map.of("formId", form, "answers", "where: Office")));
    assertThat(none(act(ama, "Raise an IT request"))).isTrue();
    model.replies.add(call("submit_request", Map.of("formId", form, "answers", "what: Printer\nwhere: Garage")));
    assertThat(none(act(ama, "Raise an IT request: the printer, in the garage"))).isTrue();

    model.replies.add(call("submit_request", Map.of("formId", form, "answers", "what: The printer jams\nwhere: Office")));
    var card = act(ama, "Raise an IT request: the printer jams, at the office");
    assertThat(card.path("steps").get(0).path("fields").toString()).contains("What is broken: The printer jams");
    assertThat(ama.get(OPS + "/requests/mine").body()).isEmpty();
    assertThat(decide(ama, card).path("status").asString()).isEqualTo("done");
    assertThat(ama.get(OPS + "/requests/mine").body().toString()).contains("IT help: The printer jams");
  }

  @Test
  void aDraftInvoiceCopiesTheContractAndTheClientsOwnerApprovesSecond() {
    var ws = signUp("act-invoice");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "admin", null);
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String customer = owner.post(BIZ + "/crm/customers", Map.of("name", "Northwind", "ownerId", membershipOf(kofi))).text("id");
    owner.post(BIZ + "/crm/contracts", Map.of("customerId", customer, "title", "Support 2027", "valueCents", 250_000));
    String contract = owner.get(BIZ + "/crm/contracts").body().get(0).path("id").asString();

    model.replies.add(call("draft_invoice", Map.of("contractId", contract)));
    var card = act(owner, "Invoice Northwind for their support contract");
    assertThat(card.path("approvals")).hasSize(2);
    var first = decide(owner, card);
    assertThat(first.path("status").asString()).isEqualTo("waiting");
    var done = decide(kofi, first);
    assertThat(done.path("status").asString()).isEqualTo("done");
    String invoice = done.path("steps").get(0).path("undo").path("id").asString();
    var inv = owner.get(BIZ + "/crm/invoices/" + invoice).body();
    assertThat(inv.path("status").asString()).isEqualTo("draft");
    assertThat(inv.path("subtotalCents").asLong()).isEqualTo(250_000);

    // Ama doesn't work with client records: no card, and she can't see this one.
    model.replies.add(call("draft_invoice", Map.of("contractId", contract)));
    assertThat(none(act(ama, "Invoice Northwind"))).isTrue();
    assertThat(ama.get("/api/v1/ai/proposals/" + card.path("id").asString()).status()).isEqualTo(404);
  }

  @Test
  void aGuestCanSendNoneOfThese() {
    var ws = signUp("act-guest-money");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    String type = ws.owner().post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 20)).body().get(0).path("id").asString();
    model.replies.add(call("claim_expense", Map.of("amount", "10", "category", "Meals")));
    var res = guest.post("/api/v1/assistant/act", Map.of("request", "Claim 10 for lunch"));
    assertThat(res.status() != 200 || none(res.body().path("proposal"))).isTrue();
    model.replies.add(call("request_leave", Map.of("leaveTypeId", type, "from", nextMonday().toString(), "to", nextMonday().toString())));
    res = guest.post("/api/v1/assistant/act", Map.of("request", "Book a day off"));
    assertThat(res.status() != 200 || none(res.body().path("proposal"))).isTrue();
  }
}
