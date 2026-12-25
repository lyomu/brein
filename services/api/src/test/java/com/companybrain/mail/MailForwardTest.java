package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Properties;
import org.junit.jupiter.api.Test;

/** The forwarded part of a forward and how its pictures are packed (ADR 0037). */
class MailForwardTest {

  @Test
  void theOriginalKeepsItsLayoutButLosesEverythingActive() {
    String out = MailForward.clean("""
        <html><head><title>t</title><style>body{x:y}</style><script>a()</script></head>
        <body bgcolor="#fff"><table style="width:100%"><tr><td onmouseover='a()' ONCLICK=a()>Hi <b>there</b></td></tr></table>
        <img src="cid:logo%40acme.test"><img src="https://pics.test/a.png"><a href=" javascript:a()">x</a><a href="https://ok.test">ok</a>
        <iframe src="https://evil.test"></iframe><form action="/x"><input name="a"><button>go</button></form><svg><script>a()</script></svg></body></html>""");
    assertThat(out).contains("<table style=\"width:100%\">", "Hi <b>there</b>", "cid:logo%40acme.test", "https://pics.test/a.png", "href=\"https://ok.test\"")
        .doesNotContainIgnoringCase("onmouseover").doesNotContainIgnoringCase("onclick")
        .doesNotContain("<script", "javascript:", "<iframe", "<form", "<input", "<button", "<svg", "<style", "<title", "<body", "<html");
    assertThat(MailForward.shows(out, "logo@acme.test")).isTrue();
    assertThat(MailForward.shows(out, "other@acme.test")).isFalse();
  }

  @Test
  void aTextOnlyOriginalIsQuotedAsTextWithTheHeader() {
    var block = MailForward.block(new MailForward.Original("dana@acme.test", "", OffsetDateTime.parse("2031-03-03T10:00:00Z"), "Hi <you>",
        List.of("me@x.test"), List.of("ops@acme.test"), "Line one\nLine two", null));
    assertThat(block.text()).isEqualTo("""
        ---------- Forwarded message ---------
        From: dana@acme.test
        Date: Mon, 3 Mar 2031 at 10:00 UTC
        Subject: Hi <you>
        To: me@x.test
        Cc: ops@acme.test

        Line one
        Line two""");
    assertThat(block.html()).contains("Subject: Hi &lt;you&gt;", "Line one<br>Line two");
  }

  @Test
  void onlyPicturesTheHtmlShowsGoInlineAndEverythingElseIsAttached() throws Exception {
    var m = new MimeMessage(Session.getInstance(new Properties()));
    var shown = new MailUploads.FileBytes("chart.png", "image/png", new byte[] {1, 2}, "chart@acme.test");
    var file = new MailUploads.FileBytes("notes.txt", "text/plain", "n".getBytes(), null);
    MailOutbox.build(m, "text", "<p><img src=\"cid:chart@acme.test\"></p>", List.of(shown, file));
    m.saveChanges();
    var mixed = (MimeMultipart) m.getContent();
    var alt = (MimeMultipart) mixed.getBodyPart(0).getContent();
    var related = (MimeMultipart) alt.getBodyPart(1).getContent();
    assertThat(related.getContentType()).startsWith("multipart/related");
    assertThat(((MimeBodyPart) related.getBodyPart(1)).getContentID()).isEqualTo("<chart@acme.test>");
    assertThat(mixed.getBodyPart(1).getFileName()).isEqualTo("notes.txt");

    // without HTML there is nowhere to show a picture, so it is attached like any file
    var plain = new MimeMessage(Session.getInstance(new Properties()));
    MailOutbox.build(plain, "text", null, List.of(shown));
    plain.saveChanges();
    var parts = (MimeMultipart) plain.getContent();
    assertThat(parts.getCount()).isEqualTo(2);
    assertThat(parts.getBodyPart(1).getDisposition()).isEqualTo("attachment");
  }
}
