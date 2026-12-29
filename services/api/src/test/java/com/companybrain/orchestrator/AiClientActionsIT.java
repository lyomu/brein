package com.companybrain.orchestrator;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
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
 * Clients and knowledge as AI actions (AA-1, ADR 0054), with the scripted stand-in model from
 * {@link AiActionsIT}: a customer's owner approves second, a quote uses catalogue prices worked out by
 * the quotes service, a page is the person's draft with its text waiting for the editor, and nobody
 * gets a card for what they couldn't do by hand.
 */
@Import(AiActionsIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.chat=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a"})
class AiClientActionsIT extends IntegrationTest {
  private static final String B = "/api/v1/business/crm";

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

  private static Browser.Response decide(Browser who, JsonNode card) {
    return who.post("/api/v1/ai/proposals/" + card.path("id").asString() + "/decision", Map.of("approve", true, "version", card.path("version").asInt()));
  }

  @Test
  void aContactOnSomeoneElsesCustomerWaitsForTheirApproval() {
    var ws = signUp("act-contact");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "admin", null);
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String customer = owner.post(B + "/customers", Map.of("name", "Northwind", "ownerId", membershipOf(kofi))).text("id");

    model.replies.add(call("add_contact", Map.of("customerId", customer, "name", "Dana Reyes", "email", "dana@northwind.test", "jobTitle", "Buyer")));
    var card = act(owner, "Add Dana Reyes, buyer, dana@northwind.test, to Northwind");
    assertThat(card.path("approvals")).hasSize(2);
    assertThat(card.path("steps").get(0).path("fields").toString()).contains("Northwind", "Dana Reyes");

    var first = decide(owner, card);
    assertThat(first.body().path("status").asString()).isEqualTo("waiting");
    assertThat(owner.get(B + "/customers/" + customer + "/contacts").body().toString()).doesNotContain("Dana Reyes");
    assertThat(decide(kofi, first.body()).body().path("status").asString()).isEqualTo("done");
    assertThat(owner.get(B + "/customers/" + customer + "/contacts").body().toString()).contains("Dana Reyes");

    // Ama doesn't work with client records: she gets no card, and can't see this one.
    model.replies.add(call("add_contact", Map.of("customerId", customer, "name", "Someone")));
    assertThat(none(act(ama, "Add Someone to Northwind"))).isTrue();
    assertThat(ama.get("/api/v1/ai/proposals/" + card.path("id").asString()).status()).isEqualTo(404);
  }

  @Test
  void aQuoteUsesCataloguePricesAndTheQuotesServiceWorksOutTheAmounts() {
    var ws = signUp("act-quote");
    var owner = ws.owner();
    String customer = owner.post(B + "/customers", Map.of("name", "Contoso")).text("id");
    String product = owner.post(B + "/products", Map.of("name", "Standing desk", "unitPriceCents", 2000, "unit", "desk", "taxRateBp", 2000)).body().get(0)
        .path("id").asString();
    String deal = owner.post(B + "/opportunities", Map.of("customerId", customer, "name", "Office fit-out", "amountCents", 1)).body().get(0).path("id").asString();

    // A product that isn't in the catalogue gets no card.
    model.replies.add(call("create_quote", Map.of("opportunityId", deal, "productIds", UUID.randomUUID() + " x 40")));
    assertThat(none(act(owner, "Quote forty desks for Contoso"))).isTrue();

    model.replies.add(call("create_quote", Map.of("opportunityId", deal, "productIds", product + " x 40")));
    var card = act(owner, "Quote forty standing desks for Contoso");
    assertThat(card.path("steps").get(0).path("fields").toString()).contains("Standing desk × 40");
    var done = decide(owner, card).body();
    assertThat(done.path("status").asString()).isEqualTo("done");
    String quote = done.path("steps").get(0).path("undo").path("id").asString();
    var q = owner.get(B + "/quotes/" + quote).body();
    assertThat(q.path("status").asString()).isEqualTo("draft");
    assertThat(q.path("totalCents").asLong()).isEqualTo(96_000);
  }

  @Test
  void aPageIsThePersonsDraftWithItsTextWaitingForTheEditor() {
    var ws = signUp("act-page");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    model.replies.add(call("create_page", Map.of("title", "Onboarding checklist", "body", "# First week\n\n- Laptop\n- Accounts")));
    var card = act(owner, "Make an onboarding checklist page: laptop and accounts in the first week");
    var done = decide(owner, card).body();
    assertThat(done.path("status").asString()).isEqualTo("done");
    String page = done.path("steps").get(0).path("undo").path("id").asString();
    var p = owner.get("/api/v1/wiki/pages/" + page).body();
    assertThat(p.path("draft").asBoolean()).isTrue();
    assertThat(p.path("seed").asString()).contains("# First week");
    assertThat(kofi.get("/api/v1/wiki/pages/" + page).status()).isEqualTo(404);
  }

  @Test
  void aDecisionIsRecordedOnlyAfterApproval() {
    var ws = signUp("act-decision");
    var owner = ws.owner();
    model.replies.add(call("record_decision", Map.of("title", "Move the launch to March", "rationale", "The venue is free then")));
    var card = act(owner, "We decided to move the launch to March because the venue is free then. Record it.");
    assertThat(owner.get("/api/v1/meetings/decisions").body().toString()).doesNotContain("Move the launch to March");
    assertThat(decide(owner, card).body().path("status").asString()).isEqualTo("done");
    assertThat(owner.get("/api/v1/meetings/decisions").body().toString()).contains("Move the launch to March");
  }

  @Test
  void aClientDocumentComesOnlyFromTheCompanysTemplateAndShowsWhatIsStillToBeConfirmed() {
    var ws = signUp("act-document");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "admin", null);
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String customer = owner.post(B + "/customers", Map.of("name", "Northwind", "ownerId", membershipOf(kofi))).text("id");
    String template = owner.post(B + "/document-templates", Map.of("name", "Service agreement", "makesContract", true, "setsResponseTargets", true,
        "body", "{{client}} gets a reply within {{first_response}}, {{support_hours}}. Credits: {{service credits}}.")).text("id");

    // Without a template there is nothing to fill: no card.
    model.replies.add(call("create_client_document", Map.of("customerId", customer, "templateId", UUID.randomUUID().toString())));
    assertThat(none(act(owner, "Write an SLA for Northwind"))).isTrue();

    var input = new java.util.HashMap<String, Object>();
    input.put("customerId", customer);
    input.put("templateId", template);
    input.put("firstResponse", "4 hours");
    input.put("supportHours", "Mon-Fri 08:00-17:00");
    input.put("timeZone", "Africa/Nairobi");
    input.put("startsOn", "2027-01-04");
    model.replies.add(call("create_client_document", input));
    var card = act(owner, "Create an SLA for Northwind: 4 hour first response, Mon-Fri 08:00-17:00 Nairobi time, from 4 January 2027");
    var step = card.path("steps").get(0);
    assertThat(step.path("preview").asString()).contains("Northwind gets a reply within 4 hours", "[to be confirmed: service credits]");
    assertThat(card.path("approvals")).hasSize(2);
    assertThat(owner.get(B + "/customers/" + customer + "/documents").body()).isEmpty();

    // The person fills a field on the card; the edited version is what runs.
    var edited = new java.util.HashMap<String, Object>(input);
    edited.put("fields", "service credits: 5% per missed target");
    var put = owner.put("/api/v1/ai/proposals/" + card.path("id").asString(), Map.of("version", card.path("version").asInt(),
        "steps", List.of(Map.of("position", 1, "included", true, "input", edited))));
    assertThat(put.status()).as(put.body().toString()).isEqualTo(200);
    assertThat(put.body().path("steps").get(0).path("preview").asString()).contains("5% per missed target");

    // Ama can't work with client records, so she can't see it.
    assertThat(ama.get("/api/v1/ai/proposals/" + card.path("id").asString()).status()).isEqualTo(404);

    var first = decide(owner, put.body()).body();
    assertThat(first.path("status").asString()).isEqualTo("waiting");
    var done = decide(kofi, first).body();
    assertThat(done.path("status").asString()).isEqualTo("done");
    var docs = owner.get(B + "/customers/" + customer + "/documents").body();
    assertThat(docs).hasSize(1);
    assertThat(docs.get(0).path("body").asString()).contains("5% per missed target");
    // The targets wait for a person to mark the contract active.
    assertThat(docs.get(0).path("contractStatus").asString()).isEqualTo("draft");
    assertThat(docs.get(0).path("targets").path("status").asString()).isEqualTo("draft");
    // Approved twice still makes one.
    decide(kofi, done);
    assertThat(owner.get(B + "/customers/" + customer + "/documents").body()).hasSize(1);
  }
}
