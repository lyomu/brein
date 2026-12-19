package com.companybrain.studio;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.ai.AiProvider;
import com.companybrain.ai.AiRequest;
import com.companybrain.ai.AiResponse;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import java.util.function.Function;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** The writing and creation studio with a scripted model (ADR 0031). */
@Import(StudioIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.write=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a"})
class StudioIT extends IntegrationTest {
  static class Model implements AiProvider {
    final List<AiRequest> seen = new CopyOnWriteArrayList<>();
    volatile Function<AiRequest, String> reply = r -> "Draft text";

    @Override public String id() { return "stand-in"; }

    @Override
    public AiResponse complete(String model, AiRequest request) {
      seen.add(request);
      return new AiResponse("stand-in", model, AiMessage.assistant(reply.apply(request)), "end_turn", new AiResponse.Usage(30, 6));
    }

    @Override
    public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
      var r = complete(model, request);
      onText.accept(r.text());
      return r;
    }
  }

  @TestConfiguration
  static class StandInModel {
    @Bean Model studioModel() { return new Model(); }
  }

  @Autowired Model model;

  @BeforeEach
  void reset() {
    model.seen.clear();
    model.reply = r -> "Draft text";
  }

  private static String userText(AiRequest r) {
    return r.messages().stream().flatMap(m -> m.content().stream()).filter(b -> b instanceof AiMessage.Text).map(b -> ((AiMessage.Text) b).text()).reduce("", (a, b) -> a + "\n" + b);
  }

  private static String page(Browser who, String title, String text, boolean open) {
    String id = who.post("/api/v1/wiki/pages", Map.of("title", title)).text("id");
    String base = "/api/v1/wiki/pages/" + id;
    who.post(base + "/updates", Map.of("update", "AQID"));
    who.post(base + "/snapshot", Map.of("state", "AQID", "upToSeq", 1, "content", "{\"type\":\"doc\",\"content\":[]}", "text", text));
    if (!open) {
      String me = who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
      assertThat(who.put(base + "/sharing", Map.of("workspaceAccess", "none", "includeSubpages", true, "grants", List.of(Map.of("subjectType", "membership", "subjectId", me, "relation", "owner")))).status()).isEqualTo(200);
    }
    return id;
  }

  @Test
  void aDraftIsWrittenFromTheRequestAndRevisionsAreVersions() {
    var ws = signUp("st-text");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    model.reply = r -> "Expense Claims Procedure\n\nPurpose: how to claim expenses.";
    var first = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "sop", "prompt", "How we claim expenses", "tone", "friendly", "audience", "new starters"));
    var v1 = first.body();
    assertThat(first.status()).as(v1.toString()).isEqualTo(200);
    assertThat(v1.path("version").asInt()).isEqualTo(1);
    assertThat(v1.path("title").asString()).isEqualTo("Expense Claims Procedure");
    assertThat(model.seen.getFirst().system()).contains("standard operating procedure").contains("Tone: friendly").contains("Audience: new starters").contains("[to be confirmed]");
    assertThat(model.seen.getFirst().capability()).isEqualTo("write");

    model.reply = r -> "Expense Claims Procedure\n\nPurpose: shorter.";
    var v2 = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "sop", "prompt", "Make it shorter", "reviseDraftId", v1.path("id").asString())).body();
    assertThat(v2.path("version").asInt()).isEqualTo(2);
    assertThat(v2.path("rootId").asString()).isEqualTo(v1.path("rootId").asString());
    assertThat(userText(model.seen.getLast())).contains("<previous_draft>").contains("how to claim expenses");
    assertThat(ws.owner().get("/api/v1/studio/drafts/" + v1.path("rootId").asString() + "/versions").body()).hasSize(2);
    assertThat(ws.owner().get("/api/v1/studio/drafts").body()).hasSize(1);

    // private to the person who made it
    assertThat(kofi.get("/api/v1/studio/drafts/" + v1.path("id").asString()).status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/studio/drafts").body()).isEmpty();
    assertThat(kofi.post("/api/v1/studio/generate", Map.of("kind", "sop", "prompt", "x", "reviseDraftId", v1.path("id").asString())).status()).isEqualTo(404);
    assertThat(ws.owner().delete("/api/v1/studio/drafts/" + v1.path("rootId").asString()).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/studio/drafts").body()).isEmpty();
  }

  @Test
  void companyKnowledgeIsUsedOnlyWhenAskedAndOnlyWhatThePersonMayRead() {
    var ws = signUp("st-know");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    page(ws.owner(), "Refund policy", "Refunds above five hundred dollars need approval from a finance manager before the money is returned.", true);
    page(ws.owner(), "Refund secrets", "Refunds for the secret platinum customers are approved by the chief executive alone.", false);

    var withKnowledge = kofi.post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "Explain how refunds above five hundred dollars are approved", "useCompanyKnowledge", true)).body();
    String sent = userText(model.seen.getLast());
    assertThat(sent).contains("finance manager").doesNotContain("platinum");
    assertThat(withKnowledge.path("sources").toString()).contains("Refund policy").doesNotContain("secrets");

    model.seen.clear();
    kofi.post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "Explain how refunds above five hundred dollars are approved"));
    assertThat(userText(model.seen.getLast())).doesNotContain("finance manager").doesNotContain("<sources>");
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "Refunds above five hundred dollars", "useCompanyKnowledge", true)).status()).isEqualTo(200);
    assertThat(userText(model.seen.getLast())).contains("platinum");
  }

  @Test
  void structuredArtifactsAreCheckedWithOneRepairAndThenRefused() {
    var ws = signUp("st-deck");
    var replies = new java.util.concurrent.ConcurrentLinkedQueue<>(List.of("not json at all",
        "```json\n{\"title\":\"Launch\",\"slides\":[{\"title\":\"Why\",\"bullets\":[\"Customers asked\"],\"notes\":\"\"}]}\n```"));
    model.reply = r -> replies.poll();
    var deck = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "deck", "prompt", "A launch deck")).body();
    assertThat(deck.path("title").asString()).isEqualTo("Launch");
    assertThat(deck.path("content").asString()).startsWith("{");
    assertThat(model.seen).hasSize(2);
    assertThat(userText(model.seen.getLast())).contains("not valid JSON");

    model.reply = r -> "{\"slides\": []}";
    var bad = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "deck", "prompt", "A deck"));
    assertThat(bad.status()).isEqualTo(400);
    assertThat(bad.body().path("code").asString()).isEqualTo("draft_invalid");
  }

  @Test
  void aTrackerBecomesTasksOnlyThroughTheNormalTaskChecks() {
    var ws = signUp("st-tracker");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String mine = ws.owner().post("/api/v1/work/projects", Map.of("key", "STT", "name", "Plan")).text("id");
    String closed = ws.owner().post("/api/v1/work/projects", Map.of("key", "STC", "name", "Closed")).text("id");
    String amara = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    assertThat(ws.owner().put("/api/v1/work/projects/" + closed + "/sharing", Map.of("workspaceAccess", "none", "grants", List.of(Map.of("subjectType", "membership", "subjectId", amara, "relation", "owner")))).status()).isEqualTo(200);
    model.reply = r -> "{\"name\":\"Launch tracker\",\"tasks\":[{\"title\":\"Book venue\",\"description\":\"Find a hall\",\"dueInDays\":7},{\"title\":\"Send invites\",\"dueInDays\":null}]}";
    String id = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "tracker", "prompt", "Launch event")).text("id");
    assertThat(ws.owner().post("/api/v1/studio/drafts/" + id + "/tasks", Map.of("projectId", mine)).body().path("created").asInt()).isEqualTo(2);
    var tasks = ws.owner().get("/api/v1/work/projects/" + mine + "/tasks").body();
    assertThat(tasks.toString()).contains("Book venue").contains("Send invites");

    String kofiDraft = kofi.post("/api/v1/studio/generate", Map.of("kind", "tracker", "prompt", "Launch event")).text("id");
    int status = kofi.post("/api/v1/studio/drafts/" + kofiDraft + "/tasks", Map.of("projectId", closed)).status();
    assertThat(status).isIn(403, 404);
    assertThat(ws.owner().get("/api/v1/work/projects/" + closed + "/tasks").body()).isEmpty();
    var text = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "Hello")).text("id");
    assertThat(ws.owner().post("/api/v1/studio/drafts/" + text + "/tasks", Map.of("projectId", mine)).status()).isEqualTo(400);
  }

  @Test
  void requestsAreValidatedAndGuestsAreRefused() {
    var ws = signUp("st-valid");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "nope", "prompt", "x")).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", " ")).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "rewrite", "prompt", "Shorter")).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "translate", "prompt", "Translate", "sourceText", "Hello")).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/studio/generate", Map.of("kind", "translate", "prompt", "Translate", "sourceText", "Hello", "language", "Swahili")).status()).isEqualTo(200);
    assertThat(model.seen.getLast().system()).contains("Translate into Swahili");
    assertThat(guest.post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "x")).status()).isEqualTo(403);
    assertThat(guest.get("/api/v1/studio/drafts").status()).isEqualTo(403);
  }
}
