package com.companybrain.business;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Finishing the CRM (ADR 0044): removing and archiving, converting into existing customers, quotes, import, export and search. */
class CrmIT extends IntegrationTest {
  private static final String B = "/api/v1/business/crm";

  private static String customer(Workspace ws, String name) {
    return ws.owner().post(B + "/customers", Map.of("name", name)).text("id");
  }

  private static String deal(Workspace ws, String customerId, String name, long cents) {
    var all = ws.owner().post(B + "/opportunities", Map.of("customerId", customerId, "name", name, "amountCents", cents)).body();
    return all.valueStream().filter(o -> o.path("name").asString().equals(name)).findFirst().orElseThrow().path("id").asString();
  }

  private long count(String sql) throws Exception {
    try (var c = ownerConnection(); var s = c.createStatement(); var r = s.executeQuery(sql)) {
      r.next();
      return r.getLong(1);
    }
  }

  @Test
  void recordsAreRemovedOnlyWhenNothingDependsOnThemAndCustomersArchive() {
    var ws = signUp("crmlife");
    String lead = ws.owner().post(B + "/leads", Map.of("name", "Dana Brooks", "company", "Northwind")).body().get(0).path("id").asString();
    assertThat(ws.owner().delete(B + "/leads/" + lead).body()).isEmpty();
    assertThat(ws.owner().delete(B + "/leads/" + lead).status()).isEqualTo(404);

    String c = customer(ws, "Northwind");
    String open = deal(ws, c, "Annual plan", 100_000);
    assertThat(ws.owner().post(B + "/customers/" + c + "/archive", Map.of()).status()).isEqualTo(409); // an open deal
    ws.owner().patch(B + "/opportunities/" + open, Map.of("status", "won"));
    assertThat(ws.owner().delete(B + "/opportunities/" + open).status()).isEqualTo(409); // its contract came from it
    String contract = ws.owner().get(B + "/contracts").body().get(0).path("id").asString();
    ws.owner().patch(B + "/contracts/" + contract, Map.of("status", "active", "startsOn", LocalDate.now().toString(), "endsOn", LocalDate.now().plusYears(1).toString()));
    assertThat(ws.owner().delete(B + "/contracts/" + contract).status()).isEqualTo(409); // only drafts
    assertThat(ws.owner().post(B + "/customers/" + c + "/archive", Map.of()).status()).isEqualTo(409); // an active contract
    ws.owner().patch(B + "/contracts/" + contract, Map.of("status", "terminated"));

    var archived = ws.owner().post(B + "/customers/" + c + "/archive", Map.of());
    assertThat(archived.status()).isEqualTo(200);
    assertThat(archived.body().path("archived").asBoolean()).isTrue();
    assertThat(ws.owner().get(B + "/customers").body()).isEmpty();
    assertThat(ws.owner().get(B + "/customers?archived=true").body()).hasSize(1);
    assertThat(ws.owner().get(B + "/customers/" + c).status()).isEqualTo(200); // the page still opens
    assertThat(ws.owner().post(B + "/opportunities", Map.of("customerId", c, "name", "More", "amountCents", 1)).status()).isEqualTo(409);
    assertThat(ws.owner().post(B + "/contracts", Map.of("customerId", c, "title", "More", "valueCents", 1)).status()).isEqualTo(409);
    assertThat(ws.owner().post(B + "/customers/" + c + "/restore", Map.of()).body().path("archived").asBoolean()).isFalse();

    String draft = ws.owner().post(B + "/contracts", Map.of("customerId", c, "title", "Extra", "valueCents", 5)).body().valueStream()
        .filter(k -> k.path("title").asString().equals("Extra")).findFirst().orElseThrow().path("id").asString();
    ws.owner().post("/api/v1/files/on/contract/" + draft + "?name=x.txt", "x".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    assertThat(ws.owner().delete(B + "/contracts/" + draft).status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/files/on/contract/" + draft).status()).isEqualTo(404);

    String gone = deal(ws, c, "Mistake", 10);
    assertThat(ws.owner().delete(B + "/opportunities/" + gone).status()).isEqualTo(200);
  }

  @Test
  void aLeadJoinsAnExistingCustomerWithAFirstDealAndLostDealsSayWhy() {
    var ws = signUp("crmconv");
    String c = customer(ws, "Northwind");
    ws.owner().post(B + "/customers/" + c + "/contacts", Map.of("name", "Ade Bello", "email", "ade@northwind.example.com", "main", true));
    String lead = ws.owner().post(B + "/leads", Map.of("name", "Dana Brooks", "company", "Northwind", "email", "dana@northwind.example.com")).body().get(0).path("id").asString();
    assertThat(ws.owner().post(B + "/leads/" + lead + "/convert", Map.of()).status()).isEqualTo(409); // the name is taken
    var joined = ws.owner().post(B + "/leads/" + lead + "/convert", Map.of("customerId", c, "opportunity", Map.of("name", "Pilot", "amountCents", 50_000)));
    assertThat(joined.status()).isEqualTo(200);
    assertThat(joined.body().path("openOpportunities").asInt()).isEqualTo(1);
    var people = ws.owner().get(B + "/customers/" + c + "/contacts").body();
    assertThat(people).hasSize(2);
    assertThat(people.get(0).path("name").asString()).isEqualTo("Ade Bello"); // still the main contact

    String pilot = ws.owner().get(B + "/opportunities").body().get(0).path("id").asString();
    assertThat(ws.owner().patch(B + "/opportunities/" + pilot, Map.of("status", "lost")).status()).isEqualTo(400);
    var lost = ws.owner().patch(B + "/opportunities/" + pilot, Map.of("status", "lost", "reason", "Chose a competitor")).body().get(0);
    assertThat(lost.path("lostReason").asString()).isEqualTo("Chose a competitor");
    assertThat(lost.path("closedOn").asString()).isEqualTo(LocalDate.now().toString());
    assertThat(lost.path("probability").asInt()).isZero();
    var reopened = ws.owner().patch(B + "/opportunities/" + pilot, Map.of("status", "negotiation")).body().get(0);
    assertThat(reopened.path("lostReason").asString()).isEmpty();
    assertThat(reopened.path("closedOn").isNull()).isTrue();

    // Weighted: 50,000 at negotiation's 60%, and 10,000 at a chosen 25%.
    String small = deal(ws, c, "Add-on", 10_000);
    var change = new HashMap<String, Object>(Map.of("name", "Add-on", "amountCents", 10_000, "ownerId", ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString(), "probability", 25));
    assertThat(ws.owner().put(B + "/opportunities/" + small, change).status()).isEqualTo(200);
    assertThat(ws.owner().get(B + "/pipeline").body().path("weightedCents").asLong()).isEqualTo(32_500);
    change.put("probability", 101);
    assertThat(ws.owner().put(B + "/opportunities/" + small, change).status()).isEqualTo(400);
  }

  @Test
  void quotesAddUpPerLineAndAcceptingOneWinsTheDealAtItsTotal() {
    var ws = signUp("crmquote");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get(B + "/products").status()).isEqualTo(403);
    assertThat(kofi.get(B + "/quotes").status()).isEqualTo(403);
    String product = ws.owner().post(B + "/products", Map.of("name", "Seat", "code", "S-1", "unitPriceCents", 1999)).body().get(0).path("id").asString();
    assertThat(ws.owner().post(B + "/products", Map.of("name", "seat", "unitPriceCents", 1)).status()).isEqualTo(409);

    String c = customer(ws, "Northwind");
    String d = deal(ws, c, "Annual plan", 1);
    var q = ws.owner().post(B + "/opportunities/" + d + "/quotes", Map.of());
    assertThat(q.status()).isEqualTo(201);
    String id = q.text("id");
    assertThat(q.body().path("number").asInt()).isEqualTo(1);
    assertThat(q.text("status")).isEqualTo("draft");
    assertThat(ws.owner().post(B + "/quotes/" + id + "/send", Map.of()).status()).isEqualTo(400); // no lines yet

    var lines = List.of(
        Map.of("productId", product, "quantity", 3, "unitPriceCents", 1999, "discountBp", 1000), // 5,997 less 600 = 5,397
        Map.of("description", "Setup", "quantity", 1.5, "unitPriceCents", 333, "discountBp", 0)); // 499.5 rounds to 500
    var saved = ws.owner().put(B + "/quotes/" + id, Map.of("title", "Annual plan", "validUntil", LocalDate.now().plusDays(30).toString(), "taxRateBp", 750, "lines", lines)).body();
    assertThat(saved.path("lines").get(0).path("description").asString()).isEqualTo("Seat"); // named after the product
    assertThat(saved.path("subtotalCents").asLong()).isEqualTo(6497);
    assertThat(saved.path("discountCents").asLong()).isEqualTo(600);
    assertThat(saved.path("taxCents").asLong()).isEqualTo(442); // 7.5% of 5,897
    assertThat(saved.path("totalCents").asLong()).isEqualTo(6339);
    assertThat(ws.owner().get(B + "/quotes?customerId=" + c).body().get(0).path("totalCents").asLong()).isEqualTo(6339);
    assertThat(ws.owner().put(B + "/quotes/" + id, Map.of("title", "x", "taxRateBp", 0, "lines", List.of(Map.of("description", "x", "quantity", 0.001, "unitPriceCents", 1, "discountBp", 0)))).status()).isEqualTo(400);

    assertThat(ws.owner().delete(B + "/products/" + product).status()).isEqualTo(409); // a quote uses it

    var sent = ws.owner().post(B + "/quotes/" + id + "/send", Map.of()).body();
    assertThat(sent.path("status").asString()).isEqualTo("sent");
    assertThat(sent.path("opportunityStage").asString()).isEqualTo("proposal"); // moved on from prospecting
    assertThat(ws.owner().put(B + "/quotes/" + id, Map.of("title", "Changed", "taxRateBp", 0)).status()).isEqualTo(409);
    assertThat(ws.owner().delete(B + "/quotes/" + id).status()).isEqualTo(409);

    String second = ws.owner().post(B + "/quotes/" + id + "/revise", Map.of()).text("id");
    assertThat(ws.owner().get(B + "/quotes/" + second).body().path("totalCents").asLong()).isEqualTo(6339);
    ws.owner().post(B + "/quotes/" + second + "/send", Map.of());

    var accepted = ws.owner().post(B + "/quotes/" + id + "/accept", Map.of("markWon", true));
    assertThat(accepted.status()).isEqualTo(200);
    assertThat(accepted.text("status")).isEqualTo("accepted");
    assertThat(ws.owner().get(B + "/quotes/" + second).text("status")).isEqualTo("declined");
    var won = ws.owner().get(B + "/opportunities").body().get(0);
    assertThat(won.path("stage").asString()).isEqualTo("won");
    assertThat(won.path("amountCents").asLong()).isEqualTo(6339);
    assertThat(ws.owner().get(B + "/contracts").body().get(0).path("valueCents").asLong()).isEqualTo(6339);
    assertThat(ws.owner().post(B + "/opportunities/" + d + "/quotes", Map.of()).status()).isEqualTo(409); // the deal is closed
  }

  @Test
  void importsPreviewFirstThenSkipWhatIsThereAndExportsAreFormulaSafe() throws Exception {
    var ws = signUp("crmcsv");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String leads = "\uFEFFFull name,E-mail,Organisation\r\nDana Brooks,dana@n.example.com,\"Northwind, Ltd\"\r\nDana Again,DANA@n.example.com,x\r\n,no-name@n.example.com,\r\nBad,not-an-email,\r\n";
    assertThat(kofi.post(B + "/import/leads", Map.of("csv", leads, "save", false)).status()).isEqualTo(403);
    var preview = ws.owner().post(B + "/import/leads", Map.of("csv", leads, "save", false)).body();
    assertThat(preview.path("created").asInt()).isEqualTo(1);
    assertThat(preview.path("skipped").asInt()).isEqualTo(1);
    assertThat(preview.path("errors").asInt()).isEqualTo(2);
    assertThat(ws.owner().get(B + "/leads").body()).isEmpty(); // a preview saves nothing
    assertThat(ws.owner().post(B + "/import/leads", Map.of("csv", leads, "save", true)).body().path("created").asInt()).isEqualTo(1);
    assertThat(ws.owner().get(B + "/leads").body().get(0).path("company").asString()).isEqualTo("Northwind, Ltd");
    assertThat(ws.owner().post(B + "/import/leads", Map.of("csv", leads, "save", true)).body().path("created").asInt()).isZero(); // already there
    assertThat(ws.owner().post(B + "/import/leads", Map.of("csv", "Email\r\na@b.example.com\r\n", "save", false)).status()).isEqualTo(400); // no Name column
    assertThat(ws.owner().post(B + "/import/things", Map.of("csv", "Name\r\nx\r\n", "save", false)).status()).isEqualTo(404);

    ws.owner().post(B + "/import/customers", Map.of("csv", "Name,Website\r\n=HYPERLINK(1),evil.example.com\r\nContoso,contoso.example.com\r\n", "save", true));
    var contacts = ws.owner().post(B + "/import/contacts", Map.of("csv", "Customer,Name,Email,Main\r\ncontoso,Ade Bello,ade@contoso.example.com,yes\r\nNobody Inc,X,,\r\n", "save", true)).body();
    assertThat(contacts.path("created").asInt()).isEqualTo(1);
    assertThat(contacts.path("rows").get(1).path("action").asString()).isEqualTo("error");

    var csv = ws.owner().getForText(B + "/exports/customers");
    assertThat(csv.status()).isEqualTo(200);
    assertThat(csv.text()).contains("\"'=HYPERLINK(1)\"").contains("\"Contoso\"");
    assertThat(ws.owner().getForText(B + "/exports/contacts").text()).contains("ade@contoso.example.com");
    for (String what : new String[] {"leads", "opportunities", "contracts", "products", "quotes"}) assertThat(ws.owner().getForText(B + "/exports/" + what).status()).as(what).isEqualTo(200);
    assertThat(ws.owner().getForText(B + "/exports/secrets").status()).isEqualTo(404);
    assertThat(kofi.getForText(B + "/exports/customers").status()).isEqualTo(403);
    String tenant = ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString();
    assertThat(count("select count(*) from audit_log where tenant_id = '" + tenant + "' and action = 'crm.exported'")).isEqualTo(7);
    assertThat(count("select count(*) from audit_log where tenant_id = '" + tenant + "' and action = 'crm.imported'")).isEqualTo(4);
  }

  @Test
  void searchFindsCustomerRecordsOnlyForPeopleWhoMayWorkWithThem() {
    var ws = signUp("crmfind");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String c = customer(ws, "Northwind");
    ws.owner().post(B + "/customers/" + c + "/contacts", Map.of("name", "Zelda Quill", "email", "zelda@northwind.example.com", "main", true));
    ws.owner().post(B + "/leads", Map.of("name", "Zelda Fern", "company", "Fabrikam"));
    var found = ws.owner().get("/api/v1/search?q=zelda&types=customer").body().path("results");
    assertThat(found).hasSize(2);
    assertThat(found.get(0).path("subtitle").asString()).startsWith("Contact at Northwind");
    assertThat(found.get(0).path("link").asString()).isEqualTo("/operations/customers/" + c);
    assertThat(found.get(1).path("link").asString()).contains("tab=leads&lead=");
    assertThat(ws.owner().get("/api/v1/search?q=50%25_off&types=customer").body().path("results")).isEmpty(); // wildcards are taken literally
    assertThat(kofi.get("/api/v1/search?q=zelda&types=customer").body().path("results")).isEmpty();
    assertThat(signUp("crmfind2").owner().get("/api/v1/search?q=zelda").body().path("results")).isEmpty(); // another workspace
  }
}
