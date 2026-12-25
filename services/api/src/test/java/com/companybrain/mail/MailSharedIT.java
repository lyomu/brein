package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetup;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Shared inboxes: assignment, status, notes, links to work and the CRM, and the collision warning (ADR 0037). */
class MailSharedIT extends IntegrationTest {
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

  private static MimeMessage mail(String from, String to, String subject, String id, String inReplyTo) throws Exception {
    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp"))) {
      @Override
      protected void updateMessageID() {
        // keep the id the test set
      }
    };
    m.setFrom(new InternetAddress(from));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, to);
    m.setSubject(subject);
    m.setText("Please help with " + subject);
    m.setHeader("Message-ID", id);
    if (inReplyTo != null) m.setHeader("In-Reply-To", inReplyTo);
    m.setSentDate(new java.util.Date());
    return m;
  }

  private static String membershipOf(Browser b) {
    return b.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private String sharedBox(Browser owner, String address, List<String> members) {
    server.setUser(address, address, "pw");
    var m = new HashMap<String, Object>();
    m.put("address", address);
    m.put("kind", "shared");
    m.put("username", address);
    m.put("password", "pw");
    m.put("members", members);
    m.put("server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"));
    return owner.post("/api/v1/mail/mailboxes", m).text("id");
  }

  @Test
  void aSharedInboxIsAssignedClosedAndReopenedByTheCustomer() throws Exception {
    var ws = signUp("shared-flow");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    String address = "support-" + System.nanoTime() + "@shared.test";
    String box = sharedBox(ws.owner(), address, List.of(membershipOf(ws.owner()), membershipOf(kofi)));
    var user = server.getManagers().getUserManager().getUserByEmail(address);
    user.deliver(mail("customer@acme.test", address, "Printer is broken", "<s1@acme.test>", null));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    String thread = kofi.get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    assertThat(priya.get("/api/v1/mail/threads/" + thread).status()).isEqualTo(404);
    assertThat(priya.put("/api/v1/mail/threads/" + thread + "/assignee", Map.of("assigneeId", membershipOf(priya))).status()).isEqualTo(404);
    // can't hand it to someone who doesn't use the inbox
    assertThat(kofi.put("/api/v1/mail/threads/" + thread + "/assignee", Map.of("assigneeId", membershipOf(priya))).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/mail/threads/" + thread + "/assignee", Map.of("assigneeId", membershipOf(kofi))).status()).isEqualTo(204);
    assertThat(kofi.get("/api/v1/notifications").body().toString()).contains("assigned you a conversation");
    assertThat(kofi.get("/api/v1/mail/threads/" + thread).body().path("thread").path("assigneeId").asString()).isEqualTo(membershipOf(kofi));
    assertThat(kofi.put("/api/v1/mail/threads/" + thread + "/status", Map.of("status", "closed")).status()).isEqualTo(204);
    assertThat(kofi.put("/api/v1/mail/threads/" + thread + "/status", Map.of("status", "nonsense")).status()).isEqualTo(400);
    assertThat(kofi.get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all&status=closed").body()).hasSize(1);
    // the customer writes back: the conversation reopens
    user.deliver(mail("customer@acme.test", address, "Re: Printer is broken", "<s2@acme.test>", "<s1@acme.test>"));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    assertThat(kofi.get("/api/v1/mail/threads/" + thread).body().path("thread").path("status").asString()).isEqualTo("open");
  }

  @Test
  void notesStayInsideAndMentionsAreOnlyForPeopleWhoUseTheInbox() throws Exception {
    var ws = signUp("shared-notes");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    String address = "sales-" + System.nanoTime() + "@shared.test";
    String box = sharedBox(ws.owner(), address, List.of(membershipOf(ws.owner()), membershipOf(kofi)));
    server.getManagers().getUserManager().getUserByEmail(address).deliver(mail("lead@acme.test", address, "Pricing question", "<n1@acme.test>", null));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    String thread = kofi.get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    var note = kofi.post("/api/v1/mail/threads/" + thread + "/notes", Map.of("body", "Offer 10% off.", "mentions", List.of(membershipOf(ws.owner()), membershipOf(priya))));
    assertThat(note.status()).isEqualTo(201);
    assertThat(ws.owner().get("/api/v1/notifications").body().toString()).contains("mentioned you in a note");
    assertThat(priya.get("/api/v1/notifications").body().toString()).doesNotContain("mentioned you");
    assertThat(ws.owner().get("/api/v1/mail/threads/" + thread + "/notes").body()).hasSize(1);
    assertThat(priya.get("/api/v1/mail/threads/" + thread + "/notes").status()).isEqualTo(404);
    assertThat(priya.post("/api/v1/mail/threads/" + thread + "/notes", Map.of("body", "peek")).status()).isEqualTo(404);
    // a note is never part of the thread's messages
    assertThat(ws.owner().get("/api/v1/mail/threads/" + thread).body().toString()).doesNotContain("Offer 10% off.");
  }

  @Test
  void linksToWorkAndTheCrmFollowWhoMayOpenThem() throws Exception {
    var ws = signUp("shared-links");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String address = "info-" + System.nanoTime() + "@shared.test";
    ws.owner().post("/api/v1/business/crm/leads", Map.of("name", "Acme Procurement", "company", "Acme", "email", "buyer@acme.test"));
    String box = sharedBox(ws.owner(), address, List.of(membershipOf(ws.owner()), membershipOf(kofi)));
    server.getManagers().getUserManager().getUserByEmail(address).deliver(mail("buyer@acme.test", address, "Order for 40 desks", "<l1@acme.test>", null));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    String thread = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    // matched to the CRM lead automatically; the owner manages the CRM so sees the name, kofi doesn't
    var ownerLinks = ws.owner().get("/api/v1/mail/threads/" + thread + "/links").body();
    assertThat(ownerLinks).hasSize(1);
    assertThat(ownerLinks.get(0).path("source").asString()).isEqualTo("auto");
    assertThat(ownerLinks.get(0).path("label").asString()).contains("Acme Procurement");
    var kofiLinks = kofi.get("/api/v1/mail/threads/" + thread + "/links").body();
    assertThat(kofiLinks.get(0).path("visible").asBoolean()).isFalse();
    assertThat(kofiLinks.toString()).doesNotContain("Acme Procurement");
    // one click to a task
    String project = ws.owner().post("/api/v1/work/projects", Map.of("key", "ORD", "name", "Orders")).text("id");
    var made = kofi.post("/api/v1/mail/threads/" + thread + "/task", Map.of("projectId", project, "title", "Quote 40 desks"));
    assertThat(made.status()).isEqualTo(201);
    assertThat(made.body().path("label").asString()).contains("Quote 40 desks");
    // a private project the person can't edit can't take the task
    String secret = ws.owner().post("/api/v1/work/projects", Map.of("key", "SEC", "name", "Secret")).text("id");
    ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    assertThat(kofi.post("/api/v1/mail/threads/" + thread + "/task", Map.of("projectId", secret)).status()).isEqualTo(404);
    var hiddenTask = ws.owner().post("/api/v1/mail/threads/" + thread + "/task", Map.of("projectId", secret, "title", "Secret follow-up"));
    assertThat(hiddenTask.status()).isEqualTo(201);
    var seenByKofi = kofi.get("/api/v1/mail/threads/" + thread + "/links").body().toString();
    assertThat(seenByKofi).doesNotContain("Secret follow-up");
    // links can be removed
    String autoLink = ownerLinks.get(0).path("id").asString();
    assertThat(ws.owner().delete("/api/v1/mail/links/" + autoLink).status()).isEqualTo(204);
    // the wrong kind of thing is refused
    assertThat(kofi.post("/api/v1/mail/threads/" + thread + "/links", Map.of("type", "contact", "entityId", java.util.UUID.randomUUID().toString())).status()).isEqualTo(404);
    assertThat(kofi.post("/api/v1/mail/threads/" + thread + "/links", Map.of("type", "ticket", "entityId", java.util.UUID.randomUUID().toString())).status()).isEqualTo(400);
  }

  @Test
  void mailWithACustomersContactLinksToTheCustomer() throws Exception {
    var ws = signUp("shared-customer");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String address = "sales-" + System.nanoTime() + "@shared.test";
    String customer = ws.owner().post("/api/v1/business/crm/customers", Map.of("name", "Contoso")).text("id");
    ws.owner().post("/api/v1/business/crm/customers/" + customer + "/contacts", Map.of("name", "Ade Bello", "email", "Ade@Contoso.test", "main", true));
    String box = sharedBox(ws.owner(), address, List.of(membershipOf(ws.owner()), membershipOf(kofi)));
    server.getManagers().getUserManager().getUserByEmail(address).deliver(mail("ade@contoso.test", address, "Renewal", "<r1@contoso.test>", null));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    String thread = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    var links = ws.owner().get("/api/v1/mail/threads/" + thread + "/links").body();
    assertThat(links).hasSize(1);
    assertThat(links.get(0).path("type").asString()).isEqualTo("customer");
    assertThat(links.get(0).path("entityId").asString()).isEqualTo(customer);
    assertThat(links.get(0).path("label").asString()).isEqualTo("Contoso");
    assertThat(kofi.get("/api/v1/mail/threads/" + thread + "/links").body().toString()).doesNotContain("Contoso"); // no CRM permission
    assertThat(kofi.post("/api/v1/mail/threads/" + thread + "/links", Map.of("type", "customer", "entityId", customer)).status()).isEqualTo(404);
  }

  @Test
  void twoPeopleOnTheSameConversationSeeEachOther() throws Exception {
    var ws = signUp("shared-presence");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    String address = "help-" + System.nanoTime() + "@shared.test";
    String box = sharedBox(ws.owner(), address, List.of(membershipOf(ws.owner()), membershipOf(kofi)));
    server.getManagers().getUserManager().getUserByEmail(address).deliver(mail("c@acme.test", address, "Refund", "<p1@acme.test>", null));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    String thread = kofi.get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    assertThat(kofi.post("/api/v1/mail/threads/" + thread + "/presence", Map.of("mode", "replying")).body()).isEmpty();
    var seen = ws.owner().post("/api/v1/mail/threads/" + thread + "/presence", Map.of("mode", "viewing")).body();
    assertThat(seen).hasSize(1);
    assertThat(seen.get(0).path("mode").asString()).isEqualTo("replying");
    var back = kofi.get("/api/v1/mail/threads/" + thread + "/presence").body();
    assertThat(back).hasSize(1);
    assertThat(back.get(0).path("mode").asString()).isEqualTo("viewing");
    assertThat(priya.post("/api/v1/mail/threads/" + thread + "/presence", Map.of("mode", "viewing")).status()).isEqualTo(404);
  }
}
