package com.companybrain.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Calendars, events, invitations and recurrence. */
class CalendarIT extends IntegrationTest {
  private static final String FROM = "2026-03-01T00:00:00Z";
  private static final String TO = "2026-04-01T00:00:00Z";

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static Map<String, Object> event(String title, String start, String end) {
    var m = new HashMap<String, Object>();
    m.put("title", title);
    m.put("startsAt", start);
    m.put("endsAt", end);
    return m;
  }

  private static tools.jackson.databind.JsonNode feed(Browser who) {
    return who.get("/api/v1/calendar/events?from=" + FROM + "&to=" + TO).body();
  }

  @Test
  void everyoneGetsAPersonalCalendarAndTheCompanyOne() {
    var ws = signUp("cal-list");
    var list = ws.owner().get("/api/v1/calendar/calendars").body();
    assertThat(list.get(0).path("kind").asString()).isEqualTo("personal");
    assertThat(list.get(0).path("canEdit").asBoolean()).isTrue();
    assertThat(list.get(1).path("kind").asString()).isEqualTo("organisation");
    assertThat(list.get(1).path("canEdit").asBoolean()).isTrue(); // the owner manages the organisation
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var kofis = kofi.get("/api/v1/calendar/calendars").body();
    assertThat(kofis.get(1).path("canEdit").asBoolean()).isFalse();
  }

  @Test
  void aPersonalEventIsPrivateUntilSomeoneIsInvited() {
    var ws = signUp("cal-private");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var made = ws.owner().post("/api/v1/calendar/events", event("Salary review", "2026-03-10T09:00:00Z", "2026-03-10T10:00:00Z"));
    assertThat(made.status()).isEqualTo(201);
    String id = made.text("id");
    assertThat(feed(ws.owner())).hasSize(1);
    assertThat(feed(kofi)).isEmpty();
    assertThat(kofi.get("/api/v1/calendar/events/" + id).status()).isEqualTo(404);

    var invite = event("Salary review", "2026-03-10T09:00:00Z", "2026-03-10T10:00:00Z");
    invite.put("attendeeIds", List.of(membershipOf(kofi)));
    assertThat(ws.owner().patch("/api/v1/calendar/events/" + id, invite).status()).isEqualTo(200);
    assertThat(feed(kofi)).hasSize(1);
    assertThat(feed(kofi).get(0).path("myResponse").asString()).isEqualTo("pending");
    assertThat(kofi.get("/api/v1/calendar/events/" + id).body().path("attendees")).hasSize(2);

    var answered = kofi.put("/api/v1/calendar/events/" + id + "/response", Map.of("response", "declined"));
    assertThat(answered.status()).isEqualTo(200);
    assertThat(answered.body().path("myResponse").asString()).isEqualTo("declined");
    assertThat(kofi.patch("/api/v1/calendar/events/" + id, Map.of("title", "x")).status()).isEqualTo(403);
    assertThat(ws.owner().put("/api/v1/calendar/events/" + id + "/response", Map.of("response", "bogus")).status()).isEqualTo(400);
  }

  @Test
  void invitingSomeoneNotifiesThem() {
    var ws = signUp("cal-notify");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var body = event("Kick-off", "2026-03-12T14:00:00Z", "2026-03-12T15:00:00Z");
    body.put("attendeeIds", List.of(membershipOf(kofi)));
    assertThat(ws.owner().post("/api/v1/calendar/events", body).status()).isEqualTo(201);
    var inbox = kofi.get("/api/v1/notifications").body();
    assertThat(inbox.toString()).contains("event.invited");
  }

  @Test
  void aWeeklyEventExpandsAndOneOccurrenceCanBeSkipped() {
    var ws = signUp("cal-repeat");
    var body = event("Stand-up", "2026-03-02T09:00:00Z", "2026-03-02T09:15:00Z");
    body.put("recurrence", Map.of("freq", "weekly", "interval", 1));
    String id = ws.owner().post("/api/v1/calendar/events", body).text("id");
    var list = feed(ws.owner());
    assertThat(list).hasSize(5); // 2, 9, 16, 23 and 30 March
    assertThat(list.get(0).path("recurring").asBoolean()).isTrue();

    assertThat(ws.owner().post("/api/v1/calendar/events/" + id + "/skip", Map.of("occursAt", "2026-03-09T09:00:00Z")).status()).isEqualTo(204);
    assertThat(feed(ws.owner())).hasSize(4);
    assertThat(ws.owner().post("/api/v1/calendar/events", event("Once", "2026-03-20T09:00:00Z", "2026-03-20T10:00:00Z")).status()).isEqualTo(201);
    String once = feed(ws.owner()).toString();
    assertThat(once).contains("Once");
  }

  @Test
  void allDayEventsCoverWholeDaysAndBadTimesAreRefused() {
    var ws = signUp("cal-allday");
    var body = event("Offsite", "2026-03-10T15:30:00Z", "2026-03-11T08:00:00Z");
    body.put("allDay", true);
    var made = ws.owner().post("/api/v1/calendar/events", body);
    assertThat(made.status()).isEqualTo(201);
    assertThat(made.body().path("startsAt").asString()).startsWith("2026-03-10T00:00:00");
    assertThat(made.body().path("endsAt").asString()).startsWith("2026-03-11T00:00:00");
    assertThat(ws.owner().post("/api/v1/calendar/events", event("Backwards", "2026-03-10T10:00:00Z", "2026-03-10T09:00:00Z")).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/calendar/events", event("", "2026-03-10T10:00:00Z", "2026-03-10T11:00:00Z")).status()).isEqualTo(400);
    assertThat(ws.owner().get("/api/v1/calendar/events?from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z").status()).isEqualTo(400);
  }

  @Test
  void sharedCalendarsFollowTheirOwnRules() {
    var ws = signUp("cal-shared");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String company = ws.owner().get("/api/v1/calendar/calendars").body().get(1).path("id").asString();

    var holiday = event("Public holiday", "2026-03-20T00:00:00Z", "2026-03-21T00:00:00Z");
    holiday.put("calendarId", company);
    holiday.put("allDay", true);
    assertThat(kofi.post("/api/v1/calendar/events", holiday).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/calendar/events", holiday).status()).isEqualTo(201);
    assertThat(feed(kofi)).hasSize(1); // everyone sees the company calendar

    var dept = ws.owner().post("/api/v1/departments", Map.of("name", "Design")).text("id");
    assertThat(kofi.post("/api/v1/calendar/calendars", Map.of("kind", "department", "departmentId", dept)).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/calendar/calendars", Map.of("kind", "department", "departmentId", dept)).status()).isEqualTo(201);
    assertThat(ws.owner().post("/api/v1/calendar/calendars", Map.of("kind", "department", "departmentId", dept)).status()).isEqualTo(409);
  }
}
