package com.companybrain.wiki;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Emoji reactions and suggested edits: who may do what, and that the page itself is never changed by the server. */
class WikiSocialIT extends IntegrationTest {
  private static String page(Browser who, String title) {
    return who.post("/api/v1/wiki/pages", Map.of("title", title)).text("id");
  }

  private static void shareWithMembersAs(Workspace ws, String pageId, String level) {
    String owner = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    var res = ws.owner().put("/api/v1/wiki/pages/" + pageId + "/sharing", Map.of("workspaceAccess", level,
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", owner, "relation", "owner")), "includeSubpages", true));
    assertThat(res.status()).isEqualTo(200);
  }

  @Test
  void reactionsAreCountedOncePerPersonAndEmoji() {
    var ws = signUp("react-count");
    String id = page(ws.owner(), "Notes");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + id + "/reactions";

    assertThat(ws.owner().put(base, Map.of("emoji", "👍")).status()).isEqualTo(204);
    assertThat(ws.owner().put(base, Map.of("emoji", "👍")).status()).isEqualTo(204); // again: no change
    assertThat(kofi.put(base, Map.of("emoji", "👍")).status()).isEqualTo(204);

    var asKofi = kofi.get(base).body();
    assertThat(asKofi).hasSize(1);
    assertThat(asKofi.get(0).path("count").asInt()).isEqualTo(2);
    assertThat(asKofi.get(0).path("mine").asBoolean()).isTrue();

    assertThat(kofi.delete(base, Map.of("emoji", "👍")).status()).isEqualTo(204);
    var after = ws.owner().get(base).body();
    assertThat(after.get(0).path("count").asInt()).isEqualTo(1);
    assertThat(after.get(0).path("mine").asBoolean()).isTrue();
  }

  @Test
  void onlyOfferedEmojiAreAcceptedAndViewersCannotReact() {
    var ws = signUp("react-rules");
    String id = page(ws.owner(), "Policy");
    shareWithMembersAs(ws, id, "viewer");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + id + "/reactions";

    assertThat(ws.owner().put(base, Map.of("emoji", "💩")).status()).isEqualTo(400);
    assertThat(kofi.put(base, Map.of("emoji", "👍")).status()).isEqualTo(403);
    assertThat(kofi.get(base).status()).isEqualTo(200); // viewers still see counts
  }

  @Test
  void reactionsCanSitOnACommentButOnlyOnThisPage() {
    var ws = signUp("react-comment");
    String id = page(ws.owner(), "A");
    String other = page(ws.owner(), "B");
    String comment = ws.owner().post("/api/v1/wiki/pages/" + id + "/comments", Map.of("body", "Nice")).text("id");

    assertThat(ws.owner().put("/api/v1/wiki/pages/" + id + "/reactions", Map.of("emoji", "🎉", "commentId", comment)).status()).isEqualTo(204);
    assertThat(ws.owner().put("/api/v1/wiki/pages/" + other + "/reactions", Map.of("emoji", "🎉", "commentId", comment)).status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/wiki/pages/" + id + "/reactions").body().get(0).path("commentId").asString()).isEqualTo(comment);
  }

  @Test
  void aCommenterSuggestsAndAnEditorDecides() {
    var ws = signUp("suggest-flow");
    String id = page(ws.owner(), "Handbook");
    shareWithMembersAs(ws, id, "commenter");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + id + "/suggestions";

    var made = kofi.post(base, Map.of("original", "recieve", "proposed", "receive", "note", "typo"));
    assertThat(made.status()).isEqualTo(201);
    String sid = made.text("id");
    assertThat(made.body().path("status").asString()).isEqualTo("open");

    assertThat(kofi.post("/api/v1/wiki/suggestions/" + sid + "/decide", Map.of("accept", true)).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/wiki/suggestions/" + sid + "/decide", Map.of("accept", true)).status()).isEqualTo(204);
    assertThat(ws.owner().get(base).body().get(0).path("status").asString()).isEqualTo("accepted");
    assertThat(ws.owner().post("/api/v1/wiki/suggestions/" + sid + "/decide", Map.of("accept", false)).status()).isEqualTo(409);
  }

  @Test
  void viewersCannotSuggestAndBadSuggestionsAreRefused() {
    var ws = signUp("suggest-rules");
    String id = page(ws.owner(), "Handbook");
    shareWithMembersAs(ws, id, "viewer");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + id + "/suggestions";

    assertThat(kofi.post(base, Map.of("original", "a", "proposed", "b")).status()).isEqualTo(403);
    assertThat(ws.owner().post(base, Map.of("original", "same", "proposed", "same")).status()).isEqualTo(400);
    assertThat(ws.owner().post(base, Map.of("original", "x".repeat(2001), "proposed", "y")).status()).isEqualTo(400);
  }

  @Test
  void aLockedPageStillTakesSuggestionsButRefusesToAcceptThem() {
    var ws = signUp("suggest-locked");
    String id = page(ws.owner(), "Frozen");
    var made = ws.owner().post("/api/v1/wiki/pages/" + id + "/suggestions", Map.of("original", "old", "proposed", "new"));
    String sid = made.text("id");
    assertThat(ws.owner().put("/api/v1/wiki/pages/" + id + "/lock", Map.of()).status()).isEqualTo(204);

    assertThat(ws.owner().post("/api/v1/wiki/pages/" + id + "/suggestions", Map.of("original", "a", "proposed", "b")).status()).isEqualTo(201);
    var accept = ws.owner().post("/api/v1/wiki/suggestions/" + sid + "/decide", Map.of("accept", true));
    assertThat(accept.status()).isEqualTo(409);
    assertThat(accept.body().path("code").asString()).isEqualTo("page_locked");
    assertThat(ws.owner().post("/api/v1/wiki/suggestions/" + sid + "/decide", Map.of("accept", false)).status()).isEqualTo(204);
  }

  @Test
  void anAuthorCanWithdrawTheirOwnOpenSuggestionOnly() {
    var ws = signUp("suggest-withdraw");
    String id = page(ws.owner(), "Handbook");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String sid = kofi.post("/api/v1/wiki/pages/" + id + "/suggestions", Map.of("original", "a", "proposed", "b")).text("id");

    assertThat(ws.owner().delete("/api/v1/wiki/suggestions/" + sid).status()).isEqualTo(404);
    assertThat(kofi.delete("/api/v1/wiki/suggestions/" + sid).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/wiki/pages/" + id + "/suggestions").body()).isEmpty();
  }
}
