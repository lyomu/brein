package com.companybrain.business;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Business documents (ADR 0047): lines on orders, invoices and claims, receiving, matching, invoices to customers and contract pages. */
class BusinessDocumentsIT extends IntegrationTest {
  private static final String B = "/api/v1/business";
  private static final String OPS = "/api/v1/operations";
  @Autowired BusinessReminders reminders;

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static Map<String, Object> line(String description, double quantity, long unitPriceCents, int taxRateBp) {
    return Map.of("description", description, "quantity", quantity, "unitPriceCents", unitPriceCents, "taxRateBp", taxRateBp);
  }

  @Test
  void ordersAreMadeOfLinesReceivedLineByLineAndInvoicedNoFurtherThanOrdered() {
    var ws = signUp("docs-po");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser tomas = invite(ws, "tomas@" + ws.slug() + ".example.com", "member", null);
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Acme", "paymentTermsDays", 14, "taxId", "GB123", "phone", "+44 20 0000")).body().get(0).path("id").asString();
    assertThat(ws.owner().get(B + "/vendors").body().get(0).path("paymentTermsDays").asInt()).isEqualTo(14);
    ws.owner().post(B + "/cost-centres", Map.of("code", "ENG", "name", "Engineering", "ownerId", membershipOf(tomas)));
    String centre = kofi.get(B + "/cost-centres").body().get(0).path("id").asString();

    var made = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "New starters", "vendorReference", "Q-77",
        "expectedOn", LocalDate.now().plusDays(7).toString(), "deliveryAddress", "1 High Street",
        "lines", List.of(line("Laptop", 2, 100000, 2000), line("Dock", 2, 15050, 0))));
    assertThat(made.status()).isEqualTo(201);
    var po = made.body();
    String id = po.path("id").asString();
    assertThat(po.path("amountCents").asLong()).isEqualTo(230100); // 200,000 + 30,100
    assertThat(po.path("taxCents").asLong()).isEqualTo(40000); // 20% on the laptops only
    assertThat(po.path("lines")).hasSize(2);
    assertThat(po.path("canEdit").asBoolean()).isTrue();

    // Changing a waiting order starts its approvals again, with the new total.
    var edited = kofi.put(B + "/orders/" + id, Map.of("vendorId", vendor, "costCentreId", centre, "description", "New starters",
        "lines", List.of(line("Laptop", 3, 100000, 2000), line("Dock", 3, 15050, 0)))).body();
    assertThat(edited.path("amountCents").asLong()).isEqualTo(345150);
    assertThat(edited.path("status").asString()).isEqualTo("submitted");
    assertThat(tomas.post(B + "/orders/" + id + "/decision", Map.of("approve", true)).text("status")).isEqualTo("approved");
    assertThat(kofi.put(B + "/orders/" + id, Map.of("vendorId", vendor, "costCentreId", centre, "description", "x", "lines", List.of(line("x", 1, 1, 0)))).status()).isEqualTo(409);

    var lines = ws.owner().get(B + "/orders/" + id).body().path("lines");
    String laptop = lines.get(0).path("id").asString();
    String dock = lines.get(1).path("id").asString();
    var part = ws.owner().post(B + "/orders/" + id + "/receive", Map.of("lines", List.of(Map.of("lineId", laptop, "quantity", 3), Map.of("lineId", dock, "quantity", 1)))).body();
    assertThat(part.path("status").asString()).isEqualTo("approved"); // two docks still to come
    assertThat(part.path("lines").get(1).path("receivedQuantity").asDouble()).isEqualTo(1.0);
    assertThat(ws.owner().post(B + "/orders/" + id + "/receive", Map.of("lines", List.of(Map.of("lineId", dock, "quantity", 3)))).status()).isEqualTo(409); // more than ordered
    var all = ws.owner().post(B + "/orders/" + id + "/receive", Map.of("lines", List.of(Map.of("lineId", dock, "quantity", 2)))).body();
    assertThat(all.path("status").asString()).isEqualTo("received");
    assertThat(all.path("receivedAt").isNull()).isFalse();

    // An invoice line tied to an order line can't bill past what was ordered.
    LocalDate issued = LocalDate.now().minusDays(1);
    var first = ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", id, "number", "A-1", "issuedOn", issued.toString(),
        "lines", List.of(Map.of("poLineId", laptop, "description", "Laptop", "quantity", 2, "unitPriceCents", 100000, "taxRateBp", 2000))));
    assertThat(first.status()).isEqualTo(201);
    var inv = ws.owner().get(B + "/invoices").body().get(0);
    assertThat(inv.path("dueOn").asString()).isEqualTo(issued.plusDays(14).toString()); // the vendor's terms
    assertThat(inv.path("taxCents").asLong()).isEqualTo(40000);
    var over = ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", id, "number", "A-2",
        "lines", List.of(Map.of("poLineId", laptop, "description", "Laptop", "quantity", 2, "unitPriceCents", 100000, "taxRateBp", 2000))));
    assertThat(over.status()).isEqualTo(409);
    assertThat(over.text("code")).isEqualTo("over_order");
    assertThat(ws.owner().get(B + "/orders/" + id).body().path("lines").get(0).path("invoicedQuantity").asDouble()).isEqualTo(2.0);

    // Paying records when, how and the reference; an invoiced order can't be cancelled.
    String invId = inv.path("id").asString();
    ws.owner().patch(B + "/invoices/" + invId, Map.of("status", "approved"));
    var paid = ws.owner().patch(B + "/invoices/" + invId, Map.of("status", "paid", "paidOn", LocalDate.now().toString(), "paymentMethod", "bank_transfer", "paymentReference", "BACS-1"));
    assertThat(paid.status()).isEqualTo(200);
    var one = ws.owner().get(B + "/invoices/" + invId).body();
    assertThat(one.path("paymentReference").asString()).isEqualTo("BACS-1");
    assertThat(one.path("lines").get(0).path("poLineId").asString()).isEqualTo(laptop);
    assertThat(kofi.post(B + "/orders/" + id + "/cancel", Map.of()).status()).isEqualTo(409);
  }

  @Test
  void aWaitingOrderCanBeCancelledByWhoeverAskedForIt() {
    var ws = signUp("docs-cancel");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Acme")).body().get(0).path("id").asString();
    ws.owner().post(B + "/cost-centres", Map.of("code", "OPS", "name", "Ops", "ownerId", membershipOf(ws.owner())));
    String centre = kofi.get(B + "/cost-centres").body().get(0).path("id").asString();
    String id = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Chairs", "lines", List.of(line("Chair", 4, 9900, 0)))).text("id");
    assertThat(zed.post(B + "/orders/" + id + "/cancel", Map.of()).status()).isIn(403, 404);
    var cancelled = kofi.post(B + "/orders/" + id + "/cancel", Map.of("note", "Found some")).body();
    assertThat(cancelled.path("status").asString()).isEqualTo("cancelled");
    assertThat(ws.owner().post(B + "/orders/" + id + "/decision", Map.of("approve", true)).status()).isEqualTo(409);
  }

  @Test
  void customersAreInvoicedFromAnAcceptedQuoteIssuedPaidOrVoidedAndRemindedOnceWhenLate() throws Exception {
    var ws = signUp("docs-inv");
    UUID tenant = UUID.fromString(ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String c = ws.owner().post(B + "/crm/customers", Map.of("name", "Northwind", "email", "ap@northwind.example.com", "address", "2 Low Road", "industry", "Retail")).text("id");
    assertThat(ws.owner().get(B + "/crm/customers/" + c).body().path("industry").asString()).isEqualTo("Retail");
    String product = ws.owner().post(B + "/crm/products", Map.of("name", "Seat", "unitPriceCents", 2000, "unit", "seat", "taxRateBp", 2000)).body().get(0).path("id").asString();
    assertThat(ws.owner().get(B + "/crm/products").body().get(0).path("unit").asString()).isEqualTo("seat");
    var deals = ws.owner().post(B + "/crm/opportunities", Map.of("customerId", c, "name", "Annual", "amountCents", 1)).body();
    String deal = deals.get(0).path("id").asString();
    String q = ws.owner().post(B + "/crm/opportunities/" + deal + "/quotes", Map.of()).text("id");
    ws.owner().put(B + "/crm/quotes/" + q, Map.of("title", "Annual plan", "validUntil", LocalDate.now().plusDays(30).toString(), "taxRateBp", 1000, "terms", "30 days",
        "lines", List.of(Map.of("productId", product, "quantity", 5, "unitPriceCents", 2000, "discountBp", 0))));
    assertThat(ws.owner().post(B + "/crm/invoices", Map.of("quoteId", q)).status()).isEqualTo(409); // not accepted yet
    ws.owner().post(B + "/crm/quotes/" + q + "/send", Map.of());
    ws.owner().post(B + "/crm/quotes/" + q + "/accept", Map.of("markWon", true));

    assertThat(kofi.post(B + "/crm/invoices", Map.of("quoteId", q)).status()).isEqualTo(403);
    var draft = ws.owner().post(B + "/crm/invoices", Map.of("quoteId", q));
    assertThat(draft.status()).isEqualTo(201);
    String inv = draft.text("id");
    assertThat(draft.body().path("number").asInt()).isEqualTo(1);
    assertThat(draft.body().path("lines")).hasSize(1);
    assertThat(draft.body().path("totalCents").asLong()).isEqualTo(11000); // 10,000 + 10%
    assertThat(draft.body().path("terms").asString()).isEqualTo("30 days");
    assertThat(draft.body().path("billTo").path("address").asString()).isEqualTo("2 Low Road");
    assertThat(ws.owner().post(B + "/crm/invoices/" + inv + "/pay", Map.of()).status()).isEqualTo(409); // issue first
    assertThat(ws.owner().post(B + "/crm/invoices/" + inv + "/void", Map.of()).status()).isEqualTo(409); // drafts are deleted, not voided

    var issued = ws.owner().post(B + "/crm/invoices/" + inv + "/issue", Map.of()).body();
    assertThat(issued.path("status").asString()).isEqualTo("issued");
    assertThat(issued.path("dueOn").asString()).isEqualTo(LocalDate.now().plusDays(30).toString());
    assertThat(ws.owner().put(B + "/crm/invoices/" + inv, Map.of("title", "Changed")).status()).isEqualTo(409); // issued lines are fixed
    assertThat(ws.owner().get(B + "/crm/customers/" + c).body().path("outstandingCents").asLong()).isEqualTo(11000);

    // Late and unpaid: its customer's owner hears once.
    try (var conn = ownerConnection(); var s = conn.prepareStatement("update crm_invoices set due_on = current_date - 3 where id = ?")) {
      s.setObject(1, UUID.fromString(inv));
      s.executeUpdate();
    }
    assertThat(ws.owner().get(B + "/crm/invoices").body().get(0).path("overdue").asBoolean()).isTrue();
    for (int i = 0; i < 2; i++) {
      TenantContext.callAs(tenant, () -> {
        reminders.run();
        return null;
      });
    }
    var told = ws.owner().get("/api/v1/notifications").body().path("items").valueStream().map(n -> n.path("title").asString()).filter(t -> t.contains("INV-0001")).toList();
    assertThat(told).hasSize(1);

    var paid = ws.owner().post(B + "/crm/invoices/" + inv + "/pay", Map.of("paidOn", LocalDate.now().toString(), "reference", "FPS-9")).body();
    assertThat(paid.path("status").asString()).isEqualTo("paid");
    assertThat(paid.path("paymentReference").asString()).isEqualTo("FPS-9");
    assertThat(ws.owner().post(B + "/crm/invoices/" + inv + "/void", Map.of()).status()).isEqualTo(409); // paid can't be voided
    var after = ws.owner().get(B + "/crm/customers/" + c).body();
    assertThat(after.path("paidCents").asLong()).isEqualTo(11000);
    assertThat(after.path("outstandingCents").asLong()).isZero();

    // From a contract: one line for its value. A blank one can be voided once issued.
    String contract = ws.owner().get(B + "/crm/contracts").body().get(0).path("id").asString(); // drafted when the deal was won
    var fromContract = ws.owner().post(B + "/crm/invoices", Map.of("contractId", contract)).body();
    assertThat(fromContract.path("lines")).hasSize(1);
    assertThat(fromContract.path("contractId").asString()).isEqualTo(contract);
    String blank = ws.owner().post(B + "/crm/invoices", Map.of("customerId", c)).text("id");
    ws.owner().put(B + "/crm/invoices/" + blank, Map.of("title", "Extra", "lines", List.of(Map.of("description", "Training", "quantity", 1, "unitPriceCents", 5000, "discountBp", 0))));
    ws.owner().post(B + "/crm/invoices/" + blank + "/issue", Map.of());
    assertThat(ws.owner().post(B + "/crm/invoices/" + blank + "/void", Map.of()).body().path("status").asString()).isEqualTo("void");
  }

  @Test
  void contractsHaveTheirOwnPageAndRenewIntoTheNextOne() {
    var ws = signUp("docs-contract");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String c = ws.owner().post(B + "/crm/customers", Map.of("name", "Contoso")).text("id");
    String k = ws.owner().post(B + "/crm/contracts", Map.of("customerId", c, "title", "Support", "valueCents", 120000, "autoRenew", true, "noticeDays", 60, "notes", "Signed by Dana"))
        .body().get(0).path("id").asString();
    var page = ws.owner().get(B + "/crm/contracts/" + k);
    assertThat(page.status()).isEqualTo(200);
    assertThat(page.body().path("noticeDays").asInt()).isEqualTo(60);
    assertThat(page.body().path("autoRenew").asBoolean()).isTrue();
    assertThat(kofi.get(B + "/crm/contracts/" + k).status()).isEqualTo(403);
    assertThat(ws.owner().post(B + "/crm/contracts/" + k + "/renew", Map.of()).status()).isEqualTo(409); // a draft isn't renewed

    LocalDate start = LocalDate.now().minusDays(364);
    ws.owner().patch(B + "/crm/contracts/" + k, Map.of("status", "active", "startsOn", start.toString(), "endsOn", LocalDate.now().toString()));
    var next = ws.owner().post(B + "/crm/contracts/" + k + "/renew", Map.of()).body();
    assertThat(next.path("status").asString()).isEqualTo("draft");
    assertThat(next.path("startsOn").asString()).isEqualTo(LocalDate.now().plusDays(1).toString());
    assertThat(next.path("renewedFromId").asString()).isEqualTo(k);
    assertThat(ws.owner().get(B + "/crm/contracts/" + k).body().path("renewedById").asString()).isEqualTo(next.path("id").asString());
    assertThat(ws.owner().post(B + "/crm/contracts/" + k + "/renew", Map.of()).status()).isEqualTo(409); // only once

    String lead = ws.owner().post(B + "/crm/leads", Map.of("name", "Dana", "email", "dana@contoso.example.com")).body().get(0).path("id").asString();
    var detail = ws.owner().get(B + "/crm/leads/" + lead).body();
    assertThat(detail.path("lead").path("name").asString()).isEqualTo("Dana");
    assertThat(detail.path("mail").isArray()).isTrue();
    assertThat(kofi.get(B + "/crm/leads/" + lead).status()).isEqualTo(403);
  }

  @Test
  void expenseClaimsAreItemisedChangedWhileWaitingSentAgainAfterADeclineAndPaidWithAReference() {
    var ws = signUp("docs-exp");
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    var claim = zed.post(OPS + "/expenses", Map.of("currency", "USD", "spentOn", LocalDate.now().minusDays(2).toString(), "merchant", "Rail Co",
        "lines", List.of(Map.of("category", "Travel", "description", "Train", "amountCents", 4500, "taxCents", 0), Map.of("category", "Meals", "amountCents", 1200, "taxCents", 200))));
    assertThat(claim.status()).isEqualTo(201);
    var x = claim.body();
    String id = x.path("id").asString();
    assertThat(x.path("amountCents").asLong()).isEqualTo(5700);
    assertThat(x.path("taxCents").asLong()).isEqualTo(200);
    assertThat(x.path("category").asString()).isEqualTo("Several");
    assertThat(x.path("merchant").asString()).isEqualTo("Rail Co");
    assertThat(x.path("canEdit").asBoolean()).isTrue();
    assertThat(zed.post(OPS + "/expenses", Map.of("lines", List.of(Map.of("category", "Meals", "amountCents", 100, "taxCents", 200)))).status()).isEqualTo(400); // tax over the amount

    var edited = zed.put(OPS + "/expenses/" + id, Map.of("merchant", "Rail Co", "lines", List.of(Map.of("category", "Travel", "amountCents", 4500)))).body();
    assertThat(edited.path("amountCents").asLong()).isEqualTo(4500);
    assertThat(edited.path("category").asString()).isEqualTo("Travel");
    assertThat(ws.owner().put(OPS + "/expenses/" + id, Map.of("lines", List.of(Map.of("category", "Travel", "amountCents", 1)))).status()).isIn(403, 409); // only the claimant

    assertThat(ws.owner().post(OPS + "/expenses/" + id + "/decision", Map.of("approve", false, "note", "Which train?")).status()).isEqualTo(200);
    var declined = zed.get(OPS + "/expenses/" + id).body().path("expense");
    assertThat(declined.path("canResubmit").asBoolean()).isTrue();
    assertThat(zed.put(OPS + "/expenses/" + id, Map.of("lines", List.of(Map.of("category", "Travel", "amountCents", 4500)))).status()).isEqualTo(409); // decided
    var again = zed.post(OPS + "/expenses/" + id + "/resubmit", Map.of("merchant", "Rail Co", "description", "London to Leeds", "lines", List.of(Map.of("category", "Travel", "amountCents", 4500)))).body();
    assertThat(again.path("status").asString()).isEqualTo("pending");

    assertThat(ws.owner().post(OPS + "/expenses/" + id + "/decision", Map.of("approve", true)).status()).isEqualTo(200);
    var paid = ws.owner().post(OPS + "/expenses/" + id + "/paid", Map.of("paidOn", LocalDate.now().toString(), "reference", "PAY-12")).body();
    assertThat(paid.path("status").asString()).isEqualTo("paid");
    assertThat(paid.path("paymentReference").asString()).isEqualTo("PAY-12");

    String other = zed.post(OPS + "/expenses", Map.of("lines", List.of(Map.of("category", "Books", "amountCents", 2000)))).text("id");
    assertThat(zed.post(OPS + "/expenses/" + other + "/withdraw", Map.of()).body().path("status").asString()).isEqualTo("withdrawn");
    assertThat(ws.owner().post(OPS + "/expenses/" + other + "/decision", Map.of("approve", true)).status()).isEqualTo(409);
  }
}
