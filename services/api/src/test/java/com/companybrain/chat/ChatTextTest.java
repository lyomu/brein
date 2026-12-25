package com.companybrain.chat;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Reading links and mentions out of a message, and a page's title and picture out of its HTML. */
class ChatTextTest {
  private final ChatPreviews previews = new ChatPreviews(null, null, null, true, 1024, 1024, 1000, false, false);

  @Test
  void findsLinksOutsideCodeTrimmingPunctuation() {
    assertThat(ChatPreviews.links("See https://a.example/x. And (https://b.example/y), `https://c.example/z`"))
        .containsExactly("https://a.example/x", "https://b.example/y");
    assertThat(ChatPreviews.links("```\nhttps://code.example\n``` https://1.example https://2.example https://3.example https://4.example")).hasSize(3)
        .doesNotContain("https://code.example");
    assertThat(ChatPreviews.links("[the plan](https://plan.example/q?a=1)")).containsExactly("https://plan.example/q?a=1");
  }

  @Test
  void readsMentionsInOrderOnce() {
    UUID a = UUID.randomUUID();
    UUID b = UUID.randomUUID();
    assertThat(Chat.mentionIds("<@" + a + "> and <@" + b + "> and <@" + a + "> and <@not-an-id>")).containsExactly(a, b);
  }

  @Test
  void parsesOpenGraphAndFallsBackToTheTitle() {
    var page = previews.parse("""
        <html><head><title>Ignored</title>
        <meta property="og:title" content="Q3 &amp; Q4 plan">
        <meta content='Budget &#8212; draft' name='description'>
        <meta property="og:image" content="/img/cover.png">
        </head></html>""", URI.create("https://www.example.com/a/b"));
    assertThat(page.title()).isEqualTo("Q3 & Q4 plan");
    assertThat(page.description()).isEqualTo("Budget — draft");
    assertThat(page.siteName()).isEqualTo("example.com");
    assertThat(page.image()).isEqualTo("https://www.example.com/img/cover.png");

    var plain = previews.parse("<title> Just a <b>title</b> </title><meta property=\"og:image\" content=\"http://insecure.example/p.png\">", URI.create("https://x.example"));
    assertThat(plain.title()).isEqualTo("Just a title");
    assertThat(plain.image()).isNull();
  }
}
