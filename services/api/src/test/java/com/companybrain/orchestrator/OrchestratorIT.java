package com.companybrain.orchestrator;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.ai.AiProvider;
import com.companybrain.ai.AiRequest;
import com.companybrain.ai.AiResponse;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** The orchestrator with a scripted stand-in model: tool use as the signed-in person, step limit, repair, and refusals. */
@Import(OrchestratorIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.chat=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a"})
class OrchestratorIT extends IntegrationTest {
  static class Script implements AiProvider {
    final List<AiRequest> seen = new CopyOnWriteArrayList<>();
    final Queue<AiMessage> replies = new ArrayDeque<>();

    @Override
    public String id() {
      return "stand-in";
    }

    @Override
    public synchronized AiResponse complete(String model, AiRequest request) {
      seen.add(request);
      var reply = replies.isEmpty() ? AiMessage.assistant("done") : replies.poll();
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
    model.seen.clear();
    model.replies.clear();
  }

  private static AiMessage call(String name, Map<String, Object> input) {
    return new AiMessage(AiMessage.Role.ASSISTANT, List.of(new AiMessage.ToolCall("c-" + name, name, input)));
  }

  private static String results(AiRequest request) {
    return request.messages().stream().flatMap(m -> m.content().stream())
        .map(b -> b instanceof AiMessage.ToolResult r ? r.content() : "").reduce("", (a, b) -> a + "\n" + b);
  }

  private static String run(Browser who, String skill, String input) {
    return who.post("/api/v1/ai/skills/" + skill + "/run", Map.of("input", input)).body().toString();
  }

  @Test
  void aToolRunsAsTheSignedInPersonAndTheAnswerIsReturnedWithItsSteps() {
    var ws = signUp("orch-tools");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "ORC", "name", "Orchestra")).text("id");
    String me = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Tune the oboe", "assigneeType", "membership", "assigneeId", me));

    model.replies.add(call("my_tasks", Map.of()));
    model.replies.add(AiMessage.assistant("{\"summary\":\"One thing to do.\",\"focus\":[\"ORC-1\"]}"));
    var res = ws.owner().post("/api/v1/ai/skills/my-week/run", Map.of("input", "Plan my week"));
    assertThat(res.status()).isEqualTo(200);
    assertThat(res.body().path("valid").asBoolean()).isTrue();
    assertThat(res.body().path("modelCalls").asInt()).isEqualTo(2);
    assertThat(res.body().path("steps").get(0).path("name").asString()).isEqualTo("my_tasks");
    assertThat(results(model.seen.get(1))).contains("Tune the oboe");
    assertThat(model.seen.getFirst().tools()).extracting(AiRequest.Tool::name).containsExactly("my_tasks");

    // the same skill for Kofi runs the same tool as Kofi, so it sees none of Amara's tasks
    model.seen.clear();
    model.replies.add(call("my_tasks", Map.of()));
    model.replies.add(AiMessage.assistant("{\"summary\":\"Nothing.\",\"focus\":[]}"));
    kofi.post("/api/v1/ai/skills/my-week/run", Map.of("input", "Plan my week"));
    assertThat(results(model.seen.get(1))).contains("No open tasks").doesNotContain("Tune the oboe");
  }

  @Test
  void aToolOutsideTheSkillOrWithMissingArgumentsIsRefusedAndNotRun() {
    var ws = signUp("orch-refuse");
    model.replies.add(call("recall_memory", Map.of("question", "x"))); // not one of my-week's tools
    model.replies.add(call("my_tasks", Map.of()));
    model.replies.add(AiMessage.assistant("{\"summary\":\"ok\",\"focus\":[]}"));
    var body = ws.owner().post("/api/v1/ai/skills/my-week/run", Map.of("input", "Plan")).body();
    assertThat(body.path("steps").get(0).path("ok").asBoolean()).isFalse();
    assertThat(body.path("steps").get(0).path("note").asString()).contains("not available");
    assertThat(results(model.seen.get(1))).contains("That tool is not available");

    model.seen.clear();
    model.replies.add(call("search_company", Map.of())); // question missing
    model.replies.add(AiMessage.assistant("I could not find it."));
    var research = ws.owner().post("/api/v1/ai/skills/research/run", Map.of("input", "Find things")).body();
    assertThat(research.path("steps").get(0).path("note").asString()).contains("missing question");
    assertThat(research.path("valid").asBoolean()).isTrue();
  }

  @Test
  void anInvalidAnswerGetsOneRepairAttemptThenIsReportedInvalid() {
    var ws = signUp("orch-repair");
    model.replies.add(AiMessage.assistant("Here you go, no JSON."));
    model.replies.add(AiMessage.assistant("{\"summary\":\"fixed\",\"focus\":[]}"));
    var fixed = ws.owner().post("/api/v1/ai/skills/my-week/run", Map.of("input", "Plan")).body();
    assertThat(fixed.path("valid").asBoolean()).isTrue();
    assertThat(fixed.path("modelCalls").asInt()).isEqualTo(2);
    assertThat(model.seen.get(1).messages().getLast().content().toString()).contains("not valid JSON");

    model.replies.add(AiMessage.assistant("still prose"));
    model.replies.add(AiMessage.assistant("more prose"));
    var bad = ws.owner().post("/api/v1/ai/skills/my-week/run", Map.of("input", "Plan")).body();
    assertThat(bad.path("valid").asBoolean()).isFalse();
    assertThat(bad.path("problem").asString()).contains("JSON");
  }

  @Test
  void aModelThatKeepsCallingToolsIsStopped() {
    var ws = signUp("orch-limit");
    for (int i = 0; i < 6; i++) model.replies.add(call("my_tasks", Map.of()));
    var body = ws.owner().post("/api/v1/ai/skills/my-week/run", Map.of("input", "Plan")).body();
    assertThat(body.path("valid").asBoolean()).isFalse();
    assertThat(body.path("modelCalls").asInt()).isEqualTo(3); // my-week allows three steps
    assertThat(body.path("problem").asString()).contains("Stopped after 3");
  }

  @Test
  void theCatalogueAndAccessRules() {
    var ws = signUp("orch-access");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    var cat = ws.owner().get("/api/v1/ai/skills").body();
    assertThat(cat.path("skills").toString()).contains("research", "my-week");
    assertThat(cat.path("tools").toString()).contains("search_company", "READ");
    assertThat(ws.owner().post("/api/v1/ai/skills/nope/run", Map.of("input", "x")).status()).isEqualTo(404);
    assertThat(ws.owner().post("/api/v1/ai/skills/research/run", Map.of("input", " ")).status()).isEqualTo(400);
    assertThat(guest.get("/api/v1/ai/skills").status()).isEqualTo(403);
    assertThat(guest.post("/api/v1/ai/skills/research/run", Map.of("input", "x")).status()).isEqualTo(403);
    assertThat(run(ws.owner(), "research", "hello")).contains("steps");
  }
}
