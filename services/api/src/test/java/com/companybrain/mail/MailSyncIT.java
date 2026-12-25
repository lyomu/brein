package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetup;
import jakarta.mail.Flags;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Mail sync against a real IMAP server (GreenMail): fetch, threading, flags, deletions, write-back, access (ADR 0037). */
class MailSyncIT extends IntegrationTest {
  static GreenMail server;
  static int imapPort;

  @BeforeAll
  static void start() {
    server = new GreenMail(new ServerSetup(0, "127.0.0.1", ServerSetup.PROTOCOL_IMAP));
    server.start();
    imapPort = server.getImap().getPort();
  }

  @AfterAll
  static void stop() {
    server.stop();
  }

  private static MimeMessage mail(String from, String to, String subject, String body, String messageId, String inReplyTo) throws Exception {
    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp"))) {
      @Override
      protected void updateMessageID() {
        // keep the Message-ID the test set, so replies can point at it
      }
    };
    m.setFrom(new InternetAddress(from));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, to);
    m.setSubject(subject);
    m.setText(body);
    m.setHeader("Message-ID", messageId);
    if (inReplyTo != null) m.setHeader("In-Reply-To", inReplyTo);
    m.setSentDate(new java.util.Date());
    return m;
  }

  private static Map<String, Object> connect(String address, String kind) {
    var m = new HashMap<String, Object>();
    m.put("address", address);
    m.put("kind", kind);
    m.put("username", address);
    m.put("password", "pw-" + address);
    m.put("server", Map.of("imapHost", "127.0.0.1", "imapPort", imapPort, "imapTls", "none", "source", "guess"));
    return m;
  }

  @Test
  void newMailIsFetchedThreadedAndSearchable() throws Exception {
    String address = "amara-" + System.nanoTime() + "@sync.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-sync");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal")).text("id");
    user.deliver(mail("client@acme.test", address, "Quote for the office", "Can you send a quote for forty desks?", "<m1@acme.test>", null));
    user.deliver(mail(address, "client@acme.test", "Re: Quote for the office", "Sure, attached soon.", "<m2@sync.test>", "<m1@acme.test>"));
    user.deliver(mail("other@acme.test", address, "Lunch on Friday", "Pizza?", "<m3@acme.test>", null));
    var first = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of()).body();
    assertThat(first.path("received").asInt()).isEqualTo(3);
    assertThat(first.path("error").isNull() || first.path("error").isMissingNode()).isTrue();
    var threads = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body();
    assertThat(threads).hasSize(2);
    var quote = StreamSupport.stream(threads.spliterator(), false).filter(t -> t.path("subject").asString().equals("Quote for the office")).findFirst().orElseThrow();
    assertThat(quote.path("messageCount").asInt()).isEqualTo(2);
    var detail = ws.owner().get("/api/v1/mail/threads/" + quote.path("id").asString()).body();
    assertThat(detail.path("messages")).hasSize(2);
    assertThat(detail.path("messages").get(0).path("body").asString()).contains("forty desks");
    assertThat(detail.path("messages").get(1).path("direction").asString()).isEqualTo("out");
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all&q=pizza").body()).hasSize(1);
    // a second sync finds nothing new and doesn't duplicate
    assertThat(ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of()).body().path("received").asInt()).isZero();
    assertThat(ws.owner().get("/api/v1/mail/mailboxes").body().get(0).path("health").asString()).isEqualTo("ok");
  }

  @Test
  void readingAndDeletingInBrainAreWrittenBackToTheMailHost() throws Exception {
    String address = "kofi-" + System.nanoTime() + "@sync.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-back");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal")).text("id");
    user.deliver(mail("a@x.test", address, "One", "first", "<w1@x.test>", null));
    user.deliver(mail("b@x.test", address, "Two", "second", "<w2@x.test>", null));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    var threads = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body();
    assertThat(threads).hasSize(2);
    assertThat(threads.get(0).path("unread").asBoolean()).isTrue();
    String threadOne = StreamSupport.stream(threads.spliterator(), false).filter(t -> t.path("subject").asString().equals("One")).findFirst().orElseThrow().path("id").asString();
    String msgOne = ws.owner().get("/api/v1/mail/threads/" + threadOne).body().path("messages").get(0).path("id").asString();
    assertThat(ws.owner().patch("/api/v1/mail/messages/" + msgOne + "/flag", Map.of("flag", "seen", "on", true)).status()).isEqualTo(204);
    // another mail app sees it as read
    var inbox = server.getManagers().getImapHostManager().getInbox(user);
    assertThat(inbox.getMessages().stream().filter(m -> m.getFlags().contains(Flags.Flag.SEEN)).count()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/mail/threads/" + threadOne).body().path("thread").path("unread").asBoolean()).isFalse();
    // deleted in Brain: gone on the host and from the list
    assertThat(ws.owner().delete("/api/v1/mail/messages/" + msgOne).status()).isEqualTo(204);
    assertThat(inbox.getMessageCount()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body()).hasSize(1);
    // read and removed elsewhere shows up in Brain on the next sync
    var remaining = inbox.getMessages().get(0);
    remaining.setFlag(Flags.Flag.SEEN, true);
    var again = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of()).body();
    assertThat(again.path("flagsUpdated").asInt()).isEqualTo(1);
    remaining.setFlag(Flags.Flag.DELETED, true);
    inbox.expunge();
    assertThat(ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of()).body().path("removed").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body()).isEmpty();
  }

  @Test
  void aBrokenPasswordMarksTheMailboxAndOtherPeopleCannotReadIt() throws Exception {
    String address = "zainab-" + System.nanoTime() + "@sync.test";
    server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-health");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal")).text("id");
    assertThat(kofi.post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of()).status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/mail/mailboxes/" + box + "/threads").status()).isEqualTo(404);
    // the host changes the password
    server.setUser(address, address, "changed-password");
    var failed = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of()).body();
    assertThat(failed.path("error").asString()).isNotBlank();
    assertThat(ws.owner().get("/api/v1/mail/mailboxes").body().get(0).path("health").asString()).isEqualTo("needs_attention");
    assertThat(ws.owner().get("/api/v1/notifications").body().toString()).contains("stopped syncing");
  }

  @Test
  void formattedMailKeepsItsHtmlAndItsPlainText() throws Exception {
    String address = "html-" + System.nanoTime() + "@sync.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-html");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal")).text("id");
    var m = mail("shop@acme.test", address, "Your receipt", "ignored", "<h1@acme.test>", null);
    var alt = new jakarta.mail.internet.MimeMultipart("alternative");
    var plain = new jakarta.mail.internet.MimeBodyPart();
    plain.setText("Total: 40 dollars");
    var html = new jakarta.mail.internet.MimeBodyPart();
    html.setContent("<p>Total: <b>40</b> dollars</p><script>alert(1)</script>", "text/html; charset=utf-8");
    alt.addBodyPart(plain);
    alt.addBodyPart(html);
    m.setContent(alt);
    user.deliver(m);
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    var threads = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body();
    var msg = ws.owner().get("/api/v1/mail/threads/" + threads.get(0).path("id").asString()).body().path("messages").get(0);
    assertThat(msg.path("hasHtml").asBoolean()).isTrue();
    assertThat(msg.path("body").asString()).contains("Total: 40 dollars");
    // the server keeps the HTML as received; it is cleaned and sandboxed in the browser
    assertThat(msg.path("html").asString()).contains("<b>40</b>");
  }

  private static String idOf(tools.jackson.databind.JsonNode threads, String subject) {
    return StreamSupport.stream(threads.spliterator(), false).filter(t -> t.path("subject").asString().equals(subject)).findFirst().orElseThrow().path("id").asString();
  }

  private static int count(String address, String folder) throws Exception {
    try (var store = GreenMailUtil.getSession(server.getImap().getServerSetup()).getStore("imap")) {
      store.connect("127.0.0.1", imapPort, address, "pw-" + address);
      var f = store.getFolder(folder);
      return f.exists() ? f.getMessageCount() : 0;
    }
  }

  @Test
  void mailFiledInJunkElsewhereShowsUnderJunkOnlyAndCanBeRescued() throws Exception {
    String address = "junk-" + System.nanoTime() + "@sync.test";
    server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-junk");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal")).text("id");
    // the server's spam filter (or another mail app) files a message straight into Junk
    try (var store = GreenMailUtil.getSession(server.getImap().getServerSetup()).getStore("imap")) {
      store.connect("127.0.0.1", imapPort, address, "pw-" + address);
      var junk = store.getFolder("Junk");
      if (!junk.exists()) junk.create(jakarta.mail.Folder.HOLDS_MESSAGES);
      junk.appendMessages(new jakarta.mail.Message[] {mail("prize@spam.test", address, "You won a yacht", "Claim your yacht now", "<s1@spam.test>", null)});
    }
    assertThat(ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of()).body().path("received").asInt()).isEqualTo(1);

    var junkRows = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=junk").body();
    assertThat(junkRows).hasSize(1);
    assertThat(junkRows.get(0).path("subject").asString()).isEqualTo("You won a yacht");
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=inbox").body()).isEmpty();
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body()).isEmpty();
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/counts").body().path("junk").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/search?q=yacht").body().path("results")).noneMatch(r -> r.path("type").asString().equals("mail"));

    // "Not junk" moves it back to the inbox on the server too, and the next sync doesn't bring a second copy
    String id = junkRows.get(0).path("id").asString();
    assertThat(ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(id), "action", "inbox")).status()).isEqualTo(200);
    assertThat(count(address, "INBOX")).isEqualTo(1);
    assertThat(count(address, "Junk")).isZero();
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=inbox").body()).hasSize(1);
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=junk").body()).isEmpty();
    assertThat(ws.owner().get("/api/v1/mail/threads/" + id).body().path("messages")).hasSize(1);
  }

  @Test
  void conversationsAreStarredArchivedTrashedAndRestoredOnTheMailHostToo() throws Exception {
    String address = "priya-" + System.nanoTime() + "@sync.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-organise");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal")).text("id");
    user.deliver(mail("a@x.test", address, "Budget", "numbers", "<o1@x.test>", null));
    user.deliver(mail("b@x.test", address, "Offsite", "plans", "<o2@x.test>", null));
    user.deliver(mail("c@x.test", address, "Newsletter", "news", "<o3@x.test>", null));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    String base = "/api/v1/mail/mailboxes/" + box;
    var inbox = ws.owner().get(base + "/threads?folder=inbox").body();
    assertThat(inbox).hasSize(3);
    String budget = idOf(inbox, "Budget"), offsite = idOf(inbox, "Offsite"), news = idOf(inbox, "Newsletter");
    assertThat(ws.owner().get(base + "/counts").body().path("inbox").asInt()).isEqualTo(3);
    assertThat(ws.owner().get(base + "/threads?folder=inbox&unread=true").body()).hasSize(3);

    // someone who can't open the mailbox can't touch its conversations
    assertThat(kofi.post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(budget), "action", "archive")).status()).isEqualTo(404);
    assertThat(ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(budget), "action", "explode")).status()).isEqualTo(400);

    // star and read, on several at once
    assertThat(ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(budget), "action", "star")).body().path("changed").asInt()).isEqualTo(1);
    ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(budget, offsite), "action", "read"));
    assertThat(ws.owner().get(base + "/threads?folder=starred").body()).hasSize(1);
    assertThat(ws.owner().get(base + "/counts").body().path("inbox").asInt()).isEqualTo(1);
    var host = server.getManagers().getImapHostManager().getInbox(user);
    assertThat(host.getMessages().stream().filter(m -> m.getFlags().contains(Flags.Flag.FLAGGED)).count()).isEqualTo(1);
    assertThat(host.getMessages().stream().filter(m -> m.getFlags().contains(Flags.Flag.SEEN)).count()).isEqualTo(2);

    // archive and junk leave the inbox, on the host as well
    ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(offsite), "action", "archive"));
    ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(news), "action", "junk"));
    assertThat(ws.owner().get(base + "/threads?folder=inbox").body()).hasSize(1);
    assertThat(host.getMessageCount()).isEqualTo(1);
    ws.owner().post(base + "/sync", Map.of());
    assertThat(ws.owner().get(base + "/threads?folder=archive").body()).extracting(t -> t.path("subject").asString()).containsExactly("Offsite");
    assertThat(ws.owner().get(base + "/threads?folder=all").body()).as("All mail leaves out Junk").hasSize(2);
    // the next sync doesn't bring the moved message back as a second copy
    ws.owner().post(base + "/sync", Map.of());
    assertThat(ws.owner().get("/api/v1/mail/threads/" + idOf(ws.owner().get(base + "/threads?folder=archive").body(), "Offsite")).body().path("messages")).hasSize(1);

    // back to the inbox, then to Trash, then gone for good
    String archived = idOf(ws.owner().get(base + "/threads?folder=archive").body(), "Offsite");
    ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(archived), "action", "inbox"));
    ws.owner().post(base + "/sync", Map.of());
    assertThat(ws.owner().get(base + "/threads?folder=inbox").body()).hasSize(2);
    String back = idOf(ws.owner().get(base + "/threads?folder=inbox").body(), "Offsite");
    ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(back), "action", "trash"));
    ws.owner().post(base + "/sync", Map.of());
    var trash = ws.owner().get(base + "/threads?folder=trash").body();
    assertThat(trash).hasSize(1);
    ws.owner().post("/api/v1/mail/threads/actions", Map.of("threadIds", List.of(trash.get(0).path("id").asString()), "action", "delete"));
    assertThat(ws.owner().get(base + "/threads?folder=trash").body()).isEmpty();
    ws.owner().post(base + "/sync", Map.of());
    assertThat(ws.owner().get(base + "/threads?folder=trash").body()).as("deleted for good on the host too").isEmpty();
  }
}
