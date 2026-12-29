package com.companybrain.business;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetup;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * Client documents from the company's templates, response targets that follow their contract, and the
 * reply clock on client mail in shared inboxes (ADR 0055).
 */
class ClientDocumentsIT extends IntegrationTest {
  private static final String B = "/api/v1/business/crm";
  private static final String SLA = """
      Service agreement between {{company}} and {{client}}.
      Contact: {{contact}}.
      We answer within {{first_response}}, during {{support_hours}}, from {{starts_on}}.
      Service credits: {{service credits}}.
      Escalation: {{escalation}}.""";

  static GreenMail server;

  @BeforeAll
  static void start() {
    server = new GreenMail(new ServerSetup(0, "127.0.0.1", ServerSetup.PROTOCOL_IMAP));
    server.start();
  }

  @AfterAll
  static void stop() {
    server.stop();
  }

  private static String membershipOf(Browser b) {
    return b.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static String template(Browser who, String name, String body, boolean contract, boolean targets) {
    var res = who.post(B + "/document-templates", Map.of("name", name, "body", body, "makesContract", contract, "setsResponseTargets", targets));
    assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
    return res.text("id");
  }

  private static Map<String, Object> targets(String startsOn) {
    return Map.of("firstResponse", "4 hours", "supportHours", "24/7", "timeZone", "Africa/Nairobi", "startsOn", startsOn);
  }

  @Test
  void onlyPeopleWhoWorkWithClientsManageTemplatesAndDocuments() {
    var ws = signUp("doc-rights");
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String customer = ws.owner().post(B + "/customers", Map.of("name", "Northwind")).text("id");
    String proposal = template(ws.owner(), "Proposal", "Proposal for {{client}}: {{scope}}.", false, false);

    assertThat(ama.get(B + "/document-templates").status()).isEqualTo(403);
    assertThat(ama.post(B + "/document-templates", Map.of("name", "Mine", "body", "x", "makesContract", false, "setsResponseTargets", false)).status())
        .isEqualTo(403);
    assertThat(ama.post(B + "/customers/" + customer + "/documents", Map.of("templateId", proposal)).status()).isEqualTo(403);
    // A template that sets targets must also make the contract they follow.
    assertThat(ws.owner().post(B + "/document-templates", Map.of("name", "Bad", "body", "x", "makesContract", false, "setsResponseTargets", true)).status())
        .isEqualTo(400);
    // The same name twice is refused while the first is in use.
    assertThat(ws.owner().post(B + "/document-templates", Map.of("name", "proposal", "body", "x", "makesContract", false, "setsResponseTargets", false)).status())
        .isEqualTo(409);

    // Another company sees neither the template nor the client.
    var other = signUp("doc-rights-other");
    assertThat(other.owner().get(B + "/document-templates/" + proposal).status()).isEqualTo(404);
    assertThat(other.owner().post(B + "/customers/" + customer + "/documents", Map.of("templateId", proposal)).status()).isEqualTo(404);
  }

  @Test
  void aDocumentFillsWhatWasGivenAndMarksTheRestToBeConfirmed() {
    var ws = signUp("doc-fill");
    var owner = ws.owner();
    String customer = owner.post(B + "/customers", Map.of("name", "Contoso")).text("id");
    owner.post(B + "/customers/" + customer + "/contacts", Map.of("name", "Dana Reyes", "main", true));
    String sla = template(owner, "Service agreement", SLA, true, true);
    assertThat(owner.get(B + "/document-templates/" + sla).body().path("fields").toString()).contains("service_credits", "escalation", "first_response");

    var request = new HashMap<String, Object>();
    request.put("templateId", sla);
    request.put("fields", Map.of("Service credits", "5% of the monthly fee per missed target", "nonsense", "{{client}} ignored"));
    request.put("targets", targets("2027-01-04"));
    request.put("save", false);
    var preview = owner.post(B + "/customers/" + customer + "/documents", request).body();
    assertThat(preview.path("body").asString())
        .contains("and Contoso", "Contact: Dana Reyes", "within 4 hours", "round the clock", "4 January 2027",
            "5% of the monthly fee per missed target", "[to be confirmed: escalation]")
        .doesNotContain("{{", "[to be confirmed: company]", "[to be confirmed: client]");
    assertThat(preview.path("missing").toString()).contains("escalation");
    // A preview writes nothing.
    assertThat(owner.get(B + "/customers/" + customer + "/documents").body()).isEmpty();

    request.remove("save");
    var doc = owner.post(B + "/customers/" + customer + "/documents", request).body();
    assertThat(doc.path("contractStatus").asString()).isEqualTo("draft");
    assertThat(doc.path("targets").path("status").asString()).isEqualTo("draft");
    assertThat(doc.path("canDelete").asBoolean()).isTrue();

    // Changing the template later doesn't change a document already made.
    owner.put(B + "/document-templates/" + sla, Map.of("name", "Service agreement", "body", "Something else", "makesContract", true, "setsResponseTargets", true));
    assertThat(owner.get(B + "/documents/" + doc.path("id").asString()).body().path("body").asString()).contains("Service credits");

    // A template that sets targets needs them.
    request.remove("targets");
    assertThat(owner.post(B + "/customers/" + customer + "/documents", request).status()).isEqualTo(400);
  }

  @Test
  void targetsStartOnlyWhenAPersonMarksTheContractActiveAndADraftCanBeRemoved() {
    var ws = signUp("doc-activate");
    var owner = ws.owner();
    String customer = owner.post(B + "/customers", Map.of("name", "Fabrikam")).text("id");
    String sla = template(owner, "Service agreement", SLA, true, true);
    String today = LocalDate.now().toString();

    var first = owner.post(B + "/customers/" + customer + "/documents", Map.of("templateId", sla, "targets", targets(today))).body();
    String contract = first.path("contractId").asString();
    assertThat(owner.get(B + "/customers/" + customer + "/response-targets").body().get(0).path("status").asString()).isEqualTo("draft");

    var active = owner.patch("/api/v1/business/crm/contracts/" + contract, Map.of("status", "active", "startsOn", today, "endsOn", LocalDate.now().plusYears(1).toString()));
    assertThat(active.status()).as(active.body().toString()).isEqualTo(200);
    assertThat(owner.get(B + "/customers/" + customer + "/response-targets").body().get(0).path("status").asString()).isEqualTo("active");
    // What was agreed stays on record.
    assertThat(owner.delete(B + "/documents/" + first.path("id").asString()).status()).isEqualTo(409);

    // A second agreement, once active, ends the first set; a draft one can be removed with its contract.
    var second = owner.post(B + "/customers/" + customer + "/documents", Map.of("templateId", sla, "targets", targets(today))).body();
    assertThat(owner.delete(B + "/documents/" + second.path("id").asString()).status()).isEqualTo(200);
    assertThat(owner.get(B + "/customers/" + customer + "/response-targets").body()).hasSize(1);
    var third = owner.post(B + "/customers/" + customer + "/documents", Map.of("templateId", sla, "targets", targets(today))).body();
    owner.patch("/api/v1/business/crm/contracts/" + third.path("contractId").asString(),
        Map.of("status", "active", "startsOn", today, "endsOn", LocalDate.now().plusYears(1).toString()));
    var sets = owner.get(B + "/customers/" + customer + "/response-targets").body();
    assertThat(sets.toString()).contains("\"status\":\"ended\"", "\"status\":\"active\"");

    // Terminating the contract ends its targets.
    owner.patch("/api/v1/business/crm/contracts/" + third.path("contractId").asString(), Map.of("status", "terminated"));
    assertThat(owner.get(B + "/customers/" + customer + "/response-targets").body().toString()).doesNotContain("\"status\":\"active\"");
  }

  private static MimeMessage mail(String from, String to, String subject) throws Exception {
    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp")));
    m.setFrom(new InternetAddress(from));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, to);
    m.setSubject(subject);
    m.setText("Please help with " + subject);
    m.setSentDate(new java.util.Date());
    return m;
  }

