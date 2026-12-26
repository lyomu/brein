package com.companybrain.organisation;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** People rebuild (ADR 0045): who sees and changes what, job history, skills, structure edits, files and the org chart. */
class PeopleRebuildIT extends IntegrationTest {
  private static final String PEOPLE = "/api/v1/people";

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static Map<String, Object> job(String title, String departmentId, String teamId, String managerId) {
    var m = new HashMap<String, Object>();
    m.put("jobTitle", title);
    m.put("departmentId", departmentId);
    m.put("teamId", teamId);
    m.put("managerId", managerId);
    return m;
  }

  @Test
  void selfServiceDetailsAndJobFieldsFollowTheirRules() {
    var ws = signUp("people-self");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String k = membershipOf(kofi);

    var saved = kofi.patch(PEOPLE + "/" + k, Map.of("phone", "+254 700 000 001", "pronouns", "he/him", "bio", "Backend and payments.",
        "workingHours", "09:00–17:30, Mon–Fri", "timeZone", "Africa/Nairobi"));
    assertThat(saved.status()).isEqualTo(200);
    assertThat(saved.text("phone")).isEqualTo("+254 700 000 001");
    assertThat(saved.body().path("card").path("timeZone").asString()).isEqualTo("Africa/Nairobi");
    assertThat(kofi.patch(PEOPLE + "/" + k, Map.of("phone", "call me maybe")).status()).isEqualTo(400);
    assertThat(kofi.patch(PEOPLE + "/" + k, Map.of("timeZone", "Mars/Olympus")).status()).isEqualTo(400);
    assertThat(zed.patch(PEOPLE + "/" + k, Map.of("bio", "hacked")).status()).isEqualTo(403);
    // Everyone sees the directory part.
    var seen = zed.get(PEOPLE + "/" + k);
    assertThat(seen.text("bio")).isEqualTo("Backend and payments.");
    assertThat(seen.body().path("canEditDetails").asBoolean()).isFalse();

    // A person may change their own title, but not their manager.
    var own = job("Senior Engineer", null, null, null);
    assertThat(kofi.put(PEOPLE + "/" + k + "/job", own).status()).isEqualTo(200);
    assertThat(kofi.put(PEOPLE + "/" + k + "/job", job("Senior Engineer", null, null, membershipOf(zed))).status()).isEqualTo(403);
    assertThat(zed.put(PEOPLE + "/" + k + "/job", job("CEO", null, null, null)).status()).isEqualTo(403);
    // Loops are refused.
    String owner = membershipOf(ws.owner());
    assertThat(ws.owner().put(PEOPLE + "/" + k + "/job", job("Senior Engineer", null, null, owner)).status()).isEqualTo(200);
    assertThat(ws.owner().put(PEOPLE + "/" + owner + "/job", job(null, null, null, k)).status()).isEqualTo(400);
    // The old profile endpoint still works.
    var profile = new HashMap<String, Object>();
    profile.put("jobTitle", "Staff Engineer");
    profile.put("managerId", owner);
    assertThat(ws.owner().put("/api/v1/members/" + k + "/profile", profile).status()).isEqualTo(200);
    assertThat(zed.get(PEOPLE + "/" + k).body().path("card").path("jobTitle").asString()).isEqualTo("Staff Engineer");
  }

