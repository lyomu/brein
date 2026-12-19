package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetup;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

/** IMAP IDLE: with the poll switched far into the future, only the server's push can bring new mail in (ADR 0037). */
@TestPropertySource(properties = {
    "cb.mail.worker-enabled=true",
    "cb.mail.sync-poll-millis=3600000",
    "cb.mail.send-poll-millis=3600000",
    "cb.mail.dns-poll-millis=3600000",
    "cb.mail.idle-reconcile-millis=500",
})
class MailIdleIT extends IntegrationTest {
  static GreenMail server;

  @Autowired MailIdleWatcher watcher;

  @BeforeAll
  static void start() {
    server = new GreenMail(new ServerSetup(0, "127.0.0.1", ServerSetup.PROTOCOL_IMAP));
    server.start();
  }

  @AfterAll
  static void stop() {
    server.stop();
  }

  @Test
  void newMailArrivesWithoutWaitingForThePoll() throws Exception {
    String address = "idle-" + System.nanoTime() + "@sync.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-idle");
    var body = Map.of("address", address, "kind", "personal", "username", address, "password", "pw-" + address,
        "server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"));
    String box = ws.owner().post("/api/v1/mail/mailboxes", body).text("id");
    long until = System.currentTimeMillis() + 15000;
    while (watcher.watching() == 0 && System.currentTimeMillis() < until) Thread.sleep(200);
    assertThat(watcher.watching()).as("an idle connection is held").isGreaterThan(0);
    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp")));
    m.setFrom(new InternetAddress("client@acme.test"));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, address);
    m.setSubject("Pushed in");
    m.setText("Did this arrive quickly?");
    user.deliver(m);
    until = System.currentTimeMillis() + 15000;
    int found = 0;
    while (found == 0 && System.currentTimeMillis() < until) {
      found = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().size();
      if (found == 0) Thread.sleep(300);
    }
    assertThat(found).as("the message was pulled in by IDLE, not by the hourly poll").isEqualTo(1);
  }
}
