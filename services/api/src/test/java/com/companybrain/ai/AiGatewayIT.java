package com.companybrain.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.shared.ApiException;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.support.TransactionTemplate;

/** The gateway end to end with stand-in providers: routing, workspace policy, fallback and metering. */
@Import(AiGatewayIT.StandIns.class)
@TestPropertySource(properties = {
    "cb.ai.routes.chat=stand-in:model-a,stand-in:model-b",
    "cb.ai.routes.summarise=hosted-x:model-c",
    "cb.ai.routes.default=stand-in:model-a",
    "cb.ai.prices.model-a.input=2",
    "cb.ai.prices.model-a.output=10",
})
class AiGatewayIT extends IntegrationTest {
  /** A provider whose answers a test scripts; remembers each model it was asked for. */
  static class ScriptedProvider implements AiProvider {
    final String id;
    final List<String> asked = new CopyOnWriteArrayList<>();
    volatile java.util.function.Function<String, AiResponse> script;

    ScriptedProvider(String id) {
      this.id = id;
      reset();
    }

    void reset() {
      asked.clear();
      script = model -> answer(model, "hello from " + model, 100, 40);
    }

    AiResponse answer(String model, String text, long in, long out) {
      return new AiResponse(id, model, AiMessage.assistant(text), "end_turn", new AiResponse.Usage(in, out));
    }

    @Override
    public String id() {
      return id;
    }

    @Override
    public AiResponse complete(String model, AiRequest request) {
      asked.add(model);
      return script.apply(model);
    }

