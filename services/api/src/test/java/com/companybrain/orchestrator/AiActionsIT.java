package com.companybrain.orchestrator;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.ai.AiProvider;
import com.companybrain.ai.AiRequest;
import com.companybrain.ai.AiResponse;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.UUID;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * AI actions with approval cards (AA-2, ADR 0054), with a scripted stand-in model: nothing is made
 * until people approve, an edited card runs as edited, two clicks make one change, the record's
 * owner approves second, and nobody without access can see or decide a card.
 */
@Import(AiActionsIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.chat=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a"})
class AiActionsIT extends IntegrationTest {
  static class Script implements AiProvider {
    final Queue<AiMessage> replies = new ArrayDeque<>();
    /** What the model was sent, newest last, so a test can check what reached it. */
    final List<AiRequest> seen = new java.util.concurrent.CopyOnWriteArrayList<>();

    @Override
    public String id() {
      return "stand-in";
    }

    @Override
    public synchronized AiResponse complete(String model, AiRequest request) {
      seen.add(request);
      var reply = replies.isEmpty() ? AiMessage.assistant("I proposed it. It waits for your approval.") : replies.poll();
      boolean tool = reply.content().stream().anyMatch(b -> b instanceof AiMessage.ToolCall);
      return new AiResponse("stand-in", model, reply, tool ? "tool_use" : "end_turn", new AiResponse.Usage(30, 6));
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
    @Bean
    Script script() {
      return new Script();
    }
  }

  @Autowired Script model;

  @BeforeEach
  void reset() {
    model.replies.clear();
  }

  private static AiMessage call(String name, Map<String, Object> input) {
    return new AiMessage(AiMessage.Role.ASSISTANT, List.of(new AiMessage.ToolCall("c-" + UUID.randomUUID(), name, input)));
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static String project(Browser owner, String key, Map<String, String> people) {
    String p = owner.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
    var grants = new ArrayList<Map<String, Object>>();
    grants.add(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"));
    people.forEach((id, relation) -> grants.add(Map.of("subjectType", "membership", "subjectId", id, "relation", relation)));
    assertThat(owner.put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "none", "grants", grants)).status()).isEqualTo(200);
    return p;
  }

  private static List<String> titles(Browser who, String projectId) {
    var out = new ArrayList<String>();
    for (var t : who.get("/api/v1/work/projects/" + projectId + "/tasks").body()) out.add(t.path("title").asString());
    return out;
  }

  /** Asks the assistant, with the model scripted to propose one task, and returns the card. */
  private JsonNode askForTask(Browser who, String projectId, String title) {
    model.replies.add(call("create_task", Map.of("projectId", projectId, "title", title)));
    var res = who.post("/api/v1/assistant/act", Map.of("request", "Add a task: " + title));
    assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
    return res.body().path("proposal");
  }

  private static Browser.Response decide(Browser who, JsonNode card, boolean approve) {
    return who.post("/api/v1/ai/proposals/" + card.path("id").asString() + "/decision",
        Map.of("approve", approve, "version", card.path("version").asInt()));
  }

  @Test
  void askingForATaskShowsACardAndTwoClicksMakeOneTask() {
    var ws = signUp("act-one");
    var owner = ws.owner();
    String p = project(owner, "ACT", Map.of());
    var card = askForTask(owner, p, "Book the venue");

    assertThat(card.path("status").asString()).isEqualTo("waiting");
    assertThat(card.path("steps").get(0).path("title").asString()).isEqualTo("Create a task");
    assertThat(card.path("steps").get(0).path("fields").toString()).contains("Book the venue", "Project ACT (ACT)");
    // One approval is enough: the person asking owns the project.
    assertThat(card.path("approvals")).hasSize(1);
    assertThat(titles(owner, p)).doesNotContain("Book the venue");

    // The card survives a refresh: the conversation keeps it.
    String conversation = owner.post("/api/v1/assistant/act", Map.of("request", "hello")).text("conversationId");
    assertThat(conversation).isNotBlank();

    var done = decide(owner, card, true);
    assertThat(done.status()).isEqualTo(200);
    assertThat(done.body().path("status").asString()).isEqualTo("done");
    assertThat(done.body().path("steps").get(0).path("link").asString()).startsWith("/work/tasks/ACT-");
    assertThat(done.body().path("steps").get(0).path("canUndo").asBoolean()).isTrue();
    assertThat(decide(owner, card, true).status()).isEqualTo(409);
    assertThat(titles(owner, p).stream().filter("Book the venue"::equals).count()).isEqualTo(1);
  }

  @Test
  void anEditedCardRunsAsEditedAndAnOldVersionIsRefused() {
    var ws = signUp("act-edit");
    var owner = ws.owner();
    String p = project(owner, "ACE", Map.of());
    var card = askForTask(owner, p, "Draft agenda");
    String id = card.path("id").asString();

    var edited = owner.put("/api/v1/ai/proposals/" + id, Map.of("version", 1,
        "steps", List.of(Map.of("position", 1, "included", true, "input", Map.of("title", "Draft the board agenda", "projectId", UUID.randomUUID().toString())))));
    assertThat(edited.status()).isEqualTo(200);
    assertThat(edited.body().path("version").asInt()).isEqualTo(2);
    // The record can't be swapped by an edit.
    assertThat(edited.body().path("steps").get(0).path("fields").toString()).contains(p);

    assertThat(decide(owner, card, true).status()).isEqualTo(409);
    assertThat(decide(owner, edited.body(), true).body().path("status").asString()).isEqualTo("done");
    assertThat(titles(owner, p)).contains("Draft the board agenda").doesNotContain("Draft agenda");
  }

  @Test
  void theProjectsOwnerApprovesSecondAndAnOwnersEditGoesBackToTheAsker() {
    var ws = signUp("act-two");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(owner, "ACT2", Map.of(membershipOf(kofi), "editor"));
    var card = askForTask(kofi, p, "Order chairs");
    assertThat(card.path("approvals")).hasSize(2);
    assertThat(card.path("approvals").get(1).path("reason").asString()).contains("An owner of project");

    // The owner can't go first; the person who asked can.
    assertThat(decide(owner, card, true).status()).isEqualTo(403);
    var first = decide(kofi, card, true).body();
    assertThat(first.path("status").asString()).isEqualTo("waiting");
    assertThat(titles(owner, p)).doesNotContain("Order chairs");

    // It waits in the owner's Reviews.
    var reviews = owner.get("/api/v1/ai/proposals?list=reviews").body();
    assertThat(reviews.toString()).contains(card.path("id").asString());

    // The owner edits it: it goes back to the person who asked.
    var edited = owner.put("/api/v1/ai/proposals/" + card.path("id").asString(), Map.of("version", first.path("version").asInt(),
        "steps", List.of(Map.of("position", 1, "included", true, "input", Map.of("title", "Order 20 chairs"))))).body();
    assertThat(edited.path("approvals").get(0).path("decision").isNull()).isTrue();
    assertThat(decide(owner, edited, true).status()).isEqualTo(403);
    var again = decide(kofi, edited, true).body();
    var done = decide(owner, again, true).body();
    assertThat(done.path("status").asString()).isEqualTo("done");
    assertThat(titles(owner, p)).contains("Order 20 chairs");
  }

  @Test
  void nobodyWithoutAccessSeesOrDecidesACard() {
    var ws = signUp("act-who");
    var owner = ws.owner();
    Browser outsider = invite(ws, "outsider@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    String p = project(owner, "ACW", Map.of());
    var card = askForTask(owner, p, "Secret plan");
    String id = card.path("id").asString();

    for (var who : List.of(outsider, guest, signUp("act-other").owner())) {
      assertThat(who.get("/api/v1/ai/proposals/" + id).status()).isEqualTo(404);
      assertThat(decide(who, card, true).status()).isEqualTo(404);
      assertThat(who.put("/api/v1/ai/proposals/" + id, Map.of("version", 1, "steps", List.of())).status()).isEqualTo(404);
      assertThat(who.get("/api/v1/ai/proposals?list=open").body().toString()).doesNotContain(id);
    }
    assertThat(titles(owner, p)).doesNotContain("Secret plan");
  }

  @Test
  void theAiCantProposeWhatThePersonCouldntDoAndLostAccessStopsTheRun() {
    var ws = signUp("act-limits");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String kofiId = membershipOf(kofi);
    String viewOnly = project(owner, "ACV", Map.of(kofiId, "viewer"));
    var refused = askForTask(kofi, viewOnly, "Not mine to add");
    assertThat(refused.isNull() || refused.isMissingNode()).isTrue();

    String p = project(owner, "ACL", Map.of(kofiId, "editor"));
    var card = askForTask(kofi, p, "Plan the offsite");
    decide(kofi, card, true);
    // Kofi loses access before the owner approves: nothing is made.
    project(owner, "ACX", Map.of());
    var grants = List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"));
    assertThat(owner.put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "none", "grants", grants)).status()).isEqualTo(200);
    var after = owner.get("/api/v1/ai/proposals/" + card.path("id").asString()).body();
    var result = decide(owner, after, true).body();
    assertThat(result.path("status").asString()).isEqualTo("failed");
    assertThat(titles(owner, p)).doesNotContain("Plan the offsite");
  }

  @Test
  void anExpiredCardCantBeApproved() throws Exception {
    var ws = signUp("act-old");
    String p = project(ws.owner(), "ACO", Map.of());
    var card = askForTask(ws.owner(), p, "Too late");
    try (var c = ownerConnection(); var st = c.prepareStatement("update ai_proposals set expires_at = now() - interval '1 hour' where id = ?")) {
      st.setObject(1, UUID.fromString(card.path("id").asString()));
      st.executeUpdate();
    }
    assertThat(ws.owner().get("/api/v1/ai/proposals/" + card.path("id").asString()).body().path("status").asString()).isEqualTo("expired");
    assertThat(decide(ws.owner(), card, true).status()).isEqualTo(409);
    assertThat(titles(ws.owner(), p)).doesNotContain("Too late");
  }
}
