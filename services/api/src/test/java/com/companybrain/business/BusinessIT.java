package com.companybrain.business;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Procurement and CRM (ADR 0034): who may do what, the order and invoice rules, and the won-deal hand-off. */
class BusinessIT extends IntegrationTest {
  private static final String B = "/api/v1/business";

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void ordersAreDecidedByTheCostCentreOwnerOrFinanceAndInvoicesFollowTheOrder() {
    var ws = signUp("proc");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser tomas = invite(ws, "tomas@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(kofi.post(B + "/vendors", Map.of("name", "Acme Supplies")).status()).isEqualTo(403);
    assertThat(guest.get(B + "/vendors").status()).isEqualTo(403);
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Acme Supplies", "contactEmail", "sales@acme.example.com")).body().get(0).path("id").asString();
    assertThat(ws.owner().post(B + "/vendors", Map.of("name", "Acme Supplies")).status()).isEqualTo(409);
    ws.owner().post(B + "/cost-centres", Map.of("code", "ENG", "name", "Engineering", "ownerId", membershipOf(tomas)));
    String centre = kofi.get(B + "/cost-centres").body().get(0).path("id").asString();

    var made = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Ten monitors", "amountCents", 500000));
    assertThat(made.status()).isEqualTo(201);
    String po = made.text("id");
    assertThat(kofi.post(B + "/orders/" + po + "/decision", Map.of("approve", true)).status()).isEqualTo(403); // not their own
    assertThat(guest.get(B + "/orders").status()).isEqualTo(403);
    assertThat(tomas.get(B + "/orders").body()).hasSize(1); // the cost centre's owner sees it
    var approved = tomas.post(B + "/orders/" + po + "/decision", Map.of("approve", true, "note", "Go ahead"));
    assertThat(approved.status()).isEqualTo(200);
    assertThat(approved.text("status")).isEqualTo("approved");
    assertThat(tomas.post(B + "/orders/" + po + "/decision", Map.of("approve", false)).status()).isEqualTo(409);

    assertThat(tomas.get(B + "/invoices").status()).isEqualTo(403); // invoices belong to finance
    String inv = ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "INV-1", "amountCents", 500000)).body().get(0).path("id").asString();
    assertThat(ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "INV-1", "amountCents", 1)).status()).isEqualTo(409);
    assertThat(ws.owner().patch(B + "/invoices/" + inv, Map.of("status", "paid")).status()).isEqualTo(409); // approve first
    assertThat(ws.owner().patch(B + "/invoices/" + inv, Map.of("status", "approved")).status()).isEqualTo(200);
    ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "INV-2", "amountCents", 100));
    var over = ws.owner().get(B + "/invoices").body();
    assertThat(over.toString()).contains("\"overOrder\":true");
    assertThat(ws.owner().patch(B + "/orders/" + po, Map.of("status", "received")).status()).isEqualTo(200);
  }

  @Test
  void anOrderNotYetApprovedBlocksItsInvoiceAndBlockedVendorsCannotBeUsed() {
    var ws = signUp("proc2");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Zed Ltd")).body().get(0).path("id").asString();
    ws.owner().post(B + "/cost-centres", Map.of("code", "OPS", "name", "Ops", "ownerId", membershipOf(ws.owner())));
    String centre = ws.owner().get(B + "/cost-centres").body().get(0).path("id").asString();
    String po = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Chairs", "amountCents", 1000)).text("id");
    String inv = ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "Z-1", "amountCents", 1000)).body().get(0).path("id").asString();
    assertThat(ws.owner().patch(B + "/invoices/" + inv, Map.of("status", "approved")).status()).isEqualTo(409);
    ws.owner().patch(B + "/vendors/" + vendor, Map.of("status", "blocked"));
    assertThat(kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "More", "amountCents", 5)).status()).isEqualTo(409);
  }

  @Test
  void crmIsForPeopleWithThePermissionAndAWonDealDraftsItsContractAndOnboarding() {
    var ws = signUp("crm");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get(B + "/crm/leads").status()).isEqualTo(403);
    assertThat(kofi.get(B + "/crm/customers").status()).isEqualTo(403);
    String lead = ws.owner().post(B + "/crm/leads", Map.of("name", "Dana Brooks", "company", "Northwind", "email", "dana@northwind.example.com", "source", "event")).body().get(0).path("id").asString();
    assertThat(ws.owner().patch(B + "/crm/leads/" + lead, Map.of("status", "qualified")).status()).isEqualTo(200);
    var customer = ws.owner().post(B + "/crm/leads/" + lead + "/convert", Map.of());
    assertThat(customer.status()).isEqualTo(200);
    assertThat(customer.text("name")).isEqualTo("Northwind");
    assertThat(ws.owner().post(B + "/crm/leads/" + lead + "/convert", Map.of()).status()).isEqualTo(409);
    String cid = customer.text("id");
    String opp = ws.owner().post(B + "/crm/opportunities", Map.of("customerId", cid, "name", "Annual plan", "amountCents", 1200000)).body().get(0).path("id").asString();
    assertThat(ws.owner().get(B + "/crm/contracts").body()).isEmpty();
    ws.owner().patch(B + "/crm/opportunities/" + opp, Map.of("status", "won"));
    var contracts = ws.owner().get(B + "/crm/contracts").body();
    assertThat(contracts).hasSize(1);
    assertThat(contracts.get(0).path("status").asString()).isEqualTo("draft");
    var steps = ws.owner().get(B + "/crm/customers/" + cid + "/onboarding").body();
    assertThat(steps).hasSize(4);
    assertThat(ws.owner().patch(B + "/crm/onboarding/" + steps.get(0).path("id").asString(), Map.of("done", true)).status()).isEqualTo(200);
    assertThat(ws.owner().get(B + "/crm/pipeline").body().path("wonCents").asLong()).isEqualTo(1200000);
    String contract = contracts.get(0).path("id").asString();
    assertThat(ws.owner().patch(B + "/crm/contracts/" + contract, Map.of("status", "active")).status()).isEqualTo(400); // dates needed
    assertThat(ws.owner().patch(B + "/crm/contracts/" + contract, Map.of("status", "active", "startsOn", "2026-01-01", "endsOn", "2026-12-31")).status()).isEqualTo(200);
  }
}
