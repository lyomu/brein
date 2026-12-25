package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.ServerSetup;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Outbound mail: the queue, undo, route failover, retries, own SMTP, and bounce handling, against stand-in providers (ADR 0037). */
class MailSendIT extends IntegrationTest {
  static HttpServer providers;
  static GreenMail host;
  static volatile int sesStatus = 200;
  static volatile int pmStatus = 200;
  static final AtomicReference<String> sesAuth = new AtomicReference<>();
  static final AtomicReference<String> pmToken = new AtomicReference<>();
  static final AtomicReference<String> pmBody = new AtomicReference<>();

  static {
    try {
      providers = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      providers.createContext("/v2/email/outbound-emails", ex -> {
        sesAuth.set(ex.getRequestHeaders().getFirst("Authorization"));
        ex.getRequestBody().readAllBytes();
        reply(ex, sesStatus, "{\"MessageId\":\"ses-1\"}");
      });
      providers.createContext("/email", ex -> {
        pmToken.set(ex.getRequestHeaders().getFirst("X-Postmark-Server-Token"));
        pmBody.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
        reply(ex, pmStatus, pmStatus == 200 ? "{\"MessageID\":\"pm-1\",\"ErrorCode\":0}" : "{\"ErrorCode\":300,\"Message\":\"Invalid email request\"}");
      });
      providers.start();
      host = new GreenMail(new ServerSetup[] {new ServerSetup(0, "127.0.0.1", "imap"), new ServerSetup(0, "127.0.0.1", "smtp")});
      host.start();
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }

  static void reply(com.sun.net.httpserver.HttpExchange ex, int status, String body) throws java.io.IOException {
    byte[] b = body.getBytes(StandardCharsets.UTF_8);
    ex.getResponseHeaders().add("content-type", "application/json");
    ex.sendResponseHeaders(status, b.length);
    ex.getResponseBody().write(b);
    ex.close();
  }

  @DynamicPropertySource
  static void props(DynamicPropertyRegistry r) {
    String base = "http://127.0.0.1:" + providers.getAddress().getPort();
    r.add("cb.mail.route-order", () -> "ses,postmark");
    r.add("cb.mail.ses.endpoint", () -> base);
    r.add("cb.mail.ses.access-key", () -> "AKIATEST");
    r.add("cb.mail.ses.secret-key", () -> "secret-test-key");
    r.add("cb.mail.postmark.endpoint", () -> base);
    r.add("cb.mail.postmark.token", () -> "pm-server-token");
    r.add("cb.mail.undo-seconds", () -> "2");
  }

  @AfterAll
  static void stop() {
    providers.stop(0);
    host.stop();
  }

  @Autowired MailOutbox outbox;
  @Autowired TenantDirectory tenants;

  @BeforeEach
  void reset() {
    sesStatus = 200;
    pmStatus = 200;
    sesAuth.set(null);
    pmToken.set(null);
    pmBody.set(null);
  }

  private void process(String slug) throws Exception {
    Thread.sleep(2200);
    var t = tenants.findBySlug(slug).orElseThrow();
    TenantContext.callAs(t.id(), outbox::processDue);
  }

  private Map<String, Object> connect(String address, String kind, boolean ownSmtp) {
    host.setUser(address, address, "pw");
    var m = new HashMap<String, Object>();
    m.put("address", address);
    m.put("kind", kind);
    m.put("username", address);
    m.put("password", "pw");
    m.put("sendVia", ownSmtp ? "own_smtp" : "brain");
    m.put("server", Map.of("imapHost", "127.0.0.1", "imapPort", host.getImap().getPort(), "imapTls", "none", "smtpHost", "127.0.0.1",
        "smtpPort", host.getSmtp().getPort(), "smtpTls", "none", "source", "guess"));
    return m;
  }

  private void verifyDomain(Browser owner, String domain) throws Exception {
    owner.post("/api/v1/mail/domains", Map.of("domain", domain));
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update mail_domains set status = 'verified' where domain = '" + domain + "'");
    }
  }

  private static String statusOf(Browser b, String box) {
    return b.get("/api/v1/mail/mailboxes/" + box + "/outbox").body().get(0).path("status").asString();
  }

