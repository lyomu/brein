package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

/** Mail domains (DNS checks), mailbox connection, credential sealing and who may see what (ADR 0037). */
@Import(MailSetupIT.Stand.class)
class MailSetupIT extends IntegrationTest {
  static final Map<String, List<String>> DNS = new ConcurrentHashMap<>();
  static volatile String hostProblem = null;

  @TestConfiguration
  static class Stand {
    @Bean
    @Primary
    DnsResolver dns() {
      return (name, type) -> DNS.getOrDefault(type + " " + name, List.of());
    }

    @Bean
    @Primary
    MailConnector connector() {
      return s -> "wrong-password".equals(s.password()) ? "The mail host refused the username or password." : hostProblem;
    }
  }

  @BeforeEach
  void reset() {
    DNS.clear();
    hostProblem = null;
  }

  private static String token(Browser b, String domainId) {
    for (var r : b.post("/api/v1/mail/domains/" + domainId + "/check", Map.of()).body().path("records")) {
      if (r.path("value").asString().startsWith("brain-verify=")) return r.path("value").asString();
    }
    throw new AssertionError("no verify record");
  }

  private static void publishAll(String domain, String verify) {
    String bd = "mail.brain.example";
    DNS.put("TXT " + domain, List.of(verify, "v=spf1 include:_spf.google.com ~all"));
    for (int i = 1; i <= 3; i++) DNS.put("CNAME s" + i + "._domainkey." + domain, List.of("s" + i + ".dkim." + bd));
    DNS.put("MX bounce." + domain, List.of("10 feedback." + bd + "."));
  }

  @Test
  void aDomainIsVerifiedOnlyWhenEveryRequiredRecordPasses() {
    var ws = signUp("mail-dom");
    var added = ws.owner().post("/api/v1/mail/domains", Map.of("domain", "Example.COM"));
    assertThat(added.status()).isEqualTo(201);
    assertThat(added.body().path("domain").asString()).isEqualTo("example.com");
    assertThat(added.body().path("status").asString()).isEqualTo("pending");
    assertThat(ws.owner().post("/api/v1/mail/domains", Map.of("domain", "example.com")).status()).isEqualTo(409);
    assertThat(ws.owner().post("/api/v1/mail/domains", Map.of("domain", "not a domain")).status()).isEqualTo(400);
    String id = added.text("id");
    String verify = token(ws.owner(), id);
    // the owner already has an SPF record that doesn't include Brain: it is "wrong" and we show the merged value
    publishAll("example.com", verify);
    var checked = ws.owner().post("/api/v1/mail/domains/" + id + "/check", Map.of()).body();
    assertThat(checked.path("status").asString()).isEqualTo("pending");
    var spf = java.util.stream.StreamSupport.stream(checked.path("records").spliterator(), false).filter(r -> r.path("value").asString().startsWith("v=spf1")).findFirst().orElseThrow();
    assertThat(spf.path("status").asString()).isEqualTo("wrong");
    assertThat(spf.path("found").asString()).contains("include:_spf.google.com").contains("include:spf.mail.brain.example");
    // add Brain to the one SPF record
    DNS.put("TXT example.com", List.of(verify, "v=spf1 include:_spf.google.com include:spf.mail.brain.example ~all"));
    assertThat(ws.owner().post("/api/v1/mail/domains/" + id + "/check", Map.of()).body().path("status").asString()).isEqualTo("verified");
    // the watcher notices a record removed later
    DNS.remove("CNAME s2._domainkey.example.com");
    assertThat(ws.owner().post("/api/v1/mail/domains/" + id + "/check", Map.of()).body().path("status").asString()).isEqualTo("broken");
    assertThat(ws.owner().get("/api/v1/notifications").body().toString()).contains("needs a DNS fix");
    assertThat(ws.owner().delete("/api/v1/mail/domains/" + id).status()).isEqualTo(204);
  }

  @Test
  void onlyManagersSetUpDomainsAndGuestsHaveNoMail() {
    var ws = signUp("mail-acl");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(kofi.post("/api/v1/mail/domains", Map.of("domain", "example.org")).status()).isEqualTo(403);
    assertThat(kofi.get("/api/v1/mail/domains").status()).isEqualTo(403);
    assertThat(guest.get("/api/v1/mail/mailboxes").status()).isEqualTo(403);
    assertThat(guest.post("/api/v1/mail/discover", Map.of("address", "a@example.org")).status()).isEqualTo(403);
  }

