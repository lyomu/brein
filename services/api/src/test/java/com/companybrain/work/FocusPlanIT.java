package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Focus time: blocks for your open tasks go only into free working hours, and nothing is created until accepted. */
class FocusPlanIT extends IntegrationTest {
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void blocksGoIntoFreeTimeAndAreCreatedOnlyWhenAccepted() {
    var ws = signUp("focus");
    Browser me = ws.owner();
    String mine = membershipOf(me);
    String project = me.post("/api/v1/work/projects", Map.of("key", "FOC", "name", "Focus")).text("id");
    LocalDate monday = LocalDate.now(ZoneOffset.UTC).plusWeeks(2).with(DayOfWeek.MONDAY);
    assertThat(me.post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", "Write the report", "assigneeId", mine,
        "dueDate", monday.toString())).status()).isEqualTo(201);
    assertThat(me.post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", "Review designs", "assigneeId", mine,
        "dueDate", monday.plusDays(3).toString())).status()).isEqualTo(201);
    assertThat(me.post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", "Someone else's")).status()).isEqualTo(201);
    // busy all morning
    assertThat(me.post("/api/v1/calendar/events", Map.of("title", "Workshop", "startsAt", monday + "T09:00:00Z", "endsAt", monday + "T12:00:00Z"))
        .status()).isEqualTo(201);

    var plan = me.post("/api/v1/work/focus-plan", Map.of("from", monday + "T00:00:00Z", "to", monday.plusDays(1) + "T00:00:00Z",
        "timeZone", "UTC", "dayStartHour", 9, "dayEndHour", 17));
    assertThat(plan.status()).isEqualTo(200);
    var blocks = plan.body().path("blocks");
    assertThat(blocks).as(plan.body().toString()).hasSize(2);
    assertThat(blocks.get(0).path("title").asString()).isEqualTo("Write the report"); // due first
    assertThat(plan.body().toString()).doesNotContain("Someone else's");
    for (var b : blocks) {
      String start = b.path("startsAt").asString();
      assertThat(start.compareTo(monday + "T12:00")).isGreaterThanOrEqualTo(0);
      assertThat(b.path("endsAt").asString().compareTo(monday + "T17:00:01")).isLessThan(0);
    }

    String range = "?from=" + monday + "T00:00:00Z&to=" + monday.plusDays(1) + "T00:00:00Z";
    assertThat(me.get("/api/v1/calendar/events" + range).body().toString()).doesNotContain("Focus:");

    var first = blocks.get(0);
    var accepted = me.post("/api/v1/work/focus-plan/accept", Map.of("blocks", List.of(Map.of("taskId", first.path("taskId").asString(),
        "startsAt", first.path("startsAt").asString(), "endsAt", first.path("endsAt").asString()))));
    assertThat(accepted.status()).isEqualTo(201);
    var feed = me.get("/api/v1/calendar/events" + range).body();
    assertThat(feed.toString()).contains("Focus: FOC-1 Write the report").contains("\"kind\":\"focus\"");

    assertThat(me.post("/api/v1/work/focus-plan/accept", Map.of("blocks", List.of())).status()).isEqualTo(400);
    assertThat(me.post("/api/v1/work/focus-plan", Map.of("from", monday + "T00:00:00Z", "to", monday + "T00:00:00Z")).status()).isEqualTo(400);
  }
}
