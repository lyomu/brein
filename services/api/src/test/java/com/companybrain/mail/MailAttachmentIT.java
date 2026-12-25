package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetup;
import com.sun.net.httpserver.HttpServer;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Attachments are scanned (here by a stand-in that speaks the ClamAV protocol) and only clean ones can be downloaded; mail health for managers (ADR 0037). */
class MailAttachmentIT extends IntegrationTest {
  static GreenMail server;
  static final Map<String, byte[]> OBJECTS = new ConcurrentHashMap<>();
  static HttpServer s3;
  static ServerSocket clam;
  static volatile boolean scannerUp = true;

  @Autowired MailAttachments attachments;
  @Autowired MailOutbox outbox;
  @Autowired TenantDirectory tenants;

  @BeforeAll
  static void start() throws Exception {
    server = new GreenMail(new ServerSetup[] {new ServerSetup(0, "127.0.0.1", ServerSetup.PROTOCOL_IMAP), new ServerSetup(0, "127.0.0.1", ServerSetup.PROTOCOL_SMTP)});
    server.start();
    s3 = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    s3.createContext("/", ex -> {
      String path = ex.getRequestURI().getRawPath();
      byte[] out = new byte[0];
      int status = 200;
      switch (ex.getRequestMethod()) {
        case "PUT" -> { byte[] body = ex.getRequestBody().readAllBytes(); if (path.chars().filter(c -> c == '/').count() > 1) OBJECTS.put(path, body); }
        case "GET" -> { var o = OBJECTS.get(path); if (o == null) status = 404; else out = o; }
        case "DELETE" -> { OBJECTS.remove(path); status = 204; }
        default -> status = 405;
      }
      ex.sendResponseHeaders(status, status == 204 ? -1 : out.length);
      if (status != 204) ex.getResponseBody().write(out);
      ex.close();
    });
    s3.start();
    clam = new ServerSocket(0, 5, java.net.InetAddress.getByName("127.0.0.1"));
    Thread.ofVirtual().start(() -> {
      while (!clam.isClosed()) {
        try (var c = clam.accept()) {
          var in = new DataInputStream(c.getInputStream());
          in.readNBytes("zINSTREAM\0".length());
          var data = new ByteArrayOutputStream();
          int n;
          while ((n = in.readInt()) > 0) data.write(in.readNBytes(n));
          boolean bad = data.toString(StandardCharsets.ISO_8859_1).contains("EICAR-TEST");
          c.getOutputStream().write((bad ? "stream: Eicar-Test-Signature FOUND" : "stream: OK").getBytes(StandardCharsets.US_ASCII));
          c.getOutputStream().write(0);
        } catch (IOException ignored) {
          // closed during shutdown
        }
      }
    });
  }

  @AfterAll
  static void stop() throws Exception {
    server.stop();
    s3.stop(0);
    clam.close();
  }

  @DynamicPropertySource
  static void props(DynamicPropertyRegistry r) {
    r.add("cb.storage.endpoint", () -> "http://127.0.0.1:" + s3.getAddress().getPort());
    r.add("cb.storage.access-key", () -> "testkey");
    r.add("cb.storage.secret-key", () -> "testsecret");
    r.add("cb.mail.clamav.host", () -> "127.0.0.1");
    r.add("cb.mail.clamav.port", () -> String.valueOf(clam.getLocalPort()));
    r.add("cb.mail.undo-seconds", () -> "1");
  }