  @Test
  void discoveryUsesKnownHostsThenDnsThenAGuess() {
    var ws = signUp("mail-disc");
    assertThat(ws.owner().post("/api/v1/mail/discover", Map.of("address", "me@gmail.com")).body().path("imapHost").asString()).isEqualTo("imap.gmail.com");
    DNS.put("SRV _imaps._tcp.corp.example", List.of("0 1 993 mail.corp.example."));
    DNS.put("SRV _submission._tcp.corp.example", List.of("0 1 465 smtp.corp.example."));
    var viaDns = ws.owner().post("/api/v1/mail/discover", Map.of("address", "amara@corp.example")).body();
    assertThat(viaDns.path("source").asString()).isEqualTo("dns");
    assertThat(viaDns.path("imapHost").asString()).isEqualTo("mail.corp.example");
    assertThat(viaDns.path("smtpPort").asInt()).isEqualTo(465);
    var guess = ws.owner().post("/api/v1/mail/discover", Map.of("address", "x@unknown.example")).body();
    assertThat(guess.path("source").asString()).isEqualTo("guess");
    assertThat(guess.path("imapHost").asString()).isEqualTo("imap.unknown.example");
  }

  private static Map<String, Object> connect(String address, String kind, String password, List<String> members) {
    var m = new java.util.HashMap<String, Object>();
    m.put("address", address);
    m.put("kind", kind);
    m.put("password", password);
    m.put("server", Map.of("imapHost", "imap.example.org", "imapPort", 993, "imapTls", "tls", "smtpHost", "smtp.example.org", "smtpPort", 587, "smtpTls", "starttls", "source", "guess"));
    if (members != null) m.put("members", members);
    return m;
  }

  @Test
  void aMailboxIsCheckedBeforeItIsSavedAndItsPasswordIsNeverReturned() {
    var ws = signUp("mail-box");
    var bad = ws.owner().post("/api/v1/mail/mailboxes", connect("amara@example.org", "personal", "wrong-password", null));
    assertThat(bad.status()).isEqualTo(400);
    assertThat(bad.body().path("code").asString()).isEqualTo("connection_failed");
    assertThat(ws.owner().get("/api/v1/mail/mailboxes").body()).isEmpty();
    hostProblem = "Could not reach the incoming (IMAP) server: timed out";
    assertThat(ws.owner().post("/api/v1/mail/mailboxes", connect("amara@example.org", "personal", "s3cret-pass", null)).status()).isEqualTo(400);
    hostProblem = null;
    var ok = ws.owner().post("/api/v1/mail/mailboxes", connect("amara@example.org", "personal", "s3cret-pass", null));
    assertThat(ok.status()).isEqualTo(201);
    assertThat(ok.body().toString()).doesNotContain("s3cret-pass").doesNotContain("credentials");
    assertThat(ws.owner().post("/api/v1/mail/mailboxes", connect("amara@example.org", "personal", "s3cret-pass", null)).status()).isEqualTo(409);
    // sealed in the database, and only the workspace's own key opens it
    String sealed;
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery("select credentials from mailboxes where address = 'amara@example.org'")) {
      rs.next();
      sealed = rs.getString(1);
    } catch (java.sql.SQLException e) {
      throw new AssertionError(e);
    }
    assertThat(sealed).isNotBlank().doesNotContain("s3cret-pass");
  }

  @Test
  void personalMailIsPrivateAndSharedInboxesBelongToTheirMembers() {
    var ws = signUp("mail-share");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    String kofiId = kofi.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    assertThat(kofi.post("/api/v1/mail/mailboxes", connect("kofi@example.org", "personal", "pw", null)).status()).isEqualTo(201);
    // nobody else sees a personal mailbox, not even the owner of the workspace
    assertThat(ws.owner().get("/api/v1/mail/mailboxes").body()).isEmpty();
    assertThat(priya.get("/api/v1/mail/mailboxes").body()).isEmpty();
    // a member may not connect a shared inbox
    assertThat(priya.post("/api/v1/mail/mailboxes", connect("support@example.org", "shared", "pw", null)).status()).isEqualTo(403);
    var shared = ws.owner().post("/api/v1/mail/mailboxes", connect("support@example.org", "shared", "pw", List.of(kofiId)));
    assertThat(shared.status()).isEqualTo(201);
    String id = shared.text("id");
    assertThat(kofi.get("/api/v1/mail/mailboxes").body()).hasSize(2);
    assertThat(priya.get("/api/v1/mail/mailboxes").body()).isEmpty();
    assertThat(ws.owner().get("/api/v1/mail/mailboxes").body()).hasSize(1);
    // those who can open it see who else can; to anyone else it doesn't exist
    assertThat(kofi.get("/api/v1/mail/mailboxes/" + id + "/members").body().path(0).path("membershipId").asString()).isEqualTo(kofiId);
    assertThat(priya.get("/api/v1/mail/mailboxes/" + id + "/members").status()).isEqualTo(404);
    assertThat(priya.put("/api/v1/mail/mailboxes/" + id + "/members", Map.of("members", List.of())).status()).isEqualTo(403);
    assertThat(priya.delete("/api/v1/mail/mailboxes/" + id).status()).isIn(403, 404);
    assertThat(ws.owner().delete("/api/v1/mail/mailboxes/" + id).status()).isEqualTo(204);
    assertThat(kofi.get("/api/v1/mail/mailboxes").body()).hasSize(1);
  }
}