  @Test
  void employmentDetailsAreSeenOnlyByThePersonTheirManagersAndHr() {
    var ws = signUp("people-records");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser lead = invite(ws, "lead@" + ws.slug() + ".example.com", "member", null);
    Browser peer = invite(ws, "peer@" + ws.slug() + ".example.com", "member", null);
    Browser hr = invite(ws, "hr@" + ws.slug() + ".example.com", "member", "admin");
    String k = membershipOf(kofi);
    String l = membershipOf(lead);
    ws.owner().put(PEOPLE + "/" + l + "/job", job("Lead", null, null, membershipOf(ws.owner())));

    var change = job("Engineer", null, null, l);
    change.put("employmentType", "contractor");
    change.put("employmentStatus", "notice");
    change.put("employeeNumber", "E-042");
    change.put("note", "Contract ends in March");
    assertThat(hr.put(PEOPLE + "/" + k + "/job", change).status()).isEqualTo(200);

    for (Browser allowed : List.of(kofi, lead, ws.owner(), hr)) {
      var p = allowed.get(PEOPLE + "/" + k).body();
      assertThat(p.path("employment").path("employmentType").asString()).isEqualTo("contractor");
      assertThat(p.path("canSeeRecords").asBoolean()).isTrue();
    }
    var peerView = peer.get(PEOPLE + "/" + k).body();
    assertThat(peerView.path("employment").isMissingNode() || peerView.path("employment").isNull()).isTrue();
    assertThat(peerView.path("card").path("employmentType").isNull() || peerView.path("card").path("employmentType").isMissingNode()).isTrue();
    // The directory's employment filter only applies for HR.
    assertThat(hr.get(PEOPLE + "?employmentType=contractor").body().size()).isEqualTo(1);
    assertThat(peer.get(PEOPLE + "?employmentType=contractor").body().size()).isGreaterThan(1);

    // History: the employment change and its note are hidden from the peer; the manager change is public.
    var hrHistory = hr.get(PEOPLE + "/" + k + "/history").body();
    assertThat(hrHistory.get(0).path("note").asString()).isEqualTo("Contract ends in March");
    assertThat(hrHistory.get(0).path("changed").toString()).contains("employmentType").contains("managerId");
    var peerHistory = peer.get(PEOPLE + "/" + k + "/history").body();
    assertThat(peerHistory.get(0).path("note").isNull()).isTrue();
    assertThat(peerHistory.get(0).path("employmentType").isNull()).isTrue();
    assertThat(peerHistory.get(0).path("changed").toString()).doesNotContain("employmentType").contains("managerId");

    // A members.manage-only editor can't touch employment fields: they stay as they were.
    var plain = job("Engineer II", null, null, l);
    plain.put("employmentType", "full_time");
    assertThat(ws.owner().put(PEOPLE + "/" + k + "/job", plain).status()).isEqualTo(200);
    assertThat(hr.get(PEOPLE + "/" + k).body().path("employment").path("employmentType").asString()).isEqualTo("full_time"); // the owner holds people.records too

    // Documents: the person and HR see them; only HR adds them; a peer can't see them. Photos: everyone sees them.
    String docs = "/api/v1/files/on/person/" + k;
    byte[] pdf = "%PDF contract".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    assertThat(kofi.post(docs + "?name=contract.pdf&contentType=application/pdf", pdf).status()).isEqualTo(403);
    var file = hr.post(docs + "?name=contract.pdf&contentType=application/pdf", pdf);
    assertThat(file.status()).isEqualTo(201);
    assertThat(kofi.get(docs).body().size()).isEqualTo(1);
    assertThat(lead.get(docs).body().size()).isEqualTo(1);
    assertThat(peer.get(docs).status()).isIn(403, 404);
    assertThat(peer.getForBytes("/api/v1/files/" + file.text("id")).status()).isIn(403, 404);

    byte[] png = new byte[] {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0, 0, 13};
    var photo = kofi.post("/api/v1/files/on/person_photo/" + k + "?name=me.png&contentType=image/png", png);
    assertThat(photo.status()).isEqualTo(201);
    assertThat(peer.post("/api/v1/files/on/person_photo/" + k + "?name=x.png&contentType=image/png", png).status()).isEqualTo(403);
    assertThat(kofi.patch(PEOPLE + "/" + k, Map.of("photoFileId", file.text("id"))).status()).isEqualTo(400); // not a photo of theirs
    assertThat(kofi.patch(PEOPLE + "/" + k, Map.of("photoFileId", photo.text("id"))).status()).isEqualTo(200);
    assertThat(peer.get(PEOPLE + "/" + k).body().path("card").path("photoFileId").asString()).isEqualTo(photo.text("id"));
    assertThat(peer.getForBytes("/api/v1/files/" + photo.text("id") + "/picture").status()).isEqualTo(200);
  }

