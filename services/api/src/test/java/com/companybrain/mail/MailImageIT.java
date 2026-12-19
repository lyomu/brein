package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetup;
import com.sun.net.httpserver.HttpServer;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import java.net.InetSocketAddress;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Pictures in received mail: inline (cid) pictures are listed with their content id, and linked
 * pictures go through the server's picture proxy (ADR 0037). The picture host here is a stand-in on
 * the loopback address, so the test switches on the two test-only settings that normally keep the
 * proxy away from private addresses and plain http (those rules are covered by ImageGuardTest).
 */
class MailImageIT extends IntegrationTest {
  static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 'I', 'H', 'D', 'R'};
  static GreenMail server;
  static HttpServer pics;
  static String base;

  @BeforeAll
  static void start() throws Exception {
    server = new GreenMail(new ServerSetup(0, "127.0.0.1", ServerSetup.PROTOCOL_IMAP));
    server.start();
    pics = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    serve("/pic.png", "image/png", PNG);
    serve("/page", "image/png", "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8));
    serve("/vector.svg", "image/svg+xml", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8));
    serve("/big.png", "image/png", java.util.Arrays.copyOf(PNG, 9000));
    pics.createContext("/redir", ex -> {
      ex.getResponseHeaders().add("Location", "/pic.png");
      ex.sendResponseHeaders(302, -1);
      ex.close();
    });
    pics.createContext("/loop", ex -> {
      ex.getResponseHeaders().add("Location", "/loop");
      ex.sendResponseHeaders(302, -1);
      ex.close();
    });
    pics.start();
    base = "http://127.0.0.1:" + pics.getAddress().getPort();
  }

  private static void serve(String path, String type, byte[] body) {
    pics.createContext(path, ex -> {
      ex.getResponseHeaders().add("Content-Type", type);
      ex.sendResponseHeaders(200, body.length);
      ex.getResponseBody().write(body);
      ex.close();
    });
  }

  @AfterAll
  static void stop() {
    server.stop();
    pics.stop(0);
  }

  @DynamicPropertySource
  static void props(DynamicPropertyRegistry r) {
    r.add("cb.mail.image-proxy.allow-private-hosts", () -> "true");
    r.add("cb.mail.image-proxy.allow-plain-http", () -> "true");
    r.add("cb.mail.image-proxy.max-bytes", () -> "4096");
  }

  private static String q(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8);
  }

  @Test
  void inlinePicturesAreListedAndLinkedPicturesComeThroughTheProxyForPeopleWhoCanOpenTheMail() throws Exception {
    String address = "pics-" + System.nanoTime() + "@img.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-img");
    var body = new HashMap<String, Object>(Map.of("address", address, "kind", "personal", "username", address, "password", "pw-" + address));
    body.put("server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"));
    String box = ws.owner().post("/api/v1/mail/mailboxes", body).text("id");

    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp")));
    m.setFrom(new InternetAddress("news@acme.test"));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, address);
    m.setSubject("Newsletter");
    var related = new MimeMultipart("related");
    var html = new MimeBodyPart();
    String linked = base + "/pic.png?a=1&b=2";
    html.setContent("<p>Hi</p><img src=\"cid:logo@acme.test\"><img src=\"" + linked.replace("&", "&amp;") + "\"><img src=\"" + base + "/redir\">"
        + "<img src=\"" + base + "/page\"><img src=\"" + base + "/vector.svg\"><img src=\"" + base + "/big.png\"><img src=\"" + base + "/loop\">", "text/html; charset=utf-8");
    related.addBodyPart(html);
    var logo = new MimeBodyPart();
    logo.setContent(new String(PNG, StandardCharsets.ISO_8859_1), "image/png");
    logo.setFileName("logo.png");
    logo.setDisposition("inline");
    logo.setContentID("<logo@acme.test>");
    related.addBodyPart(logo);
    m.setContent(related);
    user.deliver(m);
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());

    var thread = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    var msg = ws.owner().get("/api/v1/mail/threads/" + thread).body().path("messages").get(0);
    String id = msg.path("id").asString();
    // the inline picture is listed with the id the HTML points at
    assertThat(msg.path("attachments")).hasSize(1);
    assertThat(msg.path("attachments").get(0).path("contentId").asString()).contains("logo@acme.test");

    String url = "/api/v1/mail/messages/" + id + "/image?url=";
    var ok = ws.owner().getForBytes(url + q(linked));
    assertThat(ok.status()).isEqualTo(200);
    assertThat(ok.bytes()).isEqualTo(PNG);
    assertThat(ws.owner().getForBytes(url + q(base + "/redir")).status()).as("a redirect is followed").isEqualTo(200);

    // refused: not a picture, a vector picture, too large, a redirect loop
    assertThat(ws.owner().getForBytes(url + q(base + "/page")).status()).as("html pretending to be a picture").isEqualTo(502);
    assertThat(ws.owner().getForBytes(url + q(base + "/vector.svg")).status()).isEqualTo(502);
    assertThat(ws.owner().getForBytes(url + q(base + "/big.png")).status()).isEqualTo(502);
    assertThat(ws.owner().getForBytes(url + q(base + "/loop")).status()).isEqualTo(502);

    // a link that is not in the message is not fetched (the proxy is not open), even on the same host
    assertThat(ws.owner().getForBytes(url + q(base + "/pic.png?other=1")).status()).isEqualTo(404);
    assertThat(ws.owner().getForBytes(url + q("http://127.0.0.1:1/internal")).status()).isEqualTo(404);

    // someone who cannot open this personal mailbox gets nothing
    var kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.getForBytes(url + q(linked)).status()).isEqualTo(404);
  }
}
