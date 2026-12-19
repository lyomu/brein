package com.companybrain.insights;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.ai.AiProvider;
import com.companybrain.ai.AiRequest;
import com.companybrain.ai.AiResponse;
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

/** Executive briefings: facts first, as the manager who asked; then a model (ADR 0031). */
@Import(BriefingsIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.summarise=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a"})
class BriefingsIT extends IntegrationTest {
  static class Model implements AiProvider {
    final List<AiRequest> seen = new CopyOnWriteArrayList<>();
    volatile Function<AiRequest, String> reply = r -> "Headline [F1].";

    @Override public String id() { return "stand-in"; }

    @Override
    public AiResponse complete(String model, AiRequest request) {
      seen.add(request);
      String text = reply.apply(request);
      if (text == null) throw new IllegalStateException("model down");
      return new AiResponse("stand-in", model, AiMessage.assistant(text), "end_turn", new AiResponse.Usage(30, 6));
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
    @Bean Model briefingModel() { return new Model(); }
  }

  @Autowired Model model;

  @BeforeEach
  void reset() {
    model.seen.clear();
    model.reply = r -> "Headline [F1].";
  }

  private static String sent(AiRequest r) {
    return r.messages().stream().flatMap(m -> m.content().stream()).filter(b -> b instanceof AiMessage.Text).map(b -> ((AiMessage.Text) b).text()).reduce("", (a, b) -> a + b);
  }

  @Test
  void theBriefingIsWrittenFromNumberedFactsAndUnknownCitationsAreDropped() {
    var ws = signUp("br-facts");
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "BRF", "name", "Late launch")).text("id");
    for (int i = 0; i < 4; i++) ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Late " + i, "dueDate", "2020-01-0" + (i + 1)));
    ws.owner().post("/api/v1/alerts/scan", Map.of());
    ws.owner().post("/api/v1/work/goals", Map.of("title", "Ship the first release", "level", "company"));

    model.reply = r -> "The company is on track overall [F1]. Late launch needs attention [F2][F9999].";
    var res = ws.owner().post("/api/v1/insights/briefings", Map.of("period", "weekly"));
    assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
    var b = res.body();
    assertThat(b.path("ai").asBoolean()).isTrue();
    assertThat(b.path("body").asString()).contains("[F1]").contains("[F2]").doesNotContain("F9999");
    String facts = sent(model.seen.getFirst());
    assertThat(facts).contains("F1: Work: Open tasks = ").contains("Late launch is falling behind").contains("Ship the first release");
    assertThat(model.seen.getFirst().capability()).isEqualTo("summarise");
    assertThat(model.seen.getFirst().feature()).isEqualTo("briefing");
    assertThat(ws.owner().get("/api/v1/insights/briefings").body()).hasSize(1);
    assertThat(ws.owner().get("/api/v1/insights/briefings/" + b.path("id").asString()).status()).isEqualTo(200);
  }

  @Test
  void whenTheModelIsDownTheFactsThemselvesAreTheBriefing() {
    var ws = signUp("br-down");
    model.reply = r -> null;
    var b = ws.owner().post("/api/v1/insights/briefings", Map.of("period", "daily")).body();
    assertThat(b.path("ai").asBoolean()).isFalse();
    assertThat(b.path("body").asString()).startsWith("The AI writer was not available").contains("F1: Work: Open tasks");
  }

  @Test
  void onlyManagersGetBriefingsAndTheyArePrivateToTheirMaker() {
    var ws = signUp("br-access");
    var kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post("/api/v1/insights/briefings", Map.of("period", "weekly")).status()).isEqualTo(403);
    assertThat(model.seen).isEmpty();
    assertThat(ws.owner().post("/api/v1/insights/briefings", Map.of("period", "yearly")).status()).isEqualTo(400);
    String id = ws.owner().post("/api/v1/insights/briefings", Map.of("period", "weekly")).text("id");
    assertThat(kofi.get("/api/v1/insights/briefings/" + id).status()).isEqualTo(404);
    var other = signUp("br-other");
    assertThat(other.owner().get("/api/v1/insights/briefings/" + id).status()).isEqualTo(404);
    assertThat(other.owner().get("/api/v1/insights/briefings").body()).isEmpty();
  }
}