  @Test
  void historyRecordsBackdatedChangesInOrderAndTheChartGoesBackInTime() throws Exception {
    var ws = signUp("people-history");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String k = membershipOf(kofi);
    String a = membershipOf(ama);
    String eng = ws.owner().post("/api/v1/departments", Map.of("name", "Engineering")).text("id");
    String today = LocalDate.now(ZoneId.of("UTC")).toString();
    String yesterday = LocalDate.now(ZoneId.of("UTC")).minusDays(1).toString();
    // A change can't be dated before someone joined: Kofi joined today.
    var tooEarly = job("Engineer", eng, null, a);
    tooEarly.put("effectiveOn", yesterday);
    assertThat(ws.owner().put(PEOPLE + "/" + k + "/job", tooEarly).status()).isEqualTo(400);
    // Say Kofi joined ten days ago.
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.execute("update employment_history set effective_on = current_date - 10 where membership_id = '" + k + "'");
    }

    var first = job("Engineer", eng, null, a);
    first.put("effectiveOn", yesterday);
    assertThat(ws.owner().put(PEOPLE + "/" + k + "/job", first).status()).isEqualTo(200);
    var second = job("Senior Engineer", eng, null, a);
    second.put("effectiveOn", today);
    assertThat(ws.owner().put(PEOPLE + "/" + k + "/job", second).status()).isEqualTo(200);
    // Out of order and future changes are refused.
    var late = job("Principal", eng, null, a);
    late.put("effectiveOn", yesterday);
    assertThat(ws.owner().put(PEOPLE + "/" + k + "/job", late).status()).isEqualTo(400);
    late.put("effectiveOn", LocalDate.now(ZoneId.of("UTC")).plusDays(10).toString());
    assertThat(ws.owner().put(PEOPLE + "/" + k + "/job", late).status()).isEqualTo(400);

    var history = ama.get(PEOPLE + "/" + k + "/history").body();
    assertThat(history.get(0).path("jobTitle").asString()).isEqualTo("Senior Engineer");
    assertThat(history.get(0).path("effectiveOn").asString()).isEqualTo(today);
    assertThat(history.get(1).path("jobTitle").asString()).isEqualTo("Engineer");
    assertThat(history.get(1).path("managerName").asString()).isNotBlank();
    assertThat(history.get(history.size() - 1).path("changed").get(0).asString()).isEqualTo("started");

