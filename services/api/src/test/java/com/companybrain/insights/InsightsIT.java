package com.companybrain.insights;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Reports are counts for managers, per workspace, and never carry titles or messages (ADR 0025). */
class InsightsIT extends IntegrationTest {
  private static long figure(tools.jackson.databind.JsonNode overview, String key) {
    for (var s : overview.path("sections")) for (var f : s.path("figures")) if (f.path("key").asString().equals(key)) return f.path("value").asLong();
    throw new AssertionError("no figure " + key);
  }

  @Test
  void managersSeeCountsAcrossTheWorkspaceAndOthersDoNot() {
    var ws = signUp("ins");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "INS", "name", "Secret launch plan")).text("id");
    String a = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Hidden task title", "dueDate", "2020-01-01")).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Another"));
    ws.owner().patch("/api/v1/work/tasks/" + a, Map.of("status", "done"));
    String ch = ws.owner().post("/api/v1/chat/channels", Map.of("name", "ops")).text("id");
    ws.owner().post("/api/v1/chat/channels/" + ch + "/messages", Map.of("body", "private words about layoffs"));

    var overview = ws.owner().get("/api/v1/insights/overview");
    assertThat(overview.status()).isEqualTo(200);
    assertThat(figure(overview.body(), "open")).isEqualTo(1);
    assertThat(figure(overview.body(), "done30")).isEqualTo(1);
    assertThat(figure(overview.body(), "messages7")).isEqualTo(1);
    assertThat(figure(overview.body(), "members")).isEqualTo(2);
    assertThat(overview.body().path("series")).hasSize(3);
    assertThat(overview.body().path("series").get(0).path("days")).hasSize(14);
    // counts only: no titles, no messages
    assertThat(overview.body().toString()).doesNotContain("Hidden task title").doesNotContain("Secret launch").doesNotContain("layoffs");

    assertThat(kofi.get("/api/v1/insights/overview").status()).isEqualTo(403);
    // another workspace sees only its own numbers
    var other = signUp("ins2");
    assertThat(figure(other.owner().get("/api/v1/insights/overview").body(), "open")).isZero();
  }
}
