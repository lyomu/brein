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

  @Test
  void colleaguesSeeBusyTimeWithoutTitlesAndGetFreeSuggestions() {
    var ws = signUp("cal-free");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String amara = membershipOf(ws.owner());
    String kofiId = membershipOf(kofi);
    kofi.post("/api/v1/calendar/events", event("Interview", "2026-03-09T09:00:00Z", "2026-03-09T10:30:00Z"));
    var declined = kofi.post("/api/v1/calendar/events", event("Declined thing", "2026-03-09T11:00:00Z", "2026-03-09T12:00:00Z"));
    assertThat(declined.status()).isEqualTo(201);
    kofi.put("/api/v1/calendar/events/" + declined.text("id") + "/response", Map.of("response", "declined"));

    var ask = Map.of("membershipIds", List.of(kofiId), "from", "2026-03-09T00:00:00Z", "to", "2026-03-10T00:00:00Z");
    var busy = ws.owner().post("/api/v1/calendar/availability", ask);
    assertThat(busy.status()).isEqualTo(200);
    var blocks = busy.body().get(0).path("busy");
    assertThat(blocks).hasSize(1); // the declined event doesn't count
    assertThat(blocks.get(0).path("startsAt").asString()).startsWith("2026-03-09T09:00");
    assertThat(busy.body().toString()).doesNotContain("Interview"); // times only, never titles

    // 60 minutes together on Monday 9 March, working hours 9 to 12 UTC: Kofi is busy until 10:30.
    var slots = ws.owner().post("/api/v1/calendar/suggestions", Map.of("membershipIds", List.of(kofiId, amara), "durationMinutes", 60,
        "from", "2026-03-09T00:00:00Z", "to", "2026-03-10T00:00:00Z", "dayStartHour", 9, "dayEndHour", 12, "offsetMinutes", 0));
    assertThat(slots.status()).isEqualTo(200);
    assertThat(slots.body().get(0).path("startsAt").asString()).startsWith("2026-03-09T10:30");

    // Moving Kofi's own interview shouldn't count against him.
    String interview = feed(kofi).get(0).path("eventId").asString();
    var ignoring = ws.owner().post("/api/v1/calendar/availability", Map.of("membershipIds", List.of(kofiId), "from", "2026-03-09T00:00:00Z",
        "to", "2026-03-10T00:00:00Z", "ignoreEventId", interview));
    assertThat(ignoring.body().get(0).path("busy")).isEmpty();
    assertThat(ws.owner().post("/api/v1/calendar/suggestions", Map.of("membershipIds", List.of(kofiId), "durationMinutes", 5,
        "from", "2026-03-09T00:00:00Z", "to", "2026-03-10T00:00:00Z", "dayStartHour", 9, "dayEndHour", 12, "offsetMinutes", 0)).status()).isEqualTo(400);
  }

  @Test
  void aRoomCannotBeBookedTwiceAtTheSameTime() {
    var ws = signUp("cal-rooms");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post("/api/v1/calendar/rooms", Map.of("name", "Nope")).status()).isEqualTo(403);
    var made = ws.owner().post("/api/v1/calendar/rooms", Map.of("name", "Room 2", "capacity", 8));
    assertThat(made.status()).isEqualTo(201);
    String room = made.text("id");
    assertThat(ws.owner().post("/api/v1/calendar/rooms", Map.of("name", "room 2")).status()).isEqualTo(409);
    assertThat(kofi.get("/api/v1/calendar/rooms").body()).hasSize(1);

    var first = event("Planning", "2026-03-10T09:00:00Z", "2026-03-10T10:00:00Z");
    first.put("roomId", room);
    var booked = ws.owner().post("/api/v1/calendar/events", first);
    assertThat(booked.status()).isEqualTo(201);
    assertThat(booked.body().path("roomName").asString()).isEqualTo("Room 2");

    var clash = event("Interview", "2026-03-10T09:30:00Z", "2026-03-10T10:30:00Z");
    clash.put("roomId", room);
    var refused = kofi.post("/api/v1/calendar/events", clash);
    assertThat(refused.status()).isEqualTo(409);
    assertThat(refused.body().path("code").asString()).isEqualTo("room_booked");
    assertThat(refused.body().path("detail").asString()).contains("Amara Okafor").doesNotContain("Planning");

    var after = event("Interview", "2026-03-10T10:00:00Z", "2026-03-10T11:00:00Z"); // starts when the other ends
    after.put("roomId", room);
    assertThat(kofi.post("/api/v1/calendar/events", after).status()).isEqualTo(201);

    var list = kofi.get("/api/v1/calendar/bookings?from=" + FROM + "&to=" + TO).body();
    assertThat(list).hasSize(2);
    assertThat(list.toString()).doesNotContain("Planning");
  }

  @Test
  void aRepeatingBookingBlocksLaterDatesAndCanBeMovedIntoFreeTime() {
    var ws = signUp("cal-room-repeat");
    String room = ws.owner().post("/api/v1/calendar/rooms", Map.of("name", "Board room")).text("id");
    var weekly = event("Stand-up", "2026-03-02T09:00:00Z", "2026-03-02T09:30:00Z");
    weekly.put("roomId", room);
    weekly.put("recurrence", Map.of("freq", "weekly", "interval", 1));
    String id = ws.owner().post("/api/v1/calendar/events", weekly).text("id");

    var third = event("One-off", "2026-03-16T09:15:00Z", "2026-03-16T09:45:00Z"); // lands on the third Monday
    third.put("roomId", room);
    assertThat(ws.owner().post("/api/v1/calendar/events", third).status()).isEqualTo(409);

    // Moving the series onto itself is fine: it ignores its own booking.
    assertThat(ws.owner().patch("/api/v1/calendar/events/" + id, Map.of("startsAt", "2026-03-02T10:00:00Z", "endsAt", "2026-03-02T10:30:00Z")).status()).isEqualTo(200);
    // Taking the room away frees it.
    assertThat(ws.owner().patch("/api/v1/calendar/events/" + id, Map.of("clearRoom", true)).status()).isEqualTo(200);
    assertThat(ws.owner().post("/api/v1/calendar/events", third).status()).isEqualTo(201);
  }
}
