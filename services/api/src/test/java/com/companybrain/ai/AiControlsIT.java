package com.companybrain.ai;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** AI abilities by role (AC-1), switches for single AI features (AC-3) and monthly limits per person and agent (AC-2). */
@Import(AiControlsIT.StandIn.class)
@TestPropertySource(properties = {
  "cb.ai.routes.write=stand-in:model-a", "cb.ai.routes.chat=stand-in:model-a",
  "cb.ai.routes.summarise=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a",
  "cb.ai.prices.model-a.input=10000", "cb.ai.prices.model-a.output=10000"})
class AiControlsIT extends IntegrationTest {
  @TestConfiguration
  static class StandIn {
    @Bean
    AiProvider controlsModel() {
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

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static String project(Browser who, String key) {
    return who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
  }

  private static Browser.Response draft(Browser who, String project) {
    return who.post("/api/v1/work/projects/" + project + "/ai/draft", Map.of("kind", "summary"));
  }

  private static List<String> permissionsOf(Browser who, String role) {
    for (var r : who.get("/api/v1/access/roles").body()) {
      if (r.path("key").asString().equals(role)) {
        var out = new java.util.ArrayList<String>();
        r.path("permissions").forEach(p -> out.add(p.asString()));
        return out;
      }
    }
    throw new AssertionError("no role " + role);
  }

  @Test
  void everyoneKeepsTodaysAccessAndOnlyTheAiAbilitiesOfBuiltInRolesChange() throws Exception {
    var ws = signUp("ai-roles");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    // New workspaces start like everyone today: members use AI, Studio and agents; only managers of agents create them.
    assertThat(permissionsOf(owner, "member")).contains("ai.use", "ai.studio", "agents.run").doesNotContain("agents.create", "ai.tools");
    assertThat(permissionsOf(owner, "manager")).contains("ai.tools").doesNotContain("agents.create");
    assertThat(permissionsOf(owner, "admin")).contains("agents.create", "ai.tools", "agents.manage");
    var mine = kofi.get("/api/v1/ai/me").body();
    assertThat(mine.path("useAi").asBoolean()).isTrue();
    assertThat(mine.path("createAgents").asBoolean()).isFalse();

    String p = project(kofi, "KAI");
    assertThat(draft(kofi, p).status()).isEqualTo(200);

    // Take "Use AI" from Member: the server refuses a direct call and the screens are told to hide it.
    var changed = owner.put("/api/v1/access/roles/member/ai", Map.of("permissions", List.of("ai.studio", "agents.run")));
    assertThat(changed.status()).isEqualTo(200);
    var refused = draft(kofi, p);
    assertThat(refused.status()).isEqualTo(403);
    assertThat(refused.text("code")).isEqualTo("ai_not_allowed");
    assertThat(kofi.get("/api/v1/ai/me").body().path("useAi").asBoolean()).isFalse();
    assertThat(kofi.get("/api/v1/ai/me").body().path("features").toString()).doesNotContain("project_drafts");
    // The owner carries on.
    assertThat(draft(owner, project(owner, "OAI")).status()).isEqualTo(200);

    // Owner can't be changed; nothing but AI abilities can; custom roles are edited as before; a member can't do it.
    assertThat(owner.put("/api/v1/access/roles/owner/ai", Map.of("permissions", List.of())).status()).isEqualTo(400);
    var notAi = owner.put("/api/v1/access/roles/member/ai", Map.of("permissions", List.of("ai.use", "members.manage")));
    assertThat(notAi.status()).isEqualTo(400);
    assertThat(notAi.text("code")).isEqualTo("not_ai");
    assertThat(permissionsOf(owner, "member")).contains("members.view").doesNotContain("members.manage");
    assertThat(kofi.put("/api/v1/access/roles/member/ai", Map.of("permissions", List.of("ai.use"))).status()).isEqualTo(403);

    // A custom role that gives AI back: roles add up.
    owner.post("/api/v1/access/roles", Map.of("name", "AI helper", "permissions", List.of("members.view", "ai.use")));
    assertThat(owner.put("/api/v1/members/" + membershipOf(kofi) + "/role", Map.of("role", "custom-ai-helper")).status()).isIn(200, 204);
    assertThat(draft(kofi, p).status()).isEqualTo(200);

    // The change is audited.
    try (var c = ownerConnection(); var st = c.prepareStatement(
        "select count(*) from audit_log where tenant_id = (select id from tenants where slug = ?) and action = 'role.ai_abilities_changed'")) {
      st.setString(1, ws.slug());
      try (var rs = st.executeQuery()) {
        rs.next();
        assertThat(rs.getInt(1)).isGreaterThanOrEqualTo(1);
      }
    }
  }

  @Test
  void featureSwitchesStopOneFeatureAndTheGuestSwitchStopsOnlyGuests() {
    var ws = signUp("ai-switch");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "guest@elsewhere-" + ws.slug() + ".example.org", "guest", null);
    String p = project(owner, "SWI");

    var view = owner.get("/api/v1/ai/features").body();
    assertThat(view.path("guestsMayUseAi").asBoolean()).isTrue();
    assertThat(view.path("features").size()).isEqualTo(13);
    // A feature waiting on decision d-06 is off on the server, and switching it on doesn't turn it on.
    var mail = owner.put("/api/v1/ai/features", Map.of("features", Map.of("mail", true))).body();
    for (var f : mail.path("features")) {
      if (f.path("key").asString().equals("mail")) {
        assertThat(f.path("serverOff").asBoolean()).isTrue();
        assertThat(f.path("on").asBoolean()).isFalse();
      }
    }
    assertThat(kofi.get("/api/v1/ai/features").status()).isEqualTo(403);
    assertThat(kofi.put("/api/v1/ai/features", Map.of("guestsMayUseAi", false)).status()).isEqualTo(403);

    // Switch off project drafts: that call is refused, everything else keeps working.
    assertThat(owner.put("/api/v1/ai/features", Map.of("features", Map.of("project_drafts", false))).status()).isEqualTo(200);
    var off = draft(owner, p);
    assertThat(off.status()).isEqualTo(403);
    assertThat(off.text("code")).isEqualTo("ai_feature_off");
    assertThat(owner.get("/api/v1/ai/me").body().path("features").toString()).doesNotContain("project_drafts").contains("assistant");
    assertThat(owner.put("/api/v1/ai/features", Map.of("features", Map.of("project_drafts", true))).status()).isEqualTo(200);
    assertThat(draft(owner, p).status()).isEqualTo(200);

    // Guests: on at the start; off stops every guest and no member.
    assertThat(guest.get("/api/v1/ai/me").body().path("useAi").asBoolean()).isTrue();
    assertThat(owner.put("/api/v1/ai/features", Map.of("guestsMayUseAi", false)).status()).isEqualTo(200);
    assertThat(guest.get("/api/v1/ai/me").body().path("useAi").asBoolean()).isFalse();
    assertThat(guest.get("/api/v1/ai/me").body().path("features").size()).isZero();
    assertThat(kofi.get("/api/v1/ai/me").body().path("useAi").asBoolean()).isTrue();
    assertThat(draft(kofi, project(kofi, "KSW")).status()).isEqualTo(200);
  }