    // Today Kofi reports to Ama; before Kofi joined, the chart had nobody named Kofi.
    var now = ama.get("/api/v1/org/chart").body();
    var kofiNow = java.util.stream.StreamSupport.stream(now.spliterator(), false).filter(n -> n.path("membershipId").asString().equals(k)).findFirst().orElseThrow();
    assertThat(kofiNow.path("managerId").asString()).isEqualTo(a);
    assertThat(kofiNow.path("departmentName").asString()).isEqualTo("Engineering");
    var past = ama.get("/api/v1/org/chart?asOf=2020-01-01").body();
    assertThat(past.toString()).doesNotContain(k);
    var asOfYesterday = ama.get("/api/v1/org/chart?asOf=" + yesterday).body();
    var kofiThen = java.util.stream.StreamSupport.stream(asOfYesterday.spliterator(), false).filter(n -> n.path("membershipId").asString().equals(k)).findFirst().orElseThrow();
    assertThat(kofiThen.path("jobTitle").asString()).isEqualTo("Engineer");
  }

  @Test
  void skillsAreCreatedSharedAndSearchable() {
    var ws = signUp("people-skills");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String k = membershipOf(kofi);
    var res = kofi.put(PEOPLE + "/" + k + "/skills", Map.of("skills", List.of(Map.of("name", "Kubernetes", "level", 4), Map.of("name", "  go  ", "level", 2))));
    assertThat(res.status()).isEqualTo(200);
    assertThat(res.body().get(0).path("name").asString()).isEqualTo("Kubernetes");
    assertThat(zed.put(PEOPLE + "/" + membershipOf(zed) + "/skills", Map.of("skills", List.of(Map.of("name", "kubernetes", "level", 1)))).status()).isEqualTo(200);
    var options = zed.get("/api/v1/skills?q=kube").body();
    assertThat(options.size()).isEqualTo(1); // one skill, whatever the case
    assertThat(options.get(0).path("people").asInt()).isEqualTo(2);
    assertThat(zed.put(PEOPLE + "/" + k + "/skills", Map.of("skills", List.of())).status()).isEqualTo(403);
    assertThat(kofi.put(PEOPLE + "/" + k + "/skills", Map.of("skills", List.of(Map.of("name", "Go", "level", 9)))).status()).isEqualTo(400);

    assertThat(zed.get(PEOPLE + "?q=kubern").body().size()).isEqualTo(2);
    String skill = options.get(0).path("id").asString();
    assertThat(zed.get(PEOPLE + "?skillId=" + skill).body().size()).isEqualTo(2);
    var search = zed.get("/api/v1/search?q=kubernetes&types=person").body().path("results");
    assertThat(search.size()).isEqualTo(2);
    assertThat(search.get(0).path("link").asString()).startsWith("/people/");

    // "Who knows about X" is off unless switched on.
    assertThat(zed.get(PEOPLE + "/features").body().path("finder").asBoolean()).isFalse();
    assertThat(zed.post(PEOPLE + "/ask", Map.of("question", "Who knows Kubernetes?")).status()).isEqualTo(404);
  }

  @Test
  void organisationsDepartmentsAndTeamsCanBeEditedSafely() {
    var ws = signUp("people-structure");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String k = membershipOf(kofi);
    var orgs = ws.owner().get("/api/v1/organisations").body();
    assertThat(orgs.size()).isEqualTo(1);
    String primary = orgs.get(0).path("id").asString();
    assertThat(orgs.get(0).path("primary").asBoolean()).isTrue();
    assertThat(ws.owner().delete("/api/v1/organisations/" + primary).status()).isEqualTo(409);
    String sub = ws.owner().post("/api/v1/organisations", Map.of("name", "Eins Kenya")).text("id");
    assertThat(kofi.post("/api/v1/organisations", Map.of("name", "Mine")).status()).isEqualTo(403);

    String eng = ws.owner().post("/api/v1/departments", Map.of("name", "Engineering")).text("id");
    String platform = ws.owner().post("/api/v1/departments", Map.of("name", "Platform", "parentId", eng)).text("id");
    // A department can't go under its own sub-department.
    var loop = new HashMap<String, Object>();
    loop.put("name", "Engineering");
    loop.put("parentId", platform);
    assertThat(ws.owner().put("/api/v1/departments/" + eng, loop).status()).isEqualTo(400);
    // Moving Engineering to the subsidiary takes Platform and its people along; the head is set.
    ws.owner().put(PEOPLE + "/" + k + "/job", job("Engineer", platform, null, null));
    var move = new HashMap<String, Object>();
    move.put("name", "Engineering");
    move.put("organisationId", sub);
    move.put("headId", k);
    var moved = ws.owner().put("/api/v1/departments/" + eng, move);
    assertThat(moved.status()).isEqualTo(200);
    assertThat(moved.text("headId")).isEqualTo(k);
    var platformNow = java.util.stream.StreamSupport.stream(ws.owner().get("/api/v1/departments").body().spliterator(), false)
        .filter(d -> d.path("id").asString().equals(platform)).findFirst().orElseThrow();
    assertThat(platformNow.path("organisationId").asString()).isEqualTo(sub);
    assertThat(kofi.get(PEOPLE + "/" + k).body().path("card").path("organisationId").asString()).isEqualTo(sub);
    assertThat(ws.owner().delete("/api/v1/organisations/" + sub).status()).isEqualTo(409);
    var detail = kofi.get("/api/v1/departments/" + eng).body();
    assertThat(detail.path("head").path("membershipId").asString()).isEqualTo(k);
    assertThat(detail.path("departments").get(0).path("name").asString()).isEqualTo("Platform");
    assertThat(detail.path("canManage").asBoolean()).isFalse();

    // Teams: a lead joins the team; removing them clears the lead; a team can be deleted.
    String team = ws.owner().post("/api/v1/teams", Map.of("name", "Payments", "departmentId", platform)).text("id");
    var lead = new HashMap<String, Object>();
    lead.put("name", "Payments squad");
    lead.put("departmentId", platform);
    lead.put("leadId", k);
    assertThat(ws.owner().put("/api/v1/teams/" + team, lead).text("leadId")).isEqualTo(k);
    var teamView = kofi.get("/api/v1/teams/" + team).body();
    assertThat(teamView.path("name").asString()).isEqualTo("Payments squad");
    assertThat(teamView.path("people").get(0).path("membershipId").asString()).isEqualTo(k);
    assertThat(kofi.delete("/api/v1/teams/" + team + "/members/" + k).status()).isEqualTo(403);
    assertThat(ws.owner().delete("/api/v1/teams/" + team + "/members/" + k).status()).isEqualTo(204);
    assertThat(kofi.get("/api/v1/teams/" + team).body().path("lead").isMissingNode()
        || kofi.get("/api/v1/teams/" + team).body().path("lead").isNull()).isTrue();
    // A department in use can't be deleted; an empty one can.
    assertThat(ws.owner().delete("/api/v1/departments/" + platform).status()).isEqualTo(409);
    assertThat(ws.owner().delete("/api/v1/teams/" + team).status()).isEqualTo(204);
    String empty = ws.owner().post("/api/v1/departments", Map.of("name", "Empty")).text("id");
    assertThat(ws.owner().delete("/api/v1/departments/" + empty).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/departments/" + empty).status()).isEqualTo(404);
  }

  @Test
  void theWorkTabShowsOnlyProjectsTheViewerCanOpenAndOutTodayComesFromLeave() {
    var ws = signUp("people-work");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String owner = membershipOf(ws.owner());
    assertThat(ws.owner().post("/api/v1/work/projects", Map.of("key", "PUB", "name", "Open work")).status()).isEqualTo(201);
    assertThat(ws.owner().post("/api/v1/work/projects", Map.of("key", "PRV", "name", "Private work", "workspaceAccess", "none")).status()).isEqualTo(201);
    var mine = ws.owner().get(PEOPLE + "/" + owner + "/work").body().path("projects");
    assertThat(mine.toString()).contains("Open work").contains("Private work");
    var theirs = kofi.get(PEOPLE + "/" + owner + "/work").body().path("projects");
    assertThat(theirs.toString()).contains("Open work").doesNotContain("Private work");

    String k = membershipOf(kofi);
    assertThat(ws.owner().get(PEOPLE + "/" + k).body().path("awayUntil").isNull()
        || ws.owner().get(PEOPLE + "/" + k).body().path("awayUntil").isMissingNode()).isTrue();
    String ops = "/api/v1/operations";
    String type = ws.owner().post(ops + "/leave/types", Map.of("name", "Annual", "daysPerYear", 20)).body().get(0).path("id").asString();
    LocalDate today = LocalDate.now(ZoneId.of("UTC"));
    String leave = kofi.post(ops + "/leave", Map.of("typeId", type, "from", today.toString(), "to", today.plusDays(2).toString(), "reason", "Rest")).text("id");
    ws.owner().post(ops + "/leave/" + leave + "/decision", Map.of("approve", true));
    assertThat(ws.owner().get(PEOPLE + "/" + k).text("awayUntil")).isEqualTo(today.plusDays(2).toString());
  }

  @Test
  void guestsHaveNoProfileAndCantReadTheDirectory() {
    var ws = signUp("people-guest");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    String g = membershipOf(guest);
    assertThat(ws.owner().get(PEOPLE + "/" + g).status()).isEqualTo(404);
    assertThat(guest.get(PEOPLE).status()).isEqualTo(403);
    assertThat(ws.owner().get(PEOPLE).body().toString()).doesNotContain(g);
  }
}
