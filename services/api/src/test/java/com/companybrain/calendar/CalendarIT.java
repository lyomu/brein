package com.companybrain.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Calendars, events, invitations and recurrence. */
class CalendarIT extends IntegrationTest {
  private static final String FROM = "2026-03-01T00:00:00Z";
  private static final String TO = "2026-04-01T00:00:00Z";

  @Autowired TenantDirectory tenants;
  @Autowired EventReminders reminders;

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

  private static java.util.List<String> titles(tools.jackson.databind.JsonNode list) {
    var out = new java.util.ArrayList<String>();
    list.forEach(e -> out.add(e.path("startsAt").asString().substring(5, 10) + " " + e.path("title").asString()));
    return out;
  }

  @Test
  void oneOccurrenceTheFollowingOnesOrAllCanBeChanged() {
    var ws = signUp("cal-scope");
    var body = event("Stand-up", "2026-03-02T09:00:00Z", "2026-03-02T09:15:00Z");
    body.put("recurrence", Map.of("freq", "weekly", "interval", 1));
    String id = ws.owner().post("/api/v1/calendar/events", body).text("id");

    var one = ws.owner().patch("/api/v1/calendar/events/" + id + "?scope=this&occursAt=2026-03-09T09:00:00Z",
        Map.of("title", "Demo day", "startsAt", "2026-03-09T13:00:00Z", "endsAt", "2026-03-09T14:00:00Z"));
    assertThat(one.status()).isEqualTo(200);
    var list = feed(ws.owner());
    assertThat(titles(list)).containsExactly("03-02 Stand-up", "03-09 Demo day", "03-16 Stand-up", "03-23 Stand-up", "03-30 Stand-up");
    assertThat(list.get(1).path("changed").asBoolean()).isTrue();
    assertThat(list.get(1).path("occursAt").asString()).startsWith("2026-03-09T09:00");

    var later = ws.owner().patch("/api/v1/calendar/events/" + id + "?scope=following&occursAt=2026-03-23T09:00:00Z", Map.of("title", "Sync"));
    assertThat(later.status()).isEqualTo(200);
    list = feed(ws.owner());
    assertThat(titles(list)).containsExactly("03-02 Stand-up", "03-09 Demo day", "03-16 Stand-up", "03-23 Sync", "03-30 Sync");
    String next = list.get(3).path("eventId").asString();
    assertThat(next).isNotEqualTo(id);

    assertThat(ws.owner().delete("/api/v1/calendar/events/" + next + "?scope=this&occursAt=2026-03-30T09:00:00Z").status()).isEqualTo(204);
    assertThat(titles(feed(ws.owner()))).containsExactly("03-02 Stand-up", "03-09 Demo day", "03-16 Stand-up", "03-23 Sync");
    assertThat(ws.owner().delete("/api/v1/calendar/events/" + id + "?scope=all").status()).isEqualTo(204);
    assertThat(titles(feed(ws.owner()))).containsExactly("03-23 Sync");
    assertThat(ws.owner().patch("/api/v1/calendar/events/" + next + "?scope=sideways", Map.of("title", "x")).status()).isEqualTo(400);
  }

  @Test
  void aWeeklySeriesOnChosenDaysEndsAfterItsCountAndKeepsItsZone() {
    var ws = signUp("cal-rules");
    var body = event("Gym", "2026-03-02T17:00:00Z", "2026-03-02T18:00:00Z");
    body.put("timeZone", "Europe/London");
    body.put("recurrence", Map.of("freq", "weekly", "interval", 1, "count", 6, "byDay", List.of("MO", "TH")));
    var made = ws.owner().post("/api/v1/calendar/events", body);
    assertThat(made.status()).isEqualTo(201);
    // Mon 2, Thu 5, Mon 9, Thu 12, Mon 16, Thu 19; London stays on UTC until the 29th.
    assertThat(titles(feed(ws.owner()))).containsExactly("03-02 Gym", "03-05 Gym", "03-09 Gym", "03-12 Gym", "03-16 Gym", "03-19 Gym");
    var detail = ws.owner().get("/api/v1/calendar/events/" + made.text("id")).body();
    assertThat(detail.path("timeZone").asString()).isEqualTo("Europe/London");
    assertThat(detail.path("recurrence").path("byDay").toString()).contains("MO", "TH");

    var bad = event("Bad", "2026-03-02T17:00:00Z", "2026-03-02T18:00:00Z");
    bad.put("timeZone", "Mars/Base");
    assertThat(ws.owner().post("/api/v1/calendar/events", bad).status()).isEqualTo(400);
    var plainLink = event("Call", "2026-03-02T17:00:00Z", "2026-03-02T18:00:00Z");
    plainLink.put("videoUrl", "http://meet.example.com/abc");
    assertThat(ws.owner().post("/api/v1/calendar/events", plainLink).status()).isEqualTo(400);
  }

  @Test
  void remindersGoOutOnceAndNotToPeopleWhoDeclined() {
    var ws = signUp("cal-remind");
    var tenant = tenants.findBySlug(ws.slug()).orElseThrow().id();
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var body = event("Board meeting", "2026-03-10T09:00:00Z", "2026-03-10T10:00:00Z");
    body.put("attendeeIds", List.of(membershipOf(kofi)));
    body.put("reminders", List.of(10));
    String id = ws.owner().post("/api/v1/calendar/events", body).text("id");
    kofi.put("/api/v1/calendar/events/" + id + "/response", Map.of("response", "declined"));

    Instant now = Instant.parse("2026-03-10T08:51:00Z");
    assertThat(TenantContext.callAs(tenant, () -> reminders.run(Instant.parse("2026-03-10T08:40:00Z")))).isZero(); // not yet due
    assertThat(TenantContext.callAs(tenant, () -> reminders.run(now))).isEqualTo(1); // the organiser only
    assertThat(TenantContext.callAs(tenant, () -> reminders.run(now.plusSeconds(60)))).isZero(); // never twice
    assertThat(ws.owner().get("/api/v1/notifications").body().toString()).contains("Board meeting starts in 10 minutes");
    assertThat(kofi.get("/api/v1/notifications").body().toString()).doesNotContain("starts in 10 minutes");
  }

