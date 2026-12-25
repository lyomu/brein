package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.ai.AiProvider;
import com.companybrain.ai.AiRequest;
import com.companybrain.ai.AiResponse;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.icegreen.greenmail.util.GreenMail;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetup;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/**
 * AI help on mail and mail in search (ADR 0037): only mail the asker can open reaches a model, a
 * draft is never sent by itself, and search shows conversations only to people who can open them.
 */
@Import(MailAssistIT.StandInModel.class)
@TestPropertySource(properties = {"cb.mail.ai-enabled=true", "cb.ai.routes.default=stand-in:model-a", "cb.ai.routes.summarise=stand-in:model-a", "cb.ai.routes.write=stand-in:model-a"})
class MailAssistIT extends IntegrationTest {
  static final GreenMail server = new GreenMail(new ServerSetup(0, "127.0.0.1", ServerSetup.PROTOCOL_IMAP));

  static {
    server.start();
  }

  @AfterAll
  static void stop() {
    server.stop();
  }

  static class Recorder implements AiProvider {
    final List<AiRequest> seen = new CopyOnWriteArrayList<>();

    @Override
    public String id() {
      return "stand-in";
    }

    @Override
    public AiResponse complete(String model, AiRequest request) {
      seen.add(request);
      String text = request.feature().equals("mail.summary") ? "- Dana asks for a quote for forty desks" : "Hi Dana,\n\nThe quote is [amount].";
      return new AiResponse("stand-in", model, AiMessage.assistant(text), "end_turn", new AiResponse.Usage(40, 10));
    }

    @Override
    public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
      return complete(model, request);
    }
  }

  @TestConfiguration
  static class StandInModel {
    @Bean
    Recorder recorder() {
      return new Recorder();
    }
  }

  @Autowired Recorder model;

  @BeforeEach
  void reset() {
    model.seen.clear();
  }

  private static MimeMessage mail(String from, String to, String subject, String text, String html) throws Exception {
    var m = new MimeMessage(GreenMailUtil.getSession(new ServerSetup(0, "127.0.0.1", "smtp")));
    m.setFrom(new InternetAddress(from));
    m.setRecipients(jakarta.mail.Message.RecipientType.TO, to);
    m.setSubject(subject);
    var alt = new jakarta.mail.internet.MimeMultipart("alternative");
    var plain = new jakarta.mail.internet.MimeBodyPart();
    plain.setText(text);
    var rich = new jakarta.mail.internet.MimeBodyPart();
    rich.setContent(html, "text/html; charset=utf-8");
    alt.addBodyPart(plain);
    alt.addBodyPart(rich);
    m.setContent(alt);
    return m;
  }

  @Test
  void onlyMailTheAskerCanOpenReachesAModelAndADraftIsNeverSent() throws Exception {
    String address = "amara-" + System.nanoTime() + "@assist.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-assist");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String box = ws.owner().post("/api/v1/mail/mailboxes", Map.of("address", address, "kind", "personal", "username", address, "password", "pw-" + address,
        "server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"))).text("id");
    user.deliver(mail("dana@northwind.test", address, "Desk quote", "Could you quote forty standing desks by Friday?",
        "<p>Could you quote <b>forty</b> standing desks by Friday?</p><img src=\"https://tracker.test/open.gif\">"));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());
    String thread = ws.owner().get("/api/v1/mail/mailboxes/" + box + "/threads?folder=all").body().get(0).path("id").asString();
    assertThat(ws.owner().get("/api/v1/mail/features").body().path("ai").asBoolean()).isTrue();

    // someone who can't open the mailbox gets nothing, and nothing is sent to the model
    assertThat(kofi.post("/api/v1/mail/threads/" + thread + "/ai/summary", Map.of()).status()).isEqualTo(404);
    assertThat(kofi.post("/api/v1/mail/threads/" + thread + "/ai/draft", Map.of()).status()).isEqualTo(404);
    assertThat(model.seen).isEmpty();

    var summary = ws.owner().post("/api/v1/mail/threads/" + thread + "/ai/summary", Map.of());
    assertThat(summary.status()).isEqualTo(200);
    assertThat(summary.text("text")).contains("forty desks");
    assertThat(model.seen).hasSize(1);
    String prompt = model.seen.get(0).messages().get(0).content().toString();
    assertThat(prompt).contains("forty standing desks").doesNotContain("<b>").doesNotContain("tracker.test");
    assertThat(model.seen.get(0).capability()).isEqualTo("summarise");

    var draft = ws.owner().post("/api/v1/mail/threads/" + thread + "/ai/draft", Map.of("instruction", "Say we can deliver next week"));
    assertThat(draft.status()).isEqualTo(200);
    assertThat(draft.text("text")).startsWith("Hi Dana");
    assertThat(model.seen.get(1).messages().get(0).content().toString()).contains("deliver next week");
    // a drafted reply only fills the composer: nothing is queued to send
    assertThat(ws.owner().get("/api/v1/mail/mailboxes/" + box + "/outbox").body()).isEmpty();
  }

  @Test
  void searchFindsConversationsOnlyForPeopleWhoCanOpenThem() throws Exception {
    String address = "priya-" + System.nanoTime() + "@assist.test";
    var user = server.setUser(address, address, "pw-" + address);
    var ws = signUp("mail-search");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String box = ws.owner().post("/api/v1/mail/mailboxes", Map.of("address", address, "kind", "personal", "username", address, "password", "pw-" + address,
        "server", Map.of("imapHost", "127.0.0.1", "imapPort", server.getImap().getPort(), "imapTls", "none", "source", "guess"))).text("id");
    user.deliver(mail("omar@contoso.test", address, "Zeppelin charter", "The zeppelin charter contract is attached.", "<p>The zeppelin charter contract.</p>"));
    ws.owner().post("/api/v1/mail/mailboxes/" + box + "/sync", Map.of());

    var mine = ws.owner().get("/api/v1/search?q=zeppelin").body().path("results");
    assertThat(mine).anySatisfy(r -> {
      assertThat(r.path("type").asString()).isEqualTo("mail");
      assertThat(r.path("title").asString()).isEqualTo("Zeppelin charter");
      assertThat(r.path("link").asString()).contains("/mail?mailbox=" + box);
    });
    assertThat(ws.owner().get("/api/v1/search?q=zeppelin&types=page").body().path("results")).noneMatch(r -> r.path("type").asString().equals("mail"));
    assertThat(kofi.get("/api/v1/search?q=zeppelin").body().path("results")).noneMatch(r -> r.path("type").asString().equals("mail"));
  }
}