  @Test
  void aPersonOverTheirLimitStopsWhileAColleagueCarriesOn() throws Exception {
    var ws = signUp("ai-limit");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String kp = project(kofi, "KLI");
    String ap = project(ama, "ALI");

    assertThat(kofi.put("/api/v1/ai/limits/default", Map.of("limitDollars", 1.0)).status()).isEqualTo(403);
    assertThat(owner.put("/api/v1/ai/limits/default", Map.of("limitDollars", 1.0)).status()).isEqualTo(200);
    // Ama has no limit, as an exception.
    assertThat(owner.put("/api/v1/ai/limits/people/" + membershipOf(ama), Map.of("mode", "none")).status()).isEqualTo(200);

    assertThat(draft(kofi, kp).status()).isEqualTo(200); // 0.48
    assertThat(draft(kofi, kp).status()).isEqualTo(200); // 0.96: past 80%, one warning
    assertThat(draft(kofi, kp).status()).isEqualTo(200); // 1.44: the call that crossed the line completes
    var stopped = draft(kofi, kp);
    assertThat(stopped.status()).isEqualTo(403);
    assertThat(stopped.text("code")).isEqualTo("ai_limit_reached");
    for (int i = 0; i < 4; i++) assertThat(draft(ama, ap).status()).isEqualTo(200);

    int warnings = 0;
    for (var n : kofi.get("/api/v1/notifications").body().path("items")) if (n.toString().contains("AI limit")) warnings++;
    assertThat(warnings).as("one warning a month").isEqualTo(1);

    // An exception replaces the default.
    assertThat(owner.put("/api/v1/ai/limits/people/" + membershipOf(kofi), Map.of("mode", "amount", "limitDollars", 10.0)).status()).isEqualTo(200);
    assertThat(draft(kofi, kp).status()).isEqualTo(200);
    var me = kofi.get("/api/v1/ai/limits/me").body();
    assertThat(me.path("allowance").path("source").asString()).isEqualTo("exception");
    assertThat(me.path("allowance").path("usedMicros").asLong()).isEqualTo(1_920_000L);

    var view = owner.get("/api/v1/ai/limits").body();
    assertThat(view.path("defaultLimitMicros").asLong()).isEqualTo(1_000_000L);
    assertThat(view.path("people").toString()).contains("Kofi");
    assertThat(owner.put("/api/v1/ai/limits/agents/" + UUID.randomUUID(), Map.of("limitDollars", 1.0)).status()).isEqualTo(404);

    // One workspace never sees another's limits.
    var other = signUp("ai-limit-other");
    assertThat(other.owner().get("/api/v1/ai/limits").body().path("people").toString()).doesNotContain(ws.slug());
    assertThat(other.owner().put("/api/v1/ai/limits/people/" + membershipOf(kofi), Map.of("mode", "none")).status()).isEqualTo(404);
  }