  @Test
  void anOutsideGuestAnswersByLinkAndSeesOnlyTheBasics() throws Exception {
    var ws = signUp("cal-guest");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String email = "guest-" + ws.slug() + "@outside.example.com";
    var body = event("Supplier review", "2027-06-01T09:00:00Z", "2027-06-01T10:00:00Z");
    body.put("description", "Confidential pricing notes");
    body.put("attendeeIds", List.of(membershipOf(kofi)));
    body.put("guests", List.of(Map.of("email", email, "name", "Sam Guest")));
    String id = ws.owner().post("/api/v1/calendar/events", body).text("id");
    var guests = ws.owner().get("/api/v1/calendar/events/" + id).body().path("guests");
    assertThat(guests).hasSize(1);
    assertThat(guests.get(0).path("response").asString()).isEqualTo("pending");

    String token = "test-guest-token-" + ws.slug() + "-abcdefghijklmnop";
    setGuestToken(email, token);
    Browser outsider = browser(ws.host());
    var page = outsider.get("/api/v1/public/events/" + token);
    assertThat(page.status()).isEqualTo(200);
    assertThat(page.body().path("title").asString()).isEqualTo("Supplier review");
    assertThat(page.body().toString()).doesNotContain("Confidential").doesNotContain("kofi");
    assertThat(outsider.post("/api/v1/public/events/" + token, Map.of("response", "accepted")).status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/calendar/events/" + id).body().path("guests").get(0).path("response").asString()).isEqualTo("accepted");
    assertThat(outsider.get("/api/v1/public/events/not-a-real-token-at-all-xyz").status()).isEqualTo(404);

    String pastEmail = "past-" + ws.slug() + "@outside.example.com";
    var past = event("Old review", "2026-03-01T09:00:00Z", "2026-03-01T10:00:00Z");
    past.put("guests", List.of(Map.of("email", pastEmail)));
    assertThat(ws.owner().post("/api/v1/calendar/events", past).status()).isEqualTo(201);
    String pastToken = "test-past-token-" + ws.slug() + "-abcdefghijklmnop";
    setGuestToken(pastEmail, pastToken);
    assertThat(outsider.get("/api/v1/public/events/" + pastToken).status()).isEqualTo(410);
  }

  private void setGuestToken(String email, String token) throws Exception {
    try (var c = ownerConnection(); var st = c.prepareStatement("update event_guests set token_hash = ? where email = ?")) {
      st.setString(1, Tokens.sha256(token));
      st.setString(2, email);
      assertThat(st.executeUpdate()).isEqualTo(1);
    }
  }

  @Test
  void approvedLeaveShowsAsOutOfOfficeAndCountsAsBusy() {
    var ws = signUp("cal-leave");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String ops = "/api/v1/operations";
    ws.owner().post(ops + "/leave/types", Map.of("name", "Annual", "daysPerYear", 20));
    String type = ws.owner().get(ops + "/leave/types").body().get(0).path("id").asString();
    var req = kofi.post(ops + "/leave", Map.of("typeId", type, "from", "2027-03-01", "to", "2027-03-02", "reason", "Family wedding"));
    assertThat(req.status()).isEqualTo(201);
    String range = "?from=2027-03-01T00:00:00Z&to=2027-03-08T00:00:00Z";
    assertThat(kofi.get("/api/v1/calendar/events" + range).body().toString()).doesNotContain("out_of_office"); // not until approved
    ws.owner().post(ops + "/leave/" + req.text("id") + "/decision", Map.of("approve", true));

    var mine = kofi.get("/api/v1/calendar/events" + range).body();
    assertThat(mine.toString()).contains("out_of_office").doesNotContain("Family wedding").doesNotContain("Annual");
    var busy = ws.owner().post("/api/v1/calendar/availability", Map.of("membershipIds", List.of(membershipOf(kofi)),
        "from", "2027-03-01T00:00:00Z", "to", "2027-03-03T00:00:00Z")).body().get(0).path("busy");
    assertThat(busy).isNotEmpty();
    assertThat(busy.get(0).path("startsAt").asString()).startsWith("2027-03-01");
  }

  @Test
  void peopleSaveTheirOwnTimeZoneAndNewEventsUseIt() {
    var ws = signUp("cal-zone");
    assertThat(ws.owner().patch("/api/v1/auth/me", Map.of("timeZone", "Mars/Base")).status()).isEqualTo(400);
    assertThat(ws.owner().patch("/api/v1/auth/me", Map.of("timeZone", "Africa/Nairobi")).status()).isBetween(200, 204);
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("user").path("timeZone").asString()).isEqualTo("Africa/Nairobi");
    String id = ws.owner().post("/api/v1/calendar/events", event("Lunch", "2026-03-10T09:00:00Z", "2026-03-10T10:00:00Z")).text("id");
    assertThat(ws.owner().get("/api/v1/calendar/events/" + id).body().path("timeZone").asString()).isEqualTo("Africa/Nairobi");
  }
}
