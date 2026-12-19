package com.companybrain.wiki;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** A wiki page can be a draft that only its creator sees until it is published (ADR 0038). */
class WikiDraftIT extends IntegrationTest {
  private static String find(Browser who, String q) {
    return who.get("/api/v1/search?q=" + java.net.URLEncoder.encode(q, StandardCharsets.UTF_8)).body().toString();
  }

  @Test
  void aDraftIsTheCreatorsAloneUntilPublished() {
    var ws = signUp("wdraft");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "gus@" + ws.slug() + ".example.com", "guest", null);
    var made = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Zebrafish plan", "draft", true));
    assertThat(made.status()).isEqualTo(201);
    assertThat(made.body().path("draft").asBoolean()).isTrue();
    String id = made.text("id");
    String sub = ws.owner().post("/api/v1/wiki/pages", Map.of("parentId", id, "title", "Zebrafish detail")).text("id");

    // the creator sees it everywhere; nobody else does, by any route
    assertThat(ws.owner().get("/api/v1/wiki/pages/" + id).status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/wiki/pages/" + sub).body().path("draft").asBoolean()).isTrue(); // a subpage of a draft is a draft
    assertThat(ws.owner().get("/api/v1/wiki/pages").body().toString()).contains(id);
    for (Browser other : new Browser[] {kofi, guest}) {
      assertThat(other.get("/api/v1/wiki/pages/" + id).status()).isEqualTo(404);
      assertThat(other.get("/api/v1/wiki/pages/" + sub).status()).isEqualTo(404);
      assertThat(other.get("/api/v1/wiki/pages").body().toString()).doesNotContain(id).doesNotContain(sub);
      assertThat(find(other, "Zebrafish")).doesNotContain(id);
      assertThat(other.post("/api/v1/wiki/pages/" + id + "/publish", Map.of()).status()).isEqualTo(404);
    }
    assertThat(find(ws.owner(), "Zebrafish")).doesNotContain(id); // drafts are not searchable until published
    assertThat(new String(ws.owner().getForBytes("/api/v1/governance/export/workspace").bytes(), StandardCharsets.ISO_8859_1)).doesNotContain("Zebrafish");
    var drafts = ws.owner().get("/api/v1/inbox?view=drafts").body().path("items").toString();
    assertThat(drafts).contains("wiki_draft").contains("/knowledge/wiki/" + id);
    assertThat(kofi.get("/api/v1/inbox?view=drafts").body().path("items")).isEmpty();

    // publishing opens it to the workspace, with its subpage
    assertThat(ws.owner().post("/api/v1/wiki/pages/" + id + "/publish", Map.of()).status()).isEqualTo(204);
    assertThat(kofi.get("/api/v1/wiki/pages/" + id).status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/wiki/pages/" + sub).status()).isEqualTo(200);
    assertThat(find(kofi, "Zebrafish")).contains(id);
    assertThat(ws.owner().get("/api/v1/inbox?view=drafts").body().path("items")).isEmpty();
    assertThat(guest.get("/api/v1/wiki/pages/" + id).status()).isEqualTo(404); // guests still need a share

    // only the creator can move it back, and then it disappears again
    assertThat(kofi.post("/api/v1/wiki/pages/" + id + "/unpublish", Map.of()).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/wiki/pages/" + id + "/unpublish", Map.of()).status()).isEqualTo(204);
    assertThat(kofi.get("/api/v1/wiki/pages/" + id).status()).isEqualTo(404);
    assertThat(find(kofi, "Zebrafish")).doesNotContain(id);
  }

  @Test
  void aDraftStaysHiddenFromAnotherWorkspace() {
    var ws = signUp("wdraft-a");
    var other = signUp("wdraft-b");
    String id = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Secret", "draft", true)).text("id");
    assertThat(other.owner().get("/api/v1/wiki/pages/" + id).status()).isEqualTo(404);
    assertThat(other.owner().get("/api/v1/inbox?view=drafts").body().path("items")).isEmpty();
  }
}
