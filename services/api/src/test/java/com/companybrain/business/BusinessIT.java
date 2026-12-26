package com.companybrain.business;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Procurement and CRM (ADR 0034): who may do what, the order and invoice rules, and the won-deal hand-off. */
class BusinessIT extends IntegrationTest {
  private static final String B = "/api/v1/business";
  @Autowired BusinessReminders reminders;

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
  void ordersFollowTheirTiersCarryCurrencyAndTaxAndReachTheLedger() {
    var ws = signUp("proc-money");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser tomas = invite(ws, "tomas@" + ws.slug() + ".example.com", "member", null);
    String ops = "/api/v1/operations";
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Euro Desks")).body().get(0).path("id").asString();
    ws.owner().post(B + "/cost-centres", Map.of("code", "ENG", "name", "Engineering", "ownerId", membershipOf(tomas)));
    String centre = kofi.get(B + "/cost-centres").body().get(0).path("id").asString();
    ws.owner().put(ops + "/finance/approval-tiers/order", Map.of("tiers", java.util.List.of(Map.of("minCents", 0, "approver", "owner"), Map.of("minCents", 100000, "approver", "manager"))));
    assertThat(kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Desks", "amountCents", 200000, "currency", "EUR")).status()).isEqualTo(409); // no rate yet
    ws.owner().post(ops + "/finance/rate-overrides", Map.of("currency", "EUR", "rateToHome", 1.1, "fromDate", LocalDate.now().minusDays(1).toString()));

    var order = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Desks", "amountCents", 200000, "currency", "EUR", "taxRateBp", 2000)).body();
    String po = order.path("id").asString();
    assertThat(order.path("taxCents").asLong()).isEqualTo(40000);
    assertThat(order.path("homeAmountCents").asLong()).isEqualTo(264000); // (2,000 + 400 tax) EUR at 1.1
    assertThat(order.path("waitingOn").asString()).isEqualTo("owner");
    assertThat(tomas.get(ops + "/approvals").body().toString()).contains(po);
    var first = tomas.post(B + "/orders/" + po + "/decision", Map.of("approve", true)).body();
    assertThat(first.path("status").asString()).isEqualTo("submitted");
    assertThat(first.path("waitingOn").asString()).isEqualTo("manager");
    assertThat(tomas.post(B + "/orders/" + po + "/decision", Map.of("approve", true)).status()).isEqualTo(403);
    assertThat(ws.owner().post(B + "/orders/" + po + "/decision", Map.of("approve", true)).body().path("status").asString()).isEqualTo("approved");

    assertThat(ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "EU-1", "amountCents", 200000, "currency", "USD")).status()).isIn(400, 409); // the order's currency
    var bills = ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "EU-1", "amountCents", 200000, "taxRateBp", 2000)).body();
    var bill = bills.valueStream().filter(i -> i.path("number").asString().equals("EU-1")).findFirst().orElseThrow();
    assertThat(bill.path("currency").asString()).isEqualTo("EUR");
    assertThat(bill.path("taxCents").asLong()).isEqualTo(40000);
    assertThat(ws.owner().get(ops + "/approvals").body().toString()).contains(bill.path("id").asString()); // a received invoice waits for finance
    ws.owner().patch(B + "/invoices/" + bill.path("id").asString(), Map.of("status", "approved"));

    String range = "?from=" + LocalDate.now().minusDays(1) + "&to=" + LocalDate.now().plusDays(1);
    assertThat(kofi.getForText(B + "/exports/ledger" + range).status()).isEqualTo(403);
    var ledger = ws.owner().getForText(B + "/exports/ledger" + range);
    assertThat(ledger.status()).isEqualTo(200);
    assertThat(ledger.text()).contains("Reference").contains("EU-1").contains("EUR").contains("2000.00").contains("400.00").contains("2400.00").contains("2640.00");
  }

  @Test
  void anOrderNotYetApprovedBlocksItsInvoiceAndBlockedVendorsCannotBeUsed() {
    var ws = signUp("proc2");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Zed Ltd")).body().get(0).path("id").asString();
    ws.owner().post(B + "/cost-centres", Map.of("code", "OPS", "name", "Ops", "ownerId", membershipOf(ws.owner())));
    String centre = ws.owner().get(B + "/cost-centres").body().get(0).path("id").asString();
    String po = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Chairs", "amountCents", 1000)).text("id");
    // An invoice can't be held against it until it is approved.
    var early = ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "Z-1", "amountCents", 1000));
    assertThat(early.status()).isEqualTo(409);
    assertThat(early.text("code")).isEqualTo("order_not_approved");
    assertThat(ws.owner().get(B + "/invoices").body()).isEmpty();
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

  private static String customer(Workspace ws, String name) {
    return ws.owner().post(B + "/crm/customers", Map.of("name", name)).text("id");
  }

  @Test
  void aCustomersPageHoldsContactsHistoryAndFollowUps() throws Exception {
    var ws = signUp("book");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String me = membershipOf(ws.owner());
    String c = customer(ws, "Northwind");
    String other = customer(ws, "Contoso");
    String page = B + "/crm/customers/" + c;
    for (String part : new String[] {"", "/contacts", "/history", "/follow-ups"}) assertThat(kofi.get(page + part).status()).as(part).isEqualTo(403);
    assertThat(ws.owner().get(B + "/crm/customers/" + UUID.randomUUID() + "/contacts").status()).isEqualTo(404);

    ws.owner().post(page + "/contacts", Map.of("name", "Dana Brooks", "email", "dana@northwind.example.com", "main", true));
    var two = ws.owner().post(page + "/contacts", Map.of("name", "Ade Bello", "main", true)).body();
    assertThat(two.get(0).path("name").asString()).isEqualTo("Ade Bello"); // the new main contact replaces the last one
    assertThat(two.get(1).path("main").asBoolean()).isFalse();
    String dana = two.get(1).path("id").asString();
    assertThat(ws.owner().post(page + "/contacts", Map.of("name", "X", "email", "nonsense", "main", false)).status()).isEqualTo(400);
    assertThat(ws.owner().put(B + "/crm/customers/" + other + "/contacts/" + dana, Map.of("name", "Stolen", "main", false)).status()).isEqualTo(404);

    assertThat(ws.owner().post(page + "/history", Map.of("kind", "call", "body", "Wants a yearly price", "contactId", dana)).status()).isEqualTo(201);
    assertThat(ws.owner().post(page + "/history", Map.of("kind", "call", "body", "Later", "happenedAt", "2099-01-01T00:00:00Z")).status()).isEqualTo(400);
    assertThat(ws.owner().post(B + "/crm/customers/" + other + "/history", Map.of("kind", "note", "body", "x", "contactId", dana)).status()).isEqualTo(400);

    // Mail with the contact shows only from mailboxes the person can open.
    try (var con = ownerConnection(); var s = con.createStatement()) {
      String tenant = "(select tenant_id from memberships where id = '" + me + "')";
      for (var b : new String[][] {{UUID.randomUUID().toString(), me, "mine"}, {UUID.randomUUID().toString(), membershipOf(kofi), "private"}}) {
        s.execute("insert into mailboxes (id, tenant_id, address, kind, owner_id, imap_host, imap_port, username, credentials, created_by) values ('" + b[0] + "', " + tenant + ", '" + b[2] + "@" + ws.slug()
            + ".example.com', 'personal', '" + b[1] + "', 'imap.test', 993, 'u', 'sealed', '" + b[1] + "')");
        s.execute("insert into mail_threads (id, tenant_id, mailbox_id, subject, participants) values (gen_random_uuid(), " + tenant + ", '" + b[0] + "', 'Subject " + b[2] + "', '{Dana@Northwind.example.com}')");
      }
    }
    var history = ws.owner().get(page + "/history").body();
    assertThat(history).hasSize(2);
    assertThat(history.toString()).contains("Subject mine").contains("Dana Brooks").doesNotContain("Subject private");

    String project = ws.owner().post("/api/v1/work/projects", Map.of("key", "CUS", "name", "Customers")).text("id");
    var follow = ws.owner().post(page + "/follow-ups", Map.of("projectId", project, "title", "Send the price", "dueDate", LocalDate.now().toString()));
    assertThat(follow.status()).isEqualTo(201);
    assertThat(follow.body().path("items").get(0).path("key").asString()).isEqualTo("CUS-1");
    assertThat(ws.owner().get("/api/v1/work/tasks/by-key/CUS-1").text("title")).isEqualTo("Send the price"); // a real task

    var change = new HashMap<String, Object>(Map.of("name", "Northwind Ltd", "website", "northwind.example.com", "notes", "Renews in spring", "ownerId", membershipOf(kofi)));
    assertThat(ws.owner().put(page, change).status()).isEqualTo(400); // the owner must be able to open customers
    change.put("ownerId", me);
    assertThat(ws.owner().put(page, change).text("notes")).isEqualTo("Renews in spring");
    change.put("name", "Contoso");
    assertThat(ws.owner().put(page, change).status()).isEqualTo(409);

    var steps = ws.owner().post(page + "/onboarding", Map.of("title", "Send the invoice details")).body();
    assertThat(ws.owner().delete(B + "/crm/customers/" + other + "/onboarding/" + steps.get(0).path("id").asString()).status()).isEqualTo(404);
    assertThat(ws.owner().delete(page + "/onboarding/" + steps.get(0).path("id").asString()).body()).isEmpty();
  }

  @Test
  void recordsKeepFilesForThePeopleWhoMaySeeThem() {
    var ws = signUp("files");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    String c = customer(ws, "Northwind");
    String contract = ws.owner().post(B + "/crm/contracts", Map.of("customerId", c, "title", "Support", "valueCents", 5000)).body().get(0).path("id").asString();
    String on = "/api/v1/files/on/contract/" + contract;
    byte[] pdf = "%PDF signed".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    var file = ws.owner().post(on + "?name=signed.pdf&contentType=application/pdf", pdf);
    assertThat(file.status()).isEqualTo(201);
    assertThat(file.text("name")).isEqualTo("signed.pdf");
    assertThat(ws.owner().getForBytes("/api/v1/files/" + file.text("id")).bytes()).isEqualTo(pdf);
    assertThat(kofi.get(on).status()).isEqualTo(403);
    assertThat(kofi.getForBytes("/api/v1/files/" + file.text("id")).status()).isEqualTo(403);
    assertThat(kofi.delete("/api/v1/files/" + file.text("id")).status()).isEqualTo(403);
    assertThat(ws.owner().get("/api/v1/files/on/contract/" + UUID.randomUUID()).status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/files/on/nonsense/" + contract).status()).isEqualTo(404);
    assertThat(signUp("files2").owner().getForBytes("/api/v1/files/" + file.text("id")).status()).isEqualTo(404); // another workspace

    // An order's files: the requester may add one, someone who can't see the order can't.
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Acme")).body().get(0).path("id").asString();
    String centre = ws.owner().post(B + "/cost-centres", Map.of("code", "ENG", "name", "Engineering", "ownerId", membershipOf(ws.owner()))).body().get(0).path("id").asString();
    String po = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Desks", "amountCents", 100)).text("id");
    assertThat(kofi.post("/api/v1/files/on/order/" + po + "?name=quote.txt", pdf).status()).isEqualTo(201);
    assertThat(priya.get("/api/v1/files/on/order/" + po).status()).isEqualTo(404);

    assertThat(ws.owner().delete("/api/v1/files/" + file.text("id")).status()).isEqualTo(204);
    assertThat(ws.owner().get(on).body()).isEmpty();
  }

  @Test
  void financeSeesSpendingAndExportsAndCorrectsAnInvoiceBeforeItIsApproved() {
    var ws = signUp("spend");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String me = membershipOf(ws.owner());
    String dept = ws.owner().post("/api/v1/departments", Map.of("name", "Engineering")).text("id");
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "=Acme")).body().get(0).path("id").asString();
    String centre = ws.owner().post(B + "/cost-centres", Map.of("code", "ENG", "name", "Engineering", "ownerId", me, "departmentId", dept, "yearlyBudgetCents", 100000)).body().get(0).path("id").asString();
    assertThat(ws.owner().get(B + "/cost-centres").body().get(0).path("yearlyBudgetCents").asLong()).isEqualTo(100000);
    assertThat(kofi.get(B + "/cost-centres").body().get(0).path("yearlyBudgetCents").isNull()).isTrue(); // budgets are for finance and the owner
    String po = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Desks", "amountCents", 60000)).text("id");
    ws.owner().post(B + "/orders/" + po + "/decision", Map.of("approve", true));
    String inv = ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "poId", po, "number", "A-1", "amountCents", 70000)).body().get(0).path("id").asString();
    assertThat(ws.owner().patch(B + "/invoices/" + inv, Map.of("status", "disputed", "note", "Charged too much")).body().get(0).path("note").asString()).isEqualTo("Charged too much");
    assertThat(ws.owner().put(B + "/invoices/" + inv, Map.of("poId", po, "number", "A-1", "amountCents", 50000)).status()).isEqualTo(200);
    ws.owner().patch(B + "/invoices/" + inv, Map.of("status", "approved"));
    assertThat(ws.owner().put(B + "/invoices/" + inv, Map.of("number", "A-1", "amountCents", 1)).status()).isEqualTo(409);
    assertThat(ws.owner().patch(B + "/invoices/" + inv, Map.of("status", "paid")).body().get(0).path("paidOn").asString()).isNotBlank();
    ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "number", "A-2", "amountCents", 900));

    assertThat(kofi.get(B + "/spending").status()).isEqualTo(403);
    var sum = ws.owner().get(B + "/spending").body();
    assertThat(sum.path("orderedCents").asLong()).isEqualTo(60000);
    assertThat(sum.path("invoicedCents").asLong()).isEqualTo(50900);
    assertThat(sum.path("paidCents").asLong()).isEqualTo(50000);
    assertThat(sum.path("byCostCentre")).hasSize(2);
    assertThat(sum.path("byCostCentre").get(1).path("name").asString()).isEqualTo("No cost centre");
    assertThat(sum.path("byDepartment").get(0).path("name").asString()).isEqualTo("Engineering");
    assertThat(sum.path("byDepartment").get(0).path("budgetCents").asLong()).isEqualTo(100000);
    assertThat(sum.path("byMonth")).hasSize(12);

    assertThat(kofi.get(B + "/exports/invoices").status()).isEqualTo(403);
    var csv = ws.owner().getForText(B + "/exports/invoices");
    assertThat(csv.status()).isEqualTo(200);
    assertThat(csv.text()).contains("\"'=Acme\"").contains(",500.00,");
    assertThat(ws.owner().getForText(B + "/exports/orders").text()).contains("PO-1");
    assertThat(ws.owner().getForText(B + "/exports/spending").text()).contains("No cost centre");
    assertThat(ws.owner().getForText(B + "/exports/secrets").status()).isEqualTo(404);
  }

  @Test
  void endingContractsDueInvoicesAndFollowUpsAreRemindedOnce() {
    var ws = signUp("remind");
    UUID tenant = UUID.fromString(ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
    String c = customer(ws, "Northwind");
    String contract = ws.owner().post(B + "/crm/contracts", Map.of("customerId", c, "title", "Support", "valueCents", 5000)).body().get(0).path("id").asString();
    ws.owner().patch(B + "/crm/contracts/" + contract, Map.of("status", "active", "startsOn", LocalDate.now().toString(), "endsOn", LocalDate.now().plusDays(10).toString()));
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Acme")).body().get(0).path("id").asString();
    ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "number", "A-1", "amountCents", 100, "dueOn", LocalDate.now().plusDays(1).toString()));
    ws.owner().post(B + "/invoices", Map.of("vendorId", vendor, "number", "A-2", "amountCents", 100, "dueOn", LocalDate.now().plusDays(40).toString()));
    String project = ws.owner().post("/api/v1/work/projects", Map.of("key", "REM", "name", "Customers")).text("id");
    ws.owner().post(B + "/crm/customers/" + c + "/follow-ups", Map.of("projectId", project, "title", "Call Dana", "dueDate", LocalDate.now().toString()));
    for (int i = 0; i < 2; i++) {
      TenantContext.callAs(tenant, () -> {
        reminders.run();
        return null;
      });
    }
    var told = ws.owner().get("/api/v1/notifications").body().path("items").valueStream().filter(n -> n.path("type").asString().equals("reminder.due")).map(n -> n.path("title").asString()).toList();
    assertThat(told).hasSize(3).anyMatch(t -> t.contains("Support")).anyMatch(t -> t.contains("A-1")).anyMatch(t -> t.contains("Call Dana"));
  }

  @Test
  void aReceivedOrderBecomesAssets() {
    var ws = signUp("po-assets");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String vendor = ws.owner().post(B + "/vendors", Map.of("name", "Acme Supplies")).body().get(0).path("id").asString();
    ws.owner().post(B + "/cost-centres", Map.of("code", "ENG", "name", "Engineering", "ownerId", membershipOf(ws.owner())));
    String centre = ws.owner().get(B + "/cost-centres").body().get(0).path("id").asString();
    var made = kofi.post(B + "/orders", Map.of("vendorId", vendor, "costCentreId", centre, "description", "Two monitors", "amountCents", 50000)).body();
    String po = made.path("id").asString();
    ws.owner().post(B + "/orders/" + po + "/decision", Map.of("approve", true));
    var ask = Map.of("count", 2, "name", "Dell monitor", "category", "monitor");
    assertThat(ws.owner().post(B + "/orders/" + po + "/assets", ask).status()).isEqualTo(409); // not received yet
    ws.owner().patch(B + "/orders/" + po, Map.of("status", "received"));
    assertThat(kofi.post(B + "/orders/" + po + "/assets", ask).status()).isEqualTo(403);
    assertThat(ws.owner().post(B + "/orders/" + po + "/assets", Map.of("count", 0, "name", "Dell monitor")).status()).isEqualTo(400);
    var assets = ws.owner().post(B + "/orders/" + po + "/assets", ask);
    assertThat(assets.status()).isEqualTo(201);
    assertThat(assets.body()).hasSize(2);
    var one = assets.body().get(0);
    assertThat(one.path("supplier").asString()).isEqualTo("Acme Supplies");
    assertThat(one.path("costCents").asLong()).isEqualTo(25000);
    assertThat(one.path("orderNumber").asInt()).isEqualTo(made.path("number").asInt());
    assertThat(one.path("condition").asString()).isEqualTo("new");
    assertThat(ws.owner().get(B + "/orders/" + po + "/assets").body()).hasSize(2);
    assertThat(kofi.get(B + "/orders/" + po + "/assets").body()).isEmpty(); // their order, but the register is finance's
    assertThat(ws.owner().get("/api/v1/operations/assets").body()).hasSize(2);
  }
}