  @Test
  void aClientsMailInASharedInboxGetsAReplyDueOnlyWhileTheirTargetsApply() throws Exception {
    var ws = signUp("doc-clock");
    var owner = ws.owner();
    String customer = owner.post(B + "/customers", Map.of("name", "Tailspin")).text("id");
    owner.post(B + "/customers/" + customer + "/contacts", Map.of("name", "Lee", "email", "lee@tailspin.test", "main", true));
    String sla = template(owner, "Service agreement", SLA, true, true);
    String today = LocalDate.now().toString();
    var doc = owner.post(B + "/customers/" + customer + "/documents", Map.of("templateId", sla, "targets", targets(today))).body();

    String address = "support-" + System.nanoTime() + "@shared.test";
    server.setUser(address, address, "pw");
    var box = new HashMap<String, Object>();
    box.put("address", address);
    box.put("kind", "shared");
    box.put("username", address);
    box.put("password", "pw");
    box.put("members", List.of(membershipOf(owner)));
    box.put("server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"));
    String mailbox = owner.post("/api/v1/mail/mailboxes", box).text("id");
    var user = server.getManagers().getUserManager().getUserByEmail(address);

    // The contract is still a draft: no clock.
    user.deliver(mail("lee@tailspin.test", address, "Before signing"));
    owner.post("/api/v1/mail/mailboxes/" + mailbox + "/sync", Map.of());
    var threads = owner.get("/api/v1/mail/mailboxes/" + mailbox + "/threads?folder=all").body();
    assertThat(threads.get(0).path("replyDueAt").isNull()).isTrue();

    owner.patch("/api/v1/business/crm/contracts/" + doc.path("contractId").asString(),
        Map.of("status", "active", "startsOn", today, "endsOn", LocalDate.now().plusYears(1).toString()));
    user.deliver(mail("lee@tailspin.test", address, "Printer is broken"));
    user.deliver(mail("someone@elsewhere.test", address, "Not a client"));
    owner.post("/api/v1/mail/mailboxes/" + mailbox + "/sync", Map.of());
    threads = owner.get("/api/v1/mail/mailboxes/" + mailbox + "/threads?folder=all").body();
    String clientThread = null;
    for (var t : threads) {
      if (t.path("subject").asString().contains("Printer")) {
        clientThread = t.path("id").asString();
        assertThat(t.path("replyDueAt").isNull()).isFalse();
      } else {
        assertThat(t.path("replyDueAt").isNull()).isTrue();
      }
    }

    // Waiting for the client pauses the clock; it shows no due time meanwhile.
    owner.put("/api/v1/mail/threads/" + clientThread + "/status", Map.of("status", "waiting"));
    threads = owner.get("/api/v1/mail/mailboxes/" + mailbox + "/threads?folder=all").body();
    for (var t : threads) {
      if (t.path("id").asString().equals(clientThread)) assertThat(t.path("replyDueAt").isNull()).isTrue();
    }
  }
}
