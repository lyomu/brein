package com.companybrain.context;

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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** The context engine: memory, projects, tasks and transcripts reach the assistant only when the asker may read them (ADR 0027). */
@Import(ContextEngineIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.chat=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a", "cb.ai.routes.summarise=stand-in:model-a"})
class ContextEngineIT extends IntegrationTest {
  static class Recorder implements AiProvider {
    final List<AiRequest> seen = new CopyOnWriteArrayList<>();

    @Override
    public String id() {
      return "stand-in";
    }

    @Override
    public AiResponse complete(String model, AiRequest request) {
      seen.add(request);
      return new AiResponse("stand-in", model, AiMessage.assistant("Answer [1]"), "end_turn", new AiResponse.Usage(50, 10));
    }

    @Override
    public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
      var response = complete(model, request);
      onText.accept(response.text());
      return response;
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

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  /** Asks and returns what the model was shown, or "" when nothing readable bore on the question. */
  private String shown(Browser who, String question) {
    model.seen.clear();
    var res = who.postForText("/api/v1/assistant/ask", Map.of("question", question));
    assertThat(res.status()).as(res.text()).isEqualTo(200);
    if (model.seen.isEmpty()) return "";
    return model.seen.getFirst().messages().stream().flatMap(m -> m.content().stream())
        .map(b -> b instanceof AiMessage.Text t ? t.text() : "").reduce("", (a, b) -> a + "\n" + b);
  }

  @Test
  void memoryReachesTheModelOnlyForPeopleWhoMayReadIt() {
    var ws = signUp("ctx-memory");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    ws.owner().post("/api/v1/memory", Map.of("kind", "operational", "title", "Quokka refund rule", "body", "Quokka refunds are approved by finance up to five hundred.", "scope", "workspace"));
    ws.owner().post("/api/v1/memory", Map.of("kind", "explicit", "title", "Narwhal private note", "body", "Narwhal plans are only for Amara.", "scope", "private"));

    String forKofi = shown(kofi, "How do quokka refunds work?");
    assertThat(forKofi).contains("Quokka refunds are approved by finance").contains("type=\"memory\"");
    assertThat(shown(kofi, "What are the narwhal plans?")).as("a private memory is never shown to someone else").isEmpty();
    assertThat(shown(ws.owner(), "What are the narwhal plans?")).contains("Narwhal plans are only for Amara");
  }

  @Test
  void tasksAndProjectsFollowProjectAccessAndCarryTheirRelations() {
    var ws = signUp("ctx-work");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String open = ws.owner().post("/api/v1/work/projects", Map.of("key", "OPN", "name", "Open project")).text("id");
    String secret = ws.owner().post("/api/v1/work/projects", Map.of("key", "SEC", "name", "Hidden project")).text("id");
    assertThat(ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none", "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner")))).status()).isEqualTo(200);
    ws.owner().post("/api/v1/work/projects/" + open + "/tasks", Map.of("title", "Paint the platypus enclosure", "description", "Needs two coats."));
    ws.owner().post("/api/v1/work/projects/" + secret + "/tasks", Map.of("title", "Hide the wombat budget", "description", "Confidential wombat figures."));

    String forKofi = shown(kofi, "What is happening with the platypus enclosure?");
    assertThat(forKofi).contains("Paint the platypus enclosure").contains("In project Open project");
    assertThat(shown(kofi, "Tell me about the wombat budget")).as("a task in a project Kofi cannot see").isEmpty();
    assertThat(shown(ws.owner(), "Tell me about the wombat budget")).contains("Confidential wombat figures");
  }

  @Test
  void aTranscriptIsShownOnlyToAttendeesAfterEveryoneAgreed() {
    var ws = signUp("ctx-transcript");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    var ev = ws.owner().post("/api/v1/calendar/events", Map.of("title", "Axolotl sync", "startsAt", "2026-03-10T09:00:00Z", "endsAt", "2026-03-10T10:00:00Z", "attendeeIds", List.of(membershipOf(kofi))));
    String id = ws.owner().post("/api/v1/meetings", Map.of("eventId", ev.text("id"))).text("id");
    String base = "/api/v1/meetings/" + id + "/transcript";
    ws.owner().put(base + "/consent", Map.of("granted", true));
    kofi.put(base + "/consent", Map.of("granted", true));
    assertThat(ws.owner().post(base, Map.of("text", "Amara: the axolotl tank launches in June. Kofi: agreed.")).status()).isEqualTo(201);

    assertThat(shown(kofi, "When does the axolotl tank launch?")).contains("axolotl tank launches in June").contains("type=\"meeting\"");
    assertThat(shown(zed, "When does the axolotl tank launch?")).as("not invited").isEmpty();

    kofi.put(base + "/consent", Map.of("granted", false)); // withdrawing erases it
    assertThat(shown(ws.owner(), "When does the axolotl tank launch?")).isEmpty();
  }

  @Test
  void chatMessagesAreNotASource() {
    var ws = signUp("ctx-chat");
    String ch = ws.owner().post("/api/v1/chat/channels", Map.of("name", "general")).text("id");
    ws.owner().post("/api/v1/chat/channels/" + ch + "/messages", Map.of("body", "The capybara launch date is secret gossip."));
    assertThat(shown(ws.owner(), "What is the capybara launch date?")).isEmpty();
  }

  @Test
  void questionWordsDropFillerAndSymbols() {
    assertThat(ContextEngine.words("What is the quokka refund limit?! (and 'wombat')")).containsExactly("quokka", "refund", "limit", "wombat");
  }
}