    @Override
    public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
      var response = complete(model, request);
      response.text().chars().mapToObj(c -> String.valueOf((char) c)).forEach(onText);
      return response;
    }
  }

  @TestConfiguration
  static class StandIns {
    @Bean
    ScriptedProvider standIn() {
      return new ScriptedProvider("stand-in");
    }

    @Bean
    ScriptedProvider hostedX() {
      return new ScriptedProvider("hosted-x");
    }
  }

  @Autowired ScriptedProvider standIn;
  @Autowired ScriptedProvider hostedX;
  @Autowired AiGateway gateway;
  @Autowired org.springframework.transaction.PlatformTransactionManager txManager;
  @Autowired AiProperties props;
  @Autowired AiPolicy policy;
  @Autowired AiUsage usage;
  @Autowired AiBudget budget;
  @Autowired com.companybrain.tenancy.Entitlements entitlements;
  @Autowired com.companybrain.tenancy.Pauses pauses;
  @Autowired AiFeatures features;
  @Autowired AiLimits limits;

  @BeforeEach
  void resetProviders() {
    standIn.reset();
    hostedX.reset();
  }

  private AiGateway.Caller callerOf(Workspace ws) {
    var me = ws.owner().get("/api/v1/auth/me").body();
    return new AiGateway.Caller(UUID.fromString(me.path("tenant").path("id").asString()),
        UUID.fromString(me.path("user").path("membershipId").asString()));
  }

  /** True when the policy view carries no provider limit (null or left out). */
  private static boolean noLimit(tools.jackson.databind.JsonNode policy) {
    return policy.get("allowedProviders") == null || policy.get("allowedProviders").isNull();
  }

  private static AiRequest question(String capability, String feature) {
    return AiRequest.of(capability, feature, null, "What is our leave policy?");
  }

  /** Metering rows of a workspace, oldest first, read as the owner so row-level security doesn't hide them. */
  private List<Map<String, Object>> usageRows(AiGateway.Caller caller) throws SQLException {
    var rows = new ArrayList<Map<String, Object>>();
    try (var c = ownerConnection(); var s = c.prepareStatement(
        "select feature, capability, provider, model, input_tokens, output_tokens, cost_micros, status, error_code, membership_id, latency_ms "
            + "from ai_usage where tenant_id = ? order by created_at, id")) {
      s.setObject(1, caller.tenantId());
      try (var rs = s.executeQuery()) {
        while (rs.next()) {
          var row = new java.util.LinkedHashMap<String, Object>();
          for (int i = 1; i <= rs.getMetaData().getColumnCount(); i++) row.put(rs.getMetaData().getColumnName(i), rs.getObject(i));
          rows.add(row);
        }
      }
    }
    return rows;
  }

  @Test
  void aCallGoesToTheRoutedModelAndIsMetered() throws SQLException {
    var ws = signUp("ai-meter");
    var caller = callerOf(ws);

    var answer = gateway.complete(caller, question("chat", "assistant"));

    assertThat(answer.text()).isEqualTo("hello from model-a");
    assertThat(standIn.asked).containsExactly("model-a");
    var rows = usageRows(caller);
    assertThat(rows).singleElement().satisfies(row -> {
      assertThat(row).containsEntry("feature", "assistant").containsEntry("capability", "chat")
          .containsEntry("provider", "stand-in").containsEntry("model", "model-a").containsEntry("status", "ok");
      assertThat(((Number) row.get("input_tokens")).longValue()).isEqualTo(100);
      assertThat(((Number) row.get("output_tokens")).longValue()).isEqualTo(40);
      // 100 tokens at $2 and 40 at $10 per million = 600 millionths of a dollar.
      assertThat(((Number) row.get("cost_micros")).longValue()).isEqualTo(600);
      assertThat(row.get("membership_id").toString()).isEqualTo(caller.membershipId().toString());
      assertThat(row.get("error_code")).isNull();
    });
  }

  @Test
  void aModelWithoutAPriceIsRecordedWithoutACost() throws SQLException {
    var ws = signUp("ai-noprice");
    var caller = callerOf(ws);
    // Route chat: model-a first; make model-a briefly unavailable so model-b (no price) answers.
    standIn.script = model -> {
      if (model.equals("model-a")) throw new AiProviderException(529, "Anthropic answered 529: Overloaded", true);
      return standIn.answer(model, "from b", 10, 10);
    };
    var answer = gateway.complete(caller, question("chat", "assistant"));

    assertThat(answer.text()).isEqualTo("from b");
    assertThat(standIn.asked).containsExactly("model-a", "model-b");
    var rows = usageRows(caller);
    assertThat(rows).hasSize(2);
    assertThat(rows.get(0)).containsEntry("model", "model-a").containsEntry("status", "error").containsEntry("error_code", "http_529");
    assertThat(((Number) rows.get(0).get("cost_micros")).longValue()).as("priced model, no tokens used").isZero();
    assertThat(rows.get(1)).containsEntry("model", "model-b").containsEntry("status", "ok");
    assertThat(rows.get(1).get("cost_micros")).as("no price configured for model-b").isNull();
  }

  @Test
  void aProblemThatWillNotPassIsNotRetriedOnAnotherModel() throws SQLException {
    var ws = signUp("ai-fatal");
    var caller = callerOf(ws);
    standIn.script = model -> {
      throw new AiProviderException(400, "Anthropic answered 400: bad request", false);
    };

    assertThatThrownBy(() -> gateway.complete(caller, question("chat", "assistant")))
        .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("ai_failed"));

    assertThat(standIn.asked).containsExactly("model-a");
    assertThat(usageRows(caller)).singleElement().satisfies(row ->
        assertThat(row).containsEntry("status", "error").containsEntry("error_code", "http_400"));
  }

  @Test
  void whenEveryModelIsDownTheCallFailsCleanlyAndBothAttemptsAreRecorded() throws SQLException {
    var ws = signUp("ai-down");
    var caller = callerOf(ws);
    standIn.script = model -> {
      throw new AiProviderException(0, "Anthropic could not be reached: refused", true);
    };

    assertThatThrownBy(() -> gateway.complete(caller, question("chat", "assistant")))
        .isInstanceOfSatisfying(ApiException.class, e -> {
          assertThat(e.code()).isEqualTo("ai_unavailable");
          assertThat(e.getMessage()).doesNotContain("refused");
        });
    assertThat(usageRows(caller)).extracting(r -> r.get("error_code")).containsExactly("unreachable", "unreachable");
  }

  @Test
  void streamingDeliversTextAndRecordsTheCall() throws SQLException {
    var ws = signUp("ai-stream");
    var caller = callerOf(ws);
    var pieces = new ArrayList<String>();

    var answer = gateway.stream(caller, question("chat", "assistant"), pieces::add);

    assertThat(String.join("", pieces)).isEqualTo(answer.text());
    assertThat(usageRows(caller)).singleElement().satisfies(row -> assertThat(row).containsEntry("status", "ok"));
  }

  @Test
  void aStreamIsNotRestartedOnAnotherModelOnceTextHasBeenSent() throws SQLException {
    var ws = signUp("ai-midstream");
    var caller = callerOf(ws);
    var failing = new ScriptedProvider("stand-in") {
      @Override
      public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
        asked.add(model);
        onText.accept("Half an ans");
        throw new AiProviderException(0, "cut off", true);
      }
    };
    var gatewayWithFailing = new AiGateway(props, providersOf(failing), policy, usage, budget, entitlements, pauses, features, limits);

    var pieces = new ArrayList<String>();
    assertThatThrownBy(() -> gatewayWithFailing.stream(caller, question("chat", "assistant"), pieces::add))
        .isInstanceOf(ApiException.class);

    assertThat(failing.asked).containsExactly("model-a");
    assertThat(pieces).containsExactly("Half an ans");
  }

  private AiProviders providersOf(AiProvider provider) {
    return new AiProviders(props, new org.springframework.beans.factory.support.StaticListableBeanFactory(
        Map.of("p", provider)).getBeanProvider(AiProvider.class));
  }

  @Test
  void aCapabilityWithNoRouteUsesTheDefault() {
    var ws = signUp("ai-default");

    var answer = gateway.complete(callerOf(ws), question("brainstorm", "wiki.ideas"));

    assertThat(answer.model()).isEqualTo("model-a");
  }

  @Test
  void aWorkspaceCanLimitTheProvidersAndNothingReachesOthers() throws SQLException {
    var ws = signUp("ai-policy");
    var caller = callerOf(ws);

    // Without a limit, summarise goes to hosted-x.
    assertThat(gateway.complete(caller, question("summarise", "wiki.summarise")).provider()).isEqualTo("hosted-x");

    // The admin approves only stand-in. Summarise is routed to hosted-x alone, so it is blocked.
    var put = ws.owner().put("/api/v1/ai/policy", Map.of("allowedProviders", List.of("stand-in")));
    assertThat(put.status()).isEqualTo(200);
    assertThat(put.body().path("allowedProviders").get(0).asString()).isEqualTo("stand-in");
    hostedX.asked.clear();
    assertThatThrownBy(() -> gateway.complete(caller, question("summarise", "wiki.summarise")))
        .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("ai_blocked_by_policy"));
    assertThat(hostedX.asked).as("nothing was sent to the blocked provider").isEmpty();
    var rows = usageRows(caller);
    assertThat(rows.getLast()).containsEntry("status", "blocked").containsEntry("error_code", "ai_blocked_by_policy");

    // Chat still works, and the status says AI is available.
    assertThat(gateway.complete(caller, question("chat", "assistant")).provider()).isEqualTo("stand-in");
    assertThat(ws.owner().get("/api/v1/ai/status").body().path("available").asBoolean()).isTrue();

    // An empty list turns AI off for the workspace.
    ws.owner().put("/api/v1/ai/policy", Map.of("allowedProviders", List.of()));
    assertThat(ws.owner().get("/api/v1/ai/status").body().path("available").asBoolean()).isFalse();
    assertThatThrownBy(() -> gateway.complete(caller, question("chat", "assistant")))
        .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("ai_blocked_by_policy"));

    // Lifting the limit restores everything.
    ws.owner().put("/api/v1/ai/policy", Map.of());
    assertThat(noLimit(ws.owner().get("/api/v1/ai/policy").body())).isTrue();
    assertThat(gateway.complete(caller, question("summarise", "wiki.summarise")).provider()).isEqualTo("hosted-x");
  }

  @Test
  void aPolicyBindsOnlyItsOwnWorkspace() {
    var limited = signUp("ai-lim");
    var open = signUp("ai-open");
    limited.owner().put("/api/v1/ai/policy", Map.of("allowedProviders", List.of("stand-in")));

    assertThat(gateway.complete(callerOf(open), question("summarise", "wiki.summarise")).provider()).isEqualTo("hosted-x");
    assertThat(noLimit(open.owner().get("/api/v1/ai/policy").body())).isTrue();
  }

  @Test
  void onlyAdminsMaySeeOrChangeThePolicyAndChangesAreAudited() {
    var ws = signUp("ai-admin");
    Browser member = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);

    assertThat(member.get("/api/v1/ai/policy").status()).isEqualTo(403);
    assertThat(member.put("/api/v1/ai/policy", Map.of("allowedProviders", List.of("stand-in"))).status()).isEqualTo(403);
    assertThat(member.get("/api/v1/ai/status").status()).isEqualTo(200);
    assertThat(browser(ws.host()).get("/api/v1/ai/status").status()).isEqualTo(404);

    assertThat(ws.owner().put("/api/v1/ai/policy", Map.of("allowedProviders", List.of("Not A Provider!"))).status()).isEqualTo(400);
    ws.owner().put("/api/v1/ai/policy", Map.of("allowedProviders", List.of("stand-in")));
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("ai.policy.update");
  }

  @Test
  void aModelCallInsideATransactionIsRefused() {
    var ws = signUp("ai-tx");
    var caller = callerOf(ws);

    assertThatThrownBy(() -> new TransactionTemplate(txManager).executeWithoutResult(status -> gateway.complete(caller, question("chat", "assistant"))))
        .isInstanceOf(IllegalStateException.class).hasMessageContaining("transaction");
    assertThat(standIn.asked).isEmpty();
  }

  @Test
  void meteringRowsBelongToTheirWorkspaceOnly() throws SQLException {
    var a = signUp("ai-iso-a");
    var b = signUp("ai-iso-b");
    gateway.complete(callerOf(a), question("chat", "assistant"));

    assertThat(usageRows(callerOf(a))).hasSize(1);
    assertThat(usageRows(callerOf(b))).isEmpty();
    // As the API's own role, with no tenant set, the table is empty.
    try (var c = appConnection(); var s = c.createStatement(); var rs = s.executeQuery("select count(*) from ai_usage")) {
      rs.next();
      assertThat(rs.getLong(1)).isZero();
    }
  }

  @Test
  void theApiRoleCanNotRewriteOrDeleteUsage() throws SQLException {
    var ws = signUp("ai-append");
    var caller = callerOf(ws);
    gateway.complete(caller, question("chat", "assistant"));

    try (var c = appConnection()) {
      c.setAutoCommit(false);
      try (var set = c.prepareStatement("select set_config('app.tenant_id', ?, true)")) {
        set.setString(1, caller.tenantId().toString());
        set.execute();
      }
      try (var s = c.createStatement()) {
        assertThatThrownBy(() -> s.executeUpdate("update ai_usage set input_tokens = 0")).isInstanceOf(SQLException.class);
      }
      c.rollback();
      c.setAutoCommit(false);
      try (var set = c.prepareStatement("select set_config('app.tenant_id', ?, true)")) {
        set.setString(1, caller.tenantId().toString());
        set.execute();
      }
      try (var s = c.createStatement()) {
        assertThatThrownBy(() -> s.executeUpdate("delete from ai_usage")).isInstanceOf(SQLException.class);
      }
    }
  }

  // ---- Plan allowance and kill switches (ADR 0041, stage 3) ------------------------------------------

  private void sql(String statement, Object... params) throws SQLException {
    try (var c = ownerConnection(); var st = c.prepareStatement(statement)) {
      for (int i = 0; i < params.length; i++) st.setObject(i + 1, params[i]);
      st.executeUpdate();
    }
    entitlements.forget();
  }

  @Test
  void aModelSwitchedOffEverywhereIsSkippedAndWithNoneLeftTheCallIsRefused() throws SQLException {
    var caller = callerOf(signUp("ai-kill"));
    try {
      sql("insert into platform.kill_switches (target, reason, created_by) values ('model:stand-in:model-a', 'Test', 'Test')");
      assertThat(gateway.complete(caller, question("chat", "assistant")).model()).isEqualTo("model-b");
      assertThat(standIn.asked).containsExactly("model-b");
      sql("insert into platform.kill_switches (target, reason, created_by) values ('model:stand-in:model-b', 'Test', 'Test')");
      assertThatThrownBy(() -> gateway.complete(caller, question("chat", "assistant")))
          .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("ai_model_off"));
    } finally {
      sql("delete from platform.kill_switches where target like 'model:stand-in:%'");
    }
  }

  @Test
  void aWorkspaceThatHasUsedItsPlansAllowanceIsRefusedUntilItIsRaised() throws SQLException {
    var caller = callerOf(signUp("ai-allow"));
    sql("insert into platform.overrides (id, workspace_id, kind, amount, reason, created_by) values (gen_random_uuid(), ?, 'ai_allowance_micros', 0, 'Test', 'Test')",
        caller.tenantId());
    assertThatThrownBy(() -> gateway.complete(caller, question("chat", "assistant")))
        .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("ai_allowance_reached"));
    assertThat(standIn.asked).isEmpty();
    sql("update platform.overrides set ended_at = now() where workspace_id = ?", caller.tenantId());
    assertThat(gateway.complete(caller, question("chat", "assistant")).provider()).isEqualTo("stand-in");
  }
}