  @Test
  void aManagerSeesOnlyTheirOwnTeamAndNeverTheQuestions() throws Exception {
    var ws = signUp("ai-team");
    var owner = ws.owner();
    Browser lead = invite(ws, "lead@" + ws.slug() + ".example.com", "member", null);
    Browser report = invite(ws, "report@" + ws.slug() + ".example.com", "member", null);
    Browser outsider = invite(ws, "outsider@" + ws.slug() + ".example.com", "member", null);
    try (var c = ownerConnection(); var st = c.prepareStatement("update employee_profiles set manager_membership_id = ? where membership_id = ?")) {
      st.setObject(1, UUID.fromString(membershipOf(lead)));
      st.setObject(2, UUID.fromString(membershipOf(report)));
      assertThat(st.executeUpdate()).isEqualTo(1);
    }
    assertThat(draft(report, project(report, "REP")).status()).isEqualTo(200);
    assertThat(draft(outsider, project(outsider, "OUT")).status()).isEqualTo(200);

    var team = lead.get("/api/v1/ai/limits/team").body();
    assertThat(team.path("people").size()).isEqualTo(1);
    assertThat(team.path("people").get(0).path("membershipId").asString()).isEqualTo(membershipOf(report));
    assertThat(team.path("people").get(0).path("byFeature").toString()).contains("Project summaries and drafts").doesNotContain("summary\"");
    assertThat(outsider.get("/api/v1/ai/limits/team").body().path("people").size()).isZero();
    // Read-only, and the person is told their manager can see it.
    assertThat(lead.put("/api/v1/ai/limits/people/" + membershipOf(report), Map.of("mode", "none")).status()).isEqualTo(403);
    assertThat(report.get("/api/v1/ai/limits/me").body().path("managerCanSee").asBoolean()).isTrue();
    assertThat(outsider.get("/api/v1/ai/limits/me").body().path("managerCanSee").asBoolean()).isFalse();
    assertThat(owner.get("/api/v1/ai/limits/me").status()).isEqualTo(200);
  }

  @Test
  void anOrdinaryMemberCanNotAddOutsideToolsAndCanOnlyCreateAgentsWhenGivenTheAbility() {
    var ws = signUp("ai-agents");
    var owner = ws.owner();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var body = new HashMap<String, Object>();
    body.put("name", "Helper");
    assertThat(kofi.post("/api/v1/agents", body).status()).isEqualTo(403);
    assertThat(kofi.post("/api/v1/integrations/mcp", Map.of("name", "Tools", "url", "https://tools.example.com/mcp")).status()).isEqualTo(403);

    assertThat(owner.put("/api/v1/access/roles/member/ai", Map.of("permissions", List.of("ai.use", "ai.studio", "agents.run", "agents.create"))).status())
        .isEqualTo(200);
    var made = kofi.post("/api/v1/agents", body);
    assertThat(made.status()).isIn(200, 201);
    String id = made.text("id");
    // Their own, not shared, and they can't share it.
    assertThat(made.body().path("shared").asBoolean()).isFalse();
    assertThat(kofi.patch("/api/v1/agents/" + id, Map.of("shared", true)).status()).isEqualTo(403);
    var shared = new HashMap<String, Object>(body);
    shared.put("name", "Shared helper");
    shared.put("shared", true);
    assertThat(kofi.post("/api/v1/agents", shared).status()).isEqualTo(403);
    // A colleague's agent stays out of reach.
    var ownersAgent = owner.post("/api/v1/agents", Map.of("name", "Owner's")).text("id");
    assertThat(kofi.delete("/api/v1/agents/" + ownersAgent).status()).isIn(403, 404);
    assertThat(kofi.delete("/api/v1/agents/" + id).status()).isIn(200, 204);
  }
}
