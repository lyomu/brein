package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Wiki pages attached to projects: both sides only show what the asker may open. */
class ProjectDocumentsIT extends IntegrationTest {
  private static String project(Browser who, String key) {
    return who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
  }

  private static String page(Browser who, String title) {
    return who.post("/api/v1/wiki/pages", Map.of("title", title)).text("id");
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static String docs(String projectId) {
    return "/api/v1/work/projects/" + projectId + "/documents";
  }

  @Test
  void aPageCanBeAttachedListedAndDetached() {
    var ws = signUp("docs-basic");
    String p = project(ws.owner(), "ENG");
    String pg = page(ws.owner(), "Launch brief");
    assertThat(ws.owner().post(docs(p), Map.of("pageId", pg)).status()).isEqualTo(201);
    assertThat(ws.owner().post(docs(p), Map.of("pageId", pg)).status()).isEqualTo(201); // again: no change

    var list = ws.owner().get(docs(p)).body();
    assertThat(list).hasSize(1);
    assertThat(list.get(0).path("title").asString()).isEqualTo("Launch brief");
    var back = ws.owner().get("/api/v1/work/pages/" + pg + "/projects").body();
    assertThat(back).hasSize(1);
    assertThat(back.get(0).path("key").asString()).isEqualTo("ENG");

    assertThat(ws.owner().delete(docs(p) + "/" + pg).status()).isEqualTo(204);
    assertThat(ws.owner().get(docs(p)).body()).isEmpty();
  }

  @Test
  void aPrivatePageIsLeftOutForPeopleWhoCannotOpenIt() {
    var ws = signUp("docs-private");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "PRV");
    String pg = page(ws.owner(), "Pay ranges");
    ws.owner().post(docs(p), Map.of("pageId", pg));
    ws.owner().put("/api/v1/wiki/pages/" + pg + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner")),
        "includeSubpages", false));

    assertThat(ws.owner().get(docs(p)).body()).hasSize(1);
    assertThat(kofi.get(docs(p)).body()).isEmpty(); // Kofi can open the project but not the page
    assertThat(kofi.get("/api/v1/work/pages/" + pg + "/projects").status()).isEqualTo(404);
  }

  @Test
  void aPageYouCannotOpenCannotBeAttachedAndViewersCannotAttach() {
    var ws = signUp("docs-rules");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "RUL");
    String secret = page(ws.owner(), "Secret");
    ws.owner().put("/api/v1/wiki/pages/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner")),
        "includeSubpages", false));
    assertThat(kofi.post(docs(p), Map.of("pageId", secret)).status()).isEqualTo(404);

    String open = page(ws.owner(), "Open page");
    ws.owner().put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "viewer",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    assertThat(kofi.post(docs(p), Map.of("pageId", open)).status()).isEqualTo(403);
  }
}
