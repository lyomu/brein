package com.companybrain.insights;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.ai.AiProvider;
import com.companybrain.ai.AiRequest;
import com.companybrain.ai.AiResponse;
import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import java.time.OffsetDateTime;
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
  @Autowired Briefings briefings;
  @Autowired TenantDirectory tenants;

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

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void aMemberWritesAProjectBriefingWithLastPeriodsFiguresAndLinks() {
    var ws = signUp("br-scope");
    var kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "BRS", "name", "Mobile app")).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Late", "dueDate", "2020-01-01"));
    String hidden = ws.owner().post("/api/v1/work/projects", Map.of("key", "BRH", "name", "Hidden")).text("id");
    ws.owner().put("/api/v1/work/projects/" + hidden + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));

    var res = kofi.post("/api/v1/insights/briefings", Map.of("period", "weekly", "scopeKind", "project", "scopeId", p));
    assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
    var b = res.body();
    assertThat(b.path("scopeKind").asString()).isEqualTo("project");
    assertThat(b.path("scopeName").asString()).isEqualTo("Mobile app");
    String sent = sent(model.seen.getLast());
    assertThat(sent).contains("Work (Mobile app): overdue tasks = 1").contains("tasks created this week = 1 (previous week 0)").contains("about project \"Mobile app\"");
    var created = b.path("factList").get(2);
    assertThat(created.path("value").asLong()).isEqualTo(1);
    assertThat(created.path("previous").asLong()).isZero();
    assertThat(b.path("factList").get(0).path("link").asString()).startsWith("/insights/dashboards").contains("project=" + p);
    // a project they cannot see is not there for them
    assertThat(kofi.post("/api/v1/insights/briefings", Map.of("period", "weekly", "scopeKind", "project", "scopeId", hidden)).status()).isEqualTo(404);
    assertThat(kofi.post("/api/v1/insights/briefings", Map.of("period", "weekly", "scopeKind", "company")).status()).isEqualTo(403);
  }

  @Test
  void theWriterSharesABriefingWithPeopleAndPostsItToAChannel() {
    var ws = signUp("br-share");
    var kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var zainab = invite(ws, "zainab@" + ws.slug() + ".example.com", "member", null);
    model.reply = r -> "All calm [F1].\nWhat is going well\n- Work is moving [F1].";
    String id = ws.owner().post("/api/v1/insights/briefings", Map.of("period", "weekly")).text("id");
    assertThat(kofi.get("/api/v1/insights/briefings/" + id).status()).isEqualTo(404);
    String ch = ws.owner().post("/api/v1/chat/channels", Map.of("name", "leaders")).text("id");

    var shared = ws.owner().post("/api/v1/insights/briefings/" + id + "/share", Map.of("memberIds", List.of(membershipOf(kofi)), "channelId", ch));
    assertThat(shared.status()).as(shared.body().toString()).isEqualTo(200);
    assertThat(shared.body().path("sharedWith").get(0).path("name").asString()).isNotBlank();
    var read = kofi.get("/api/v1/insights/briefings/" + id);
    assertThat(read.status()).isEqualTo(200);
    assertThat(read.body().path("mine").asBoolean()).isFalse();
    assertThat(read.body().path("sharedWith")).isEmpty();
    assertThat(kofi.get("/api/v1/insights/briefings/shared").body()).hasSize(1);
    assertThat(kofi.post("/api/v1/insights/briefings/" + id + "/share", Map.of("memberIds", List.of(membershipOf(zainab)))).status()).isEqualTo(403);
    assertThat(zainab.get("/api/v1/insights/briefings/" + id).status()).isEqualTo(404);
    var posted = ws.owner().get("/api/v1/chat/channels/" + ch + "/messages").body();
    assertThat(posted.get(posted.size() - 1).path("body").asString()).startsWith("Weekly briefing").contains("Work is moving").doesNotContain("[F1]");

    assertThat(ws.owner().delete("/api/v1/insights/briefings/" + id + "/share/" + membershipOf(kofi)).status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/insights/briefings/" + id).status()).isEqualTo(404);
  }

  @Test
  void aScheduleWritesTheBriefingAsItsOwnerAndDeliversIt() throws Exception {
    var ws = signUp("br-sched");
    var kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(ws.owner().post("/api/v1/insights/briefings/schedules", Map.of("period", "weekly", "weekday", 1, "atHour", 8, "timezone", "Mars/Olympus")).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/insights/briefings/schedules", Map.of("period", "weekly", "atHour", 8)).status()).isEqualTo(400);
    var made = ws.owner().post("/api/v1/insights/briefings/schedules",
        Map.of("period", "weekly", "weekday", 1, "atHour", 8, "timezone", "Africa/Lagos", "recipients", List.of(membershipOf(kofi))));
    assertThat(made.status()).as(made.body().toString()).isEqualTo(200);
    var s = made.body().get(0);
    assertThat(s.path("recipients").get(0).path("id").asString()).isEqualTo(membershipOf(kofi));
    assertThat(OffsetDateTime.parse(s.path("nextRunAt").asString())).isAfter(OffsetDateTime.now());
    // members cannot schedule company briefings
    assertThat(kofi.post("/api/v1/insights/briefings/schedules", Map.of("period", "daily", "atHour", 9)).status()).isEqualTo(403);

    try (var c = ownerConnection(); var st = c.prepareStatement("update briefing_schedules set next_run_at = now() - interval '1 minute' where id = ?::uuid")) {
      st.setString(1, s.path("id").asString());
      st.executeUpdate();
    }
    var tenant = tenants.findBySlug(ws.slug()).orElseThrow().id();
    assertThat(TenantContext.callAs(tenant, briefings::runDue)).isEqualTo(1);
    assertThat(TenantContext.callAs(tenant, briefings::runDue)).isZero(); // moved on to next week
    var mine = ws.owner().get("/api/v1/insights/briefings").body();
    assertThat(mine).hasSize(1);
    assertThat(mine.get(0).path("scheduled").asBoolean()).isTrue();
    assertThat(kofi.get("/api/v1/insights/briefings/shared").body()).hasSize(1);
    var after = ws.owner().get("/api/v1/insights/briefings/schedules").body().get(0);
    assertThat(after.path("lastRunAt").isNull()).isFalse();
    assertThat(OffsetDateTime.parse(after.path("nextRunAt").asString())).isAfter(OffsetDateTime.now());

    String sid = after.path("id").asString();
    var paused = ws.owner().put("/api/v1/insights/briefings/schedules/" + sid, Map.of("period", "daily", "atHour", 7, "paused", true));
    assertThat(paused.body().get(0).path("paused").asBoolean()).isTrue();
    assertThat(kofi.delete("/api/v1/insights/briefings/schedules/" + sid).status()).isEqualTo(404);
    assertThat(ws.owner().delete("/api/v1/insights/briefings/schedules/" + sid).body()).isEmpty();
  }

  @Test
  void theNextRunFallsOnTheChosenDayAndHourInTheScheduleTimeZone() {
    var saturday = OffsetDateTime.parse("2026-12-26T10:00:00Z");
    assertThat(Briefings.next("weekly", 1, 8, "UTC", saturday)).isEqualTo(OffsetDateTime.parse("2026-12-28T08:00:00Z"));
    assertThat(Briefings.next("daily", null, 8, "UTC", saturday)).isEqualTo(OffsetDateTime.parse("2026-12-27T08:00:00Z"));
    assertThat(Briefings.next("daily", null, 12, "Africa/Lagos", saturday).toInstant()).isEqualTo(OffsetDateTime.parse("2026-12-26T11:00:00Z").toInstant());
  }
}
