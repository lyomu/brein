package com.companybrain.ai;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.Map;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** Monthly AI budget: usage numbers, one alert per threshold, hard stop, and who may see or change it. */
@Import(AiBudgetIT.StandIn.class)
@TestPropertySource(properties = {
  "cb.ai.routes.write=stand-in:model-a", "cb.ai.routes.chat=stand-in:model-a",
  "cb.ai.routes.summarise=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a",
  "cb.ai.prices.model-a.input=10000", "cb.ai.prices.model-a.output=10000"})
class AiBudgetIT extends IntegrationTest {
  @TestConfiguration
  static class StandIn {
    @Bean
    AiProvider budgetModel() {
      return new AiProvider() {
        @Override
        public String id() {
          return "stand-in";
        }

        @Override
        public AiResponse complete(String model, AiRequest request) {
          // 48 tokens at 10,000 dollars a million = 0.48 dollars a call
          return new AiResponse("stand-in", model, AiMessage.assistant("ok"), "end_turn", new AiResponse.Usage(40, 8));
        }

        @Override
        public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
          var r = complete(model, request);
          onText.accept(r.text());
          return r;
        }
      };
    }
  }

  private int draft(com.companybrain.support.Browser who, String project) {
    return who.post("/api/v1/work/projects/" + project + "/ai/draft", Map.of("kind", "summary")).status();
  }

  @Test
  void anAlertGoesOutOnceAndAHardStopPausesTheModel() {
    var ws = signUp("budget");
    var owner = ws.owner();
    String p = owner.post("/api/v1/work/projects", Map.of("key", "BUD", "name", "Budget")).text("id");

    assertThat(owner.put("/api/v1/ai/budget", Map.of("limitDollars", 1.0, "alertPercent", 40, "hardStop", true)).status()).isEqualTo(200);
    assertThat(draft(owner, p)).isEqualTo(200); // 0.48 = 48%: alert at 40
    assertThat(draft(owner, p)).isEqualTo(200); // 0.96 = 96%: no second 40% alert
    assertThat(draft(owner, p)).isEqualTo(200); // 1.44: over the limit, the call that crossed it still counted
    var blocked = owner.post("/api/v1/work/projects/" + p + "/ai/draft", Map.of("kind", "summary"));
    assertThat(blocked.status()).isEqualTo(403);
    assertThat(blocked.text("code")).isEqualTo("ai_budget_reached");

    var status = owner.get("/api/v1/ai/budget");
    assertThat(status.body().path("blocked").asBoolean()).isTrue();

    int alerts = 0;
    for (var n : owner.get("/api/v1/notifications").body().path("items")) {
      if (n.toString().contains("monthly AI budget")) alerts++;
    }
    assertThat(alerts).as("one alert at 40% and one at 100%").isEqualTo(2);

    // raising the budget resumes calls
    owner.put("/api/v1/ai/budget", Map.of("limitDollars", 100.0, "alertPercent", 80, "hardStop", true));
    assertThat(draft(owner, p)).isEqualTo(200);

    var usage = owner.get("/api/v1/ai/usage?days=7").body();
    assertThat(usage.path("total").path("requests").asLong()).isGreaterThanOrEqualTo(5);
    assertThat(usage.path("total").path("blocked").asLong()).isEqualTo(1);
    assertThat(usage.path("byFeature").size()).isGreaterThan(0);
  }

  @Test
  void withoutAHardStopTheModelKeepsWorking() {
    var ws = signUp("budget-soft");
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "SOF", "name", "Soft")).text("id");
    ws.owner().put("/api/v1/ai/budget", Map.of("limitDollars", 0.1, "alertPercent", 50, "hardStop", false));
    assertThat(draft(ws.owner(), p)).isEqualTo(200);
    assertThat(draft(ws.owner(), p)).isEqualTo(200);
  }

  @Test
  void onlyManagersSeeOrChangeTheBudget() {
    var ws = signUp("budget-who");
    var member = invite(ws, "kofi@budget-who.example.com", "member", null);
    assertThat(member.get("/api/v1/ai/usage").status()).isEqualTo(403);
    assertThat(member.get("/api/v1/ai/budget").status()).isEqualTo(403);
    assertThat(member.put("/api/v1/ai/budget", Map.of("limitDollars", 1.0, "alertPercent", 80, "hardStop", true)).status()).isEqualTo(403);
    assertThat(ws.owner().put("/api/v1/ai/budget", Map.of("limitDollars", -1.0, "alertPercent", 80, "hardStop", false)).status()).isEqualTo(400);
  }
}