  private static MimeMessage withAttachments(String from, String to) throws Exception {
    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp")));
    m.setFrom(new InternetAddress(from));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, to);
    m.setSubject("Files for you");
    var mp = new MimeMultipart("mixed");
    var text = new MimeBodyPart();
    text.setText("See the two files.");
    mp.addBodyPart(text);
    for (var f : new String[][] {{"notes.txt", "Quarterly notes"}, {"invoice.txt", "X5O!P%@AP EICAR-TEST-FILE"}}) {
      var part = new MimeBodyPart();
      part.setContent(f[1], "text/plain");
      part.setFileName(f[0]);
      part.setDisposition("attachment");
      mp.addBodyPart(part);
    }
    m.setContent(mp);
    return m;
  }

  @Test
  void onlyCleanAttachmentsCanBeDownloadedAndAVirusIsBlockedAndRemoved() throws Exception {
    String address = "files-" + System.nanoTime() + "@scan.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-scan");
    var body = Map.of("address", address, "kind", "personal", "username", address, "password", "pw-" + address,
        "server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"));
    String box = ws.owner().post("/api/v1/mail/mailboxes", body).text("id");
    user.deliver(withAttachments("sender@acme.test", address));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    var thread = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    var atts = ws.owner().get("/api/v1/mail/threads/" + thread).body().path("messages").get(0).path("attachments");
    assertThat(atts).hasSize(2);
    String notes = null, invoice = null;
    for (var a : atts) {
      assertThat(a.path("scanStatus").asString()).isEqualTo("pending");
      if (a.path("fileName").asString().equals("notes.txt")) notes = a.path("id").asString();
      else invoice = a.path("id").asString();
    }
    // not scanned yet: refused, with the reason
    assertThat(ws.owner().getForBytes("/api/v1/mail/attachments/" + notes).status()).isEqualTo(409);

    var tenant = tenants.findBySlug(ws.slug()).orElseThrow();
    assertThat(TenantContext.callAs(tenant.id(), attachments::scanPending)).isGreaterThanOrEqualTo(2);
    atts = ws.owner().get("/api/v1/mail/threads/" + thread).body().path("messages").get(0).path("attachments");
    for (var a : atts) {
      assertThat(a.path("scanStatus").asString()).isEqualTo(a.path("fileName").asString().equals("notes.txt") ? "clean" : "infected");
    }
    var ok = ws.owner().getForBytes("/api/v1/mail/attachments/" + notes);
    assertThat(ok.status()).isEqualTo(200);
    assertThat(new String(ok.bytes(), StandardCharsets.UTF_8)).contains("Quarterly notes");
    assertThat(ws.owner().getForBytes("/api/v1/mail/attachments/" + invoice).status()).isEqualTo(409);
    assertThat(OBJECTS.entrySet().stream().filter(e -> e.getKey().contains("/att/")).anyMatch(e -> new String(e.getValue(), StandardCharsets.ISO_8859_1).contains("EICAR-TEST"))).as("the infected file's bytes were removed").isFalse();

    // someone who can't open the personal mailbox can't tell the attachment exists
    var kofi = invite(ws, "kofi-" + System.nanoTime() + "@scan.test", "member", null);
    assertThat(kofi.getForBytes("/api/v1/mail/attachments/" + notes).status()).isEqualTo(404);

    // forwarding carries the clean file only, never the infected one
    String message = ws.owner().get("/api/v1/mail/threads/" + thread).body().path("messages").get(0).path("id").asString();
    var files = TenantContext.callAs(tenant.id(), () -> attachments.forwardableFiles(java.util.UUID.fromString(message)));
    assertThat(files).extracting(MailUploads.FileBytes::fileName).containsExactly("notes.txt");
    assertThat(new String(files.get(0).bytes(), StandardCharsets.UTF_8)).contains("Quarterly notes");
    var fwd = ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("colleague@acme.test"), "subject", "Fwd: Files for you",
        "body", "See below", "forwardOf", message));
    assertThat(fwd.status()).isEqualTo(202);
    assertThat(kofi.post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of("x@acme.test"), "subject", "Fwd", "body", "x", "forwardOf", message)).status())
        .isEqualTo(404);
  }

  private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 13, 'I', 'H', 'D', 'R'};

  private static MimeMessage withPicture(String from, String to) throws Exception {
    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp")));
    m.setFrom(new InternetAddress(from, "Dana Sender"));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, to);
    m.setSubject("Numbers with a chart");
    var alt = new MimeMultipart("alternative");
    var text = new MimeBodyPart();
    text.setText("Quarterly numbers are up.");
    alt.addBodyPart(text);
    var related = new MimeMultipart("related");
    var html = new MimeBodyPart();
    html.setContent("<html><head><style>p{color:red}</style></head><body><p onclick=\"steal()\">Quarterly <b>numbers</b> are up.</p>"
        + "<img src=\"cid:chart@acme.test\" alt=\"chart\"><a href=\"javascript:steal()\">x</a><script>steal()</script></body></html>", "text/html; charset=utf-8");
    related.addBodyPart(html);
    var pic = new MimeBodyPart();
    pic.setContent(PNG, "image/png");
    pic.setFileName("chart.png");
    pic.setDisposition("inline");
    pic.setContentID("<chart@acme.test>");
    related.addBodyPart(pic);
    var relatedPart = new MimeBodyPart();
    relatedPart.setContent(related);
    alt.addBodyPart(relatedPart);
    var altPart = new MimeBodyPart();
    altPart.setContent(alt);
    var mixed = new MimeMultipart("mixed");
    mixed.addBodyPart(altPart);
    var file = new MimeBodyPart();
    file.setContent("Quarterly notes", "text/plain");
    file.setFileName("notes.txt");
    file.setDisposition("attachment");
    mixed.addBodyPart(file);
    m.setContent(mixed);
    return m;
  }

  @Test
  void aForwardKeepsTheOriginalsFormattingWithItsPictureInPlaceAndItsFilesAttached() throws Exception {
    String address = "fwd-" + System.nanoTime() + "@scan.test";
    String colleague = "colleague-" + System.nanoTime() + "@acme.test";
    var user = server.setUser(address, address, "pw-" + address);
    server.setUser(colleague, colleague, "pw");
    var ws = signUp("mail-fwd");
    var body = new java.util.HashMap<String, Object>(Map.of("address", address, "kind", "personal", "username", address, "password", "pw-" + address, "sendVia", "own_smtp",
        "server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "smtpHost", "127.0.0.1",
            "smtpPort", server.getSmtp().getPort(), "smtpTls", "none", "source", "guess")));
    String box = ws.owner().post("/api/v1/mail/mailboxes", body).text("id");
    user.deliver(withPicture("dana@acme.test", address));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    var tenant = tenants.findBySlug(ws.slug()).orElseThrow();
    TenantContext.callAs(tenant.id(), attachments::scanPending);
    var thread = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    String message = ws.owner().get("/api/v1/mail/threads/" + thread).body().path("messages").get(0).path("id").asString();

    assertThat(ws.owner().post("/api/v1/mail/mailboxes/" + box + "/send", Map.of("to", List.of(colleague), "subject", "Fwd: Numbers with a chart",
        "body", "FYI, see the chart", "bodyHtml", "<p>FYI, see the <b>chart</b></p>", "forwardOf", message)).status()).isEqualTo(202);
    Thread.sleep(1300);
    TenantContext.callAs(tenant.id(), outbox::processDue);
    MimeMessage sent = null;
    for (int i = 0; i < 50 && sent == null; i++) {
      for (var m : server.getReceivedMessages()) if ("Fwd: Numbers with a chart".equals(m.getSubject())) sent = m;
      if (sent == null) Thread.sleep(100);
    }
    assertThat(sent).as("the forward reached the colleague").isNotNull();

    // mixed: [alternative: [text, related: [html, picture]], notes.txt]
    var mixed = (MimeMultipart) sent.getContent();
    assertThat(mixed.getContentType()).startsWith("multipart/mixed");
    assertThat(mixed.getCount()).isEqualTo(2);
    var alt = (MimeMultipart) mixed.getBodyPart(0).getContent();
    String text = (String) alt.getBodyPart(0).getContent();
    assertThat(text).startsWith("FYI, see the chart").contains("---------- Forwarded message ---------", "From: Dana Sender <dana@acme.test>", "Quarterly numbers are up.");
    var related = (MimeMultipart) alt.getBodyPart(1).getContent();
    assertThat(related.getContentType()).startsWith("multipart/related");
    String html = (String) related.getBodyPart(0).getContent();
    assertThat(html).contains("<b>chart</b>", "Forwarded message", "Quarterly <b>numbers</b>", "cid:chart@acme.test")
        .doesNotContain("<script", "onclick", "javascript:", "p{color:red}");
    assertThat(html.indexOf("FYI")).isLessThan(html.indexOf("Forwarded message"));
    var picture = (MimeBodyPart) related.getBodyPart(1);
    assertThat(picture.getContentID()).isEqualTo("<chart@acme.test>");
    assertThat(picture.getDisposition()).isEqualTo("inline");
    var file = (MimeBodyPart) mixed.getBodyPart(1);
    assertThat(file.getFileName()).isEqualTo("notes.txt");
    assertThat(file.getDisposition()).isEqualTo("attachment");
  }

  @Test
  void mailHealthIsForManagersAndShowsWhatIsHappening() throws Exception {
    String address = "health-" + System.nanoTime() + "@scan.test";
    server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-health");
    var body = Map.of("address", address, "kind", "personal", "username", address, "password", "pw-" + address,
        "server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"));
    String box = ws.owner().post("/api/v1/mail/mailboxes", body).text("id");
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    var h = ws.owner().get("/api/v1/mail/health").body();
    assertThat(h.path("mailboxes")).hasSize(1);
    var row = h.path("mailboxes").get(0);
    assertThat(row.path("address").asString()).isEqualTo(address);
    assertThat(row.path("health").asString()).isEqualTo("ok");
    assertThat(row.path("behind").asBoolean()).isFalse();
    assertThat(row.path("queued").asInt()).isZero();
    assertThat(h.path("scannerConfigured").asBoolean()).isTrue();
    assertThat(h.path("fileStoreEnabled").asBoolean()).isTrue();
    assertThat(h.path("brainDomainIsPlaceholder").asBoolean()).isTrue();
    var member = invite(ws, "pri-" + System.nanoTime() + "@scan.test", "member", null);
    assertThat(member.get("/api/v1/mail/health").status()).isEqualTo(403);
  }
}