  @Test
  void ifSesIsBlockedTheMessageGoesThroughPostmarkWithoutAnyoneDoingAnything() throws Exception {
    var ws = signUp("send-failover");
    String address = "amara-" + System.nanoTime() + "@failover.test";
    verifyDomain(ws.owner(), "failover.test");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal", false)).text("id");
    sesStatus = 403;
    var queued = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("client@acme.test"), "subject", "Quote", "body", "Here it is."));
    assertThat(queued.status()).isEqualTo(202);
    assertThat(statusOf(ws.owner(), box)).isEqualTo("queued");
    process(ws.slug());
    var row = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/outbox").body().get(0);
    assertThat(row.path("status").asString()).isEqualTo("sent");
    assertThat(row.path("route").asString()).isEqualTo("postmark");
    assertThat(sesAuth.get()).startsWith("AWS4-HMAC-SHA256 Credential=AKIATEST/");
    assertThat(pmToken.get()).isEqualTo("pm-server-token");
    assertThat(pmBody.get()).contains("client@acme.test").contains("Here it is.");
    // a copy lands in the Sent folder so other mail apps see it too
    assertThat(host.getManagers().getImapHostManager().getFolder(host.getManagers().getUserManager().getUserByEmail(address), "Sent")).isNotNull();
  }

  @Test
  void undoSendStopsAMessageBeforeItLeaves() throws Exception {
    var ws = signUp("send-undo");
    String address = "kofi-" + System.nanoTime() + "@undo.test";
    verifyDomain(ws.owner(), "undo.test");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal", false)).text("id");
    var queued = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("a@b.test"), "subject", "Oops", "body", "wrong person"));
    assertThat(ws.owner().delete("/api/v1/mail/outbound/" + queued.text("id")).status()).isEqualTo(204);
    assertThat(ws.owner().delete("/api/v1/mail/outbound/" + queued.text("id")).status()).isEqualTo(409);
    process(ws.slug());
    assertThat(statusOf(ws.owner(), box)).isEqualTo("cancelled");
    assertThat(pmBody.get()).isNull();
    // the same idempotency key is never queued twice
    var a = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("a@b.test"), "subject", "Once", "body", "x", "idempotencyKey", "k1"));
    var b = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("a@b.test"), "subject", "Once", "body", "x", "idempotencyKey", "k1"));
    assertThat(b.text("id")).isEqualTo(a.text("id"));
  }

  @Test
  void whenEveryRouteIsDownTheMessageStaysQueuedAndRetries() throws Exception {
    var ws = signUp("send-retry");
    String address = "zainab-" + System.nanoTime() + "@retry.test";
    verifyDomain(ws.owner(), "retry.test");
    var m = connect(address, "personal", false);
    String box = ws.owner().post("/api/v1/mail/mailboxes", withoutSmtp(m)).text("id");
    sesStatus = 503;
    pmStatus = 503;
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("a@b.test"), "subject", "Later", "body", "x"));
    process(ws.slug());
    var row = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/outbox").body().get(0);
    assertThat(row.path("status").asString()).isEqualTo("queued");
    assertThat(row.path("attempts").asInt()).isEqualTo(1);
    assertThat(row.path("lastError").asString()).isNotBlank();
    sesStatus = 200;
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update mail_outbound set send_after = now() where status = 'queued'");
    }
    process(ws.slug());
    assertThat(statusOf(ws.owner(), box)).isEqualTo("sent");
  }

  private static Map<String, Object> withoutSmtp(Map<String, Object> m) {
    var copy = new HashMap<>(m);
    copy.put("server", Map.of("imapHost", "127.0.0.1", "imapPort", ((Map<?, ?>) m.get("server")).get("imapPort"), "imapTls", "none", "source", "guess"));
    return copy;
  }

  @Test
  void aRefusedMessageStopsAndShowsWhy() throws Exception {
    var ws = signUp("send-refused");
    String address = "priya-" + System.nanoTime() + "@refused.test";
    verifyDomain(ws.owner(), "refused.test");
    String box = ws.owner().post("/api/v1/mail/mailboxes", withoutSmtp(connect(address, "personal", false))).text("id");
    sesStatus = 403;
    pmStatus = 422;
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("a@b.test"), "subject", "Bad", "body", "x"));
    process(ws.slug());
    var row = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/outbox").body().get(0);
    assertThat(row.path("status").asString()).isEqualTo("failed");
    assertThat(row.path("lastError").asString()).contains("refused");
  }

  @Test
  void aCompanyWithItsOwnSmtpServerCanSendThroughIt() throws Exception {
    var ws = signUp("send-own");
    String address = "tomas-" + System.nanoTime() + "@own.test";
    String recipient = "client-" + System.nanoTime() + "@acme.test";
    host.setUser(recipient, recipient, "pw");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal", true)).text("id");
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of(recipient), "subject", "From our own server", "body", "Hello"));
    process(ws.slug());
    var row = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/outbox").body().get(0);
    assertThat(row.path("route").asString()).isEqualTo("own_smtp");
    assertThat(row.path("status").asString()).isEqualTo("sent");
    assertThat(host.waitForIncomingEmail(5000, 1)).isTrue();
    assertThat(pmBody.get()).isNull();
  }

  @Test
  void bouncesAndComplaintsSuppressTheAddressAndTokensAreChecked() throws Exception {
    var ws = signUp("send-bounce");
    String address = "amara-" + System.nanoTime() + "@bounce.test";
    verifyDomain(ws.owner(), "bounce.test");
    String box = ws.owner().post("/api/v1/mail/mailboxes", withoutSmtp(connect(address, "personal", false))).text("id");
    sesStatus = 403;
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("gone@acme.test", "ok@acme.test"), "subject", "Hi", "body", "x"));
    process(ws.slug());
    String url = ws.owner().get("/api/v1/mail/webhook-urls").body().path("postmark").asString();
    assertThat(ws.owner().post(url.replaceAll("[^/]+$", "wrong-token"), Map.of("RecordType", "SpamComplaint", "Email", "x@y.test")).status()).isEqualTo(404);
    assertThat(ws.owner().post(url, Map.of("RecordType", "Bounce", "Type", "HardBounce", "Email", "gone@acme.test", "MessageID", "pm-1")).status()).isEqualTo(204);
    assertThat(statusOf(ws.owner(), box)).isEqualTo("failed");
    var again = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("gone@acme.test", "ok@acme.test"), "subject", "Hi again", "body", "x"));
    assertThat(again.status()).isEqualTo(202);
    assertThat(again.body().path("dropped").get(0).asString()).isEqualTo("gone@acme.test");
    var only = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("gone@acme.test"), "subject", "Hi again", "body", "x"));
    assertThat(only.status()).isEqualTo(409);
    // an SES notice through SNS works the same way
    String ses = ws.owner().get("/api/v1/mail/webhook-urls").body().path("ses").asString();
    String note = "{\"notificationType\":\"Complaint\",\"complaint\":{\"complainedRecipients\":[{\"emailAddress\":\"angry@acme.test\"}]},\"mail\":{\"messageId\":\"ses-1\"}}";
    assertThat(ws.owner().post(ses, Map.of("Type", "Notification", "Message", note)).status()).isEqualTo(204);
    assertThat(ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("angry@acme.test"), "subject", "x", "body", "x")).status()).isEqualTo(409);
  }

  @Test
  void onlyPeopleWhoCanOpenAMailboxCanSendFromIt() throws Exception {
    var ws = signUp("send-acl");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String address = "amara-" + System.nanoTime() + "@acl.test";
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal", true)).text("id");
    assertThat(kofi.post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("a@b.test"), "subject", "x", "body", "x")).status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/mail/mailboxes/" + box + "/outbox").status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/mail/webhook-urls").status()).isEqualTo(403);
  }

  @Test
  void formattedMailWithBccAndAFileGoesOutOnceWithBccOnlyInTheEnvelope() throws Exception {
    var ws = signUp("send-rich");
    String address = "amara-" + System.nanoTime() + "@rich.test";
    String to = "client-" + System.nanoTime() + "@acme.test";
    String hidden = "boss-" + System.nanoTime() + "@acme.test";
    host.setUser(to, to, "pw");
    host.setUser(hidden, hidden, "pw");
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal", true)).text("id");
    var up = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/uploads",
        new com.companybrain.support.Browser.Multipart("file", "quote.csv", "text/csv", "Item,Price\nDesk,120\n".getBytes(StandardCharsets.UTF_8)));
    assertThat(up.status()).isEqualTo(201);
    String file = up.text("id");
    var send = new HashMap<String, Object>();
    send.put("to", List.of(to));
    send.put("bcc", List.of(hidden));
    send.put("subject", "Your quote");
    send.put("body", "");
    send.put("bodyHtml", "<p>Here is the <strong>quote</strong>.</p>");
    send.put("uploadIds", List.of(file));
    assertThat(ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", send).status()).isEqualTo(202);
    // a file on its way can't be removed or reused
    assertThat(ws.owner().delete("/api/v1/mail/uploads/" + file).status()).isEqualTo(404);
    process(ws.slug());
    assertThat(statusOf(ws.owner(), box)).isEqualTo("sent");
    assertThat(host.waitForIncomingEmail(5000, 2)).as("one copy each for To and Bcc").isTrue();
    var got = java.util.Arrays.stream(host.getReceivedMessages()).filter(m -> {
      try {
        return "Your quote".equals(m.getSubject());
      } catch (jakarta.mail.MessagingException e) {
        return false;
      }
    }).toList();
    assertThat(got).hasSize(2);
    var m = got.get(0);
    assertThat(m.getHeader("Bcc")).as("Bcc never travels in the message").isNull();
    String raw = new String(com.icegreen.greenmail.util.GreenMailUtil.getWholeMessage(m).getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
    assertThat(raw).doesNotContain(hidden).contains("multipart/mixed").contains("multipart/alternative").contains("text/html").contains("quote.csv");
    assertThat(com.icegreen.greenmail.util.GreenMailUtil.getBody(m)).isNotBlank();
  }

  @Test
  void postmarkGetsTheFormattedTextBccAndFiles() throws Exception {
    var ws = signUp("send-pm-rich");
    String address = "amara-" + System.nanoTime() + "@pmrich.test";
    verifyDomain(ws.owner(), "pmrich.test");
    String box = ws.owner().post("/api/v1/mail/mailboxes", withoutSmtp(connect(address, "personal", false))).text("id");
    sesStatus = 403;
    String file = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/uploads",
        new com.companybrain.support.Browser.Multipart("file", "plan.txt", "text/plain", "The plan".getBytes(StandardCharsets.UTF_8))).text("id");
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("a@acme.test"), "bcc", List.of("b@acme.test"), "subject", "Plan",
        "body", "The plan", "bodyHtml", "<p>The <em>plan</em></p>", "uploadIds", List.of(file)));
    process(ws.slug());
    assertThat(pmBody.get()).contains("\"Bcc\":\"b@acme.test\"").contains("\"HtmlBody\"").contains("<em>plan</em>").contains("\"Name\":\"plan.txt\"");
  }

  @Test
  void newMessageDraftsAreTheWritersOwnAndSendingRemovesThem() throws Exception {
    var ws = signUp("send-drafts");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String address = "amara-" + System.nanoTime() + "@drafts.test";
    String box = ws.owner().post("/api/v1/mail/mailboxes", connect(address, "personal", true)).text("id");
    String id = java.util.UUID.randomUUID().toString();
    var saved = ws.owner().put("/api/v1/mail/drafts/" + id, Map.of("mailboxId", box, "to", List.of("x@acme.test"), "subject", "Plan", "body", "First go"));
    assertThat(saved.status()).isEqualTo(200);
    // autosave repeats under the same id
    ws.owner().put("/api/v1/mail/drafts/" + id, Map.of("mailboxId", box, "to", List.of("x@acme.test"), "subject", "Plan", "body", "Second go"));
    var list = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/drafts").body();
    assertThat(list).hasSize(1);
    assertThat(list.get(0).path("body").asString()).isEqualTo("Second go");
    assertThat(list.get(0).path("threadId").isNull()).isTrue();
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/counts").body().path("drafts").asInt()).isEqualTo(1);
    // nobody else can read, overwrite or discard it
    assertThat(kofi.get("/api/v1/mail/drafts/" + id).status()).isEqualTo(404);
    assertThat(kofi.delete("/api/v1/mail/drafts/" + id).status()).isEqualTo(404);
    assertThat(kofi.put("/api/v1/mail/drafts/" + id, Map.of("mailboxId", box, "body", "mine now")).status()).isEqualTo(404);
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("x@acme.test"), "subject", "Plan", "body", "Second go", "draftId", id));
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/drafts").body()).isEmpty();
    // AI help is off unless the workspace's operator turns it on
    assertThat(ws.owner().get("/api/v1/mail/features").body().path("ai").asBoolean()).isFalse();
  }
}
