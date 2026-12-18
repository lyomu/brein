package com.companybrain.meetings;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Meetings (agenda, notes page, actions to tasks) and the decision register (ADR 0021). */
class MeetingsIT extends IntegrationTest {
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static String event(Browser who, String title, List<String> attendees) {
    var m = new HashMap<String, Object>();
    m.put("title", title);
    m.put("startsAt", "2026-03-10T09:00:00Z");
    m.put("endsAt", "2026-03-10T10:00:00Z");
    m.put("attendeeIds", attendees);
    return who.post("/api/v1/calendar/events", m).text("id");
  }

  @Test
  void aMeetingHasAnAgendaNotesAndActionsThatBecomeTasks() {
    var ws = signUp("meet");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser outsider = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String ev = event(ws.owner(), "Weekly sync", List.of(membershipOf(kofi)));
    var meeting = ws.owner().post("/api/v1/meetings", Map.of("eventId", ev));
    assertThat(meeting.status()).isEqualTo(201);
    String id = meeting.text("id");
    assertThat(ws.owner().post("/api/v1/meetings", Map.of("eventId", ev)).status()).isEqualTo(409);

    var withAgenda = ws.owner().post("/api/v1/meetings/" + id + "/agenda", Map.of("title", "Roadmap", "minutes", 15)).body();
    assertThat(withAgenda.path("agenda")).hasSize(1);
    String item = withAgenda.path("agenda").get(0).path("id").asString();
    assertThat(ws.owner().patch("/api/v1/meetings/agenda/" + item, Map.of("done", true)).body().path("agenda").get(0).path("done").asBoolean()).isTrue();

    // the invited attendee sees the meeting but can't change it; the uninvited person can't see the event
    assertThat(kofi.get("/api/v1/meetings/by-event/" + ev).status()).isEqualTo(200);
    assertThat(kofi.post("/api/v1/meetings/" + id + "/agenda", Map.of("title", "Sneaky")).status()).isEqualTo(403);
    assertThat(outsider.get("/api/v1/meetings/by-event/" + ev).status()).isEqualTo(404);

    // notes are a wiki page the attendee can open and the outsider cannot
    var notes = ws.owner().post("/api/v1/meetings/" + id + "/notes", Map.of()).body();
    String page = notes.path("notesPageId").asString();
    assertThat(page).isNotBlank();
    assertThat(ws.owner().post("/api/v1/meetings/" + id + "/notes", Map.of()).body().path("notesPageId").asString()).isEqualTo(page);
    assertThat(kofi.get("/api/v1/wiki/pages/" + page).status()).isEqualTo(200);
    assertThat(outsider.get("/api/v1/wiki/pages/" + page).status()).isIn(403, 404);

    // an action item becomes a task, once
    String project = ws.owner().post("/api/v1/work/projects", Map.of("key", "MTG", "name", "Meetings")).text("id");
    var acted = ws.owner().post("/api/v1/meetings/" + id + "/actions", Map.of("title", "Send the recap", "assigneeId", membershipOf(ws.owner()), "dueDate", "2026-03-12")).body();
    String action = acted.path("actions").get(0).path("id").asString();
    var done = ws.owner().post("/api/v1/meetings/actions/" + action + "/task", Map.of("projectId", project)).body();
    assertThat(done.path("actions").get(0).path("taskKey").asString()).isEqualTo("MTG-1");
    assertThat(ws.owner().post("/api/v1/meetings/actions/" + action + "/task", Map.of("projectId", project)).status()).isEqualTo(409);
    var tasks = ws.owner().get("/api/v1/work/projects/" + project + "/tasks").body();
    assertThat(tasks.get(0).path("title").asString()).isEqualTo("Send the recap");
    assertThat(tasks.get(0).path("dueDate").asString()).isEqualTo("2026-03-12");
  }

  @Test
  void aDecisionRecordsWhyAndTheWorkThatFollowed() {
    var ws = signUp("decide");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    String project = ws.owner().post("/api/v1/work/projects", Map.of("key", "DEC", "name", "Decisions")).text("id");
    String task = ws.owner().post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", "Migrate billing")).text("id");
    var made = ws.owner().post("/api/v1/meetings/decisions", Map.of("title", "Move billing to the new provider", "rationale", "Cheaper and faster", "taskIds", List.of(task)));
    assertThat(made.status()).isEqualTo(201);
    assertThat(made.body().path("followedBy").get(0).path("key").asString()).isEqualTo("DEC-1");
    String id = made.text("id");
    assertThat(kofi.get("/api/v1/meetings/decisions?q=billing").body()).hasSize(1);
    assertThat(kofi.patch("/api/v1/meetings/decisions/" + id, Map.of("title", "Changed")).status()).isEqualTo(403);
    assertThat(guest.get("/api/v1/meetings/decisions").body()).isEmpty();
    assertThat(guest.get("/api/v1/meetings/decisions/" + id).status()).isEqualTo(404);
    // superseding marks the old one
    var next = ws.owner().post("/api/v1/meetings/decisions", Map.of("title", "Stay with the old provider", "supersedes", id));
    assertThat(next.status()).isEqualTo(201);
    assertThat(ws.owner().get("/api/v1/meetings/decisions/" + id).body().path("status").asString()).isEqualTo("superseded");
  }

  @Test
  void aDecisionFromAPrivateMeetingStaysPrivateAndHidesTasksYouCantOpen() {
    var ws = signUp("decide-priv");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String ev = event(ws.owner(), "Board only", List.of());
    String meeting = ws.owner().post("/api/v1/meetings", Map.of("eventId", ev)).text("id");
    var d = ws.owner().post("/api/v1/meetings/decisions", Map.of("title", "Close the office", "meetingId", meeting));
    assertThat(d.status()).isEqualTo(201);
    assertThat(kofi.get("/api/v1/meetings/decisions/" + d.text("id")).status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/meetings/decisions").body()).isEmpty();
    // a public decision linking a private task shows kofi a count, not the task
    String secret = ws.owner().post("/api/v1/work/projects", Map.of("key", "PVT", "name", "Private")).text("id");
    ws.owner().put("/api/v1/work/projects/" + secret + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    String task = ws.owner().post("/api/v1/work/projects/" + secret + "/tasks", Map.of("title", "Secret work")).text("id");
    String pub = ws.owner().post("/api/v1/meetings/decisions", Map.of("title", "Open decision", "taskIds", List.of(task))).text("id");
    var seen = kofi.get("/api/v1/meetings/decisions/" + pub).body();
    assertThat(seen.path("followedBy")).isEmpty();
    assertThat(seen.path("hiddenTaskCount").asInt()).isEqualTo(1);
  }
}
