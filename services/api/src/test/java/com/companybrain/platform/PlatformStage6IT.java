package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.companybrain.shared.Mailer;
import com.companybrain.storage.ObjectStore;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * ADR 0045, platform admin stage 6: repairs a workspace lets support make, each kept with before and after; break-glass access that
 * needs a second Owner, lasts an hour and is told to the workspace when it ends; and the public status page.
 */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=stage6-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false",
    "cb.platform.limit-warnings=false",
    "cb.platform.staff-alerts=false",
    "cb.platform.mail-guard=false",
    "cb.platform.file-removal-poll-millis=3600000",
    "cb.support.poll-millis=3600000",
    "cb.status.poll-millis=3600000",
    "cb.status.initial-delay-millis=3600000"})
class PlatformStage6IT extends IntegrationTest {
  private static final String HOST = "admin.localhost:3000";
  private static final String PASSWORD = "a long platform password";
  private static final String OWNER = "stage6-owner@companybrain.test";
  private static final String WHY = "Ticket 77: a customer lost a project";

  @MockitoBean Mailer mailer;
  @MockitoBean ObjectStore store;
  @Autowired StaffAccounts accounts;
  @Autowired com.companybrain.identity.Passwords passwords;

  private final List<String> parked = new ArrayList<>();
  private final List<String> created = new ArrayList<>();

  /** Other test classes share this database and have their own Owners; park them so the number of Owners is ours to choose. */
  @BeforeEach
  void onlyOurOwner() throws Exception {
    when(store.enabled()).thenReturn(true);
    when(mailer.send(anyString(), anyString(), anyString())).thenReturn(true);
    try (var c = ownerConnection(); var st = c.createStatement();
        var rs = st.executeQuery("update platform.staff set disabled_at = now() where disabled_at is null and role = 'owner' and email <> '" + OWNER + "' returning id")) {
      while (rs.next()) parked.add(rs.getString(1));
    }
  }

  @AfterEach
  void unpark() throws Exception {
    for (String id : parked) sql("update platform.staff set disabled_at = null where id = '" + id + "'");
    parked.clear();
    for (String id : created) sql("update platform.staff set disabled_at = now() where id = '" + id + "'");
    created.clear();
  }

  private void sql(String statement) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.execute(statement);
    }
  }

  private String one(String query) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery(query)) {
      return rs.next() ? rs.getString(1) : null;
    }
  }

  private Browser signIn(String email) {
    var b = browser(HOST);
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", email, "password", PASSWORD)).text("next")).isEqualTo("done");
    return b;
  }

  private record Staff(UUID id, String email, Browser browser) {}

  private Staff secondOwner() throws Exception {
    String email = unique("owner-two") + "@companybrain.test";
    UUID id = accounts.create(email, "Second Owner", passwords.hash(PASSWORD), StaffRole.OWNER);
    created.add(id.toString()); // turned off after the test, so other classes keep "the only Owner"
    return new Staff(id, email, signIn(email));
  }

  private static String idOf(Workspace ws) {
    return ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString();
  }

  private static String membershipOf(Browser b) {
    return b.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  /** Staff ask, the workspace approves these areas and repairs, staff start a session and open the link. */
  private record Session(Browser browser, String id) {}

  private Session enter(Workspace ws, Browser staff, List<String> areas, List<String> repairs) {
    String base = "/api/v1/platform/workspaces/" + idOf(ws) + "/support";
    assertThat(staff.post(base + "/requests", Map.of("reason", WHY)).status()).isEqualTo(204);
    String grant = ws.owner().get("/api/v1/support-access").body().path("grants").get(0).path("id").asString();
    assertThat(ws.owner().post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", areas, "hours", 2, "repairs", repairs)).status()).isEqualTo(204);
    return start(ws, staff, grant);
  }

  private Session start(Workspace ws, Browser staff, String grant) {
    var link = staff.post("/api/v1/platform/workspaces/" + idOf(ws) + "/support/sessions", Map.of("grantId", grant, "reason", WHY));
    assertThat(link.status()).isEqualTo(200);
    var support = browser(ws.host());
    assertThat(support.post("/api/v1/support/enter", Map.of("token", link.text("url").replaceAll(".*token=", ""))).status()).isEqualTo(200);
    return new Session(support, link.text("sessionId"));
  }

  // ---- Repairs ---------------------------------------------------------------------------------------

  @Test
  void supportMakesOnlyTheRepairsTheWorkspaceAllowedEachWithBeforeAndAfter() throws Exception {
    var ws = signUp("s6-repair");
    var owner = ws.owner();
    String me = membershipOf(owner);
    var member = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String ama = membershipOf(member);

    String shared = owner.post("/api/v1/work/projects", Map.of("key", "SHR", "name", "Shared project")).text("id");
    String task = owner.post("/api/v1/work/projects/" + shared + "/tasks", Map.of("title", "Fix the login", "assigneeType", "membership", "assigneeId", me)).text("id");
    String archived = owner.post("/api/v1/work/projects", Map.of("key", "OLD", "name", "Old project")).text("id");
    assertThat(owner.post("/api/v1/work/projects/" + archived + "/archive", null).status()).isIn(200, 204);
    String hidden = owner.post("/api/v1/work/projects", Map.of("key", "HID", "name", "Hidden project", "workspaceAccess", "none")).text("id");
    String hiddenTask = owner.post("/api/v1/work/projects/" + hidden + "/tasks", Map.of("title", "Secret task")).text("id");
    assertThat(owner.post("/api/v1/work/projects/" + hidden + "/archive", null).status()).isIn(200, 204);
    String page = owner.post("/api/v1/wiki/pages", Map.of("title", "Onboarding")).text("id");
    assertThat(owner.delete("/api/v1/wiki/pages/" + page).status()).isIn(200, 204);

    // Repairs need the area they work in.
    var staff = signIn(OWNER);
    String base = "/api/v1/platform/workspaces/" + idOf(ws) + "/support";
    assertThat(staff.post(base + "/requests", Map.of("reason", WHY)).status()).isEqualTo(204);
    String grant = owner.get("/api/v1/support-access").body().path("grants").get(0).path("id").asString();
    assertThat(owner.post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("work"), "hours", 2, "repairs", List.of("integrations")))
        .text("code")).isEqualTo("repair_needs_area");
    assertThat(owner.post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("work"), "hours", 2, "repairs", List.of("anything")))
        .text("code")).isEqualTo("bad_repairs");
    assertThat(owner.post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("work"), "hours", 2, "repairs", List.of("restore", "workflow")))
        .status()).isEqualTo(204);
    var s = start(ws, staff, grant).browser();
    String session = owner.get("/api/v1/support-access").body().path("sessions").get(0).path("id").asString();
    assertThat(s.get("/api/v1/support/session").body().path("repairs").toString()).isEqualTo("[\"restore\",\"workflow\"]");

    // What can be restored: only what the workspace shares.
    var trash = s.get("/api/v1/support/repairs/trash");
    assertThat(trash.status()).isEqualTo(200);
    assertThat(trash.body().toString()).contains("Old project").contains("Onboarding").doesNotContain("Hidden project");

    var restored = s.post("/api/v1/support/repairs/projects/" + archived + "/restore", null);
    assertThat(restored.status()).isEqualTo(200);
    assertThat(restored.body().path("before").path("archived").asBoolean()).isTrue();
    assertThat(restored.body().path("after").path("archived").asBoolean()).isFalse();
    assertThat(owner.get("/api/v1/work/projects/" + archived).body().path("archived").asBoolean(true)).isFalse();
    assertThat(s.post("/api/v1/support/repairs/wiki-pages/" + page + "/restore", null).status()).isEqualTo(200);
    assertThat(owner.get("/api/v1/wiki/pages/" + page).status()).isEqualTo(200);
    // A private project is out of reach even with the repair allowed.
    assertThat(s.post("/api/v1/support/repairs/projects/" + hidden + "/restore", null).status()).isEqualTo(404);

    // Workflow: move a task, reassign someone's open tasks. The task's history says support did it.
    String current = owner.get("/api/v1/work/tasks/" + task).text("status");
    String done = null;
    for (var st : owner.get("/api/v1/work/projects/" + shared + "/statuses").body()) {
      if (!st.path("key").asString().equals(current)) done = st.path("key").asString();
    }
    var moved = s.post("/api/v1/support/repairs/tasks/" + task + "/status", Map.of("status", done));
    assertThat(moved.status()).isEqualTo(200);
    assertThat(moved.body().path("after").path("status").asString()).isEqualTo(done);
    assertThat(owner.get("/api/v1/work/tasks/" + task + "/events").body().toString()).contains("Company Brain support");
    assertThat(s.post("/api/v1/support/repairs/tasks/" + hiddenTask + "/status", Map.of("status", done)).status()).isEqualTo(404);
    assertThat(s.post("/api/v1/support/repairs/tasks/" + task + "/status", Map.of("status", "made-up")).text("code")).isEqualTo("bad_status");

    String open = owner.post("/api/v1/work/projects/" + shared + "/tasks", Map.of("title", "Write the guide", "assigneeType", "membership", "assigneeId", me)).text("id");
    assertThat(s.get("/api/v1/support/repairs/people").body().toString()).contains(ama);
    var reassigned = s.post("/api/v1/support/repairs/reassign", Map.of("fromId", me, "toId", ama));
    assertThat(reassigned.status()).isEqualTo(200);
    assertThat(reassigned.text("label")).containsPattern("\\d open tasks? from");
    assertThat(owner.get("/api/v1/work/tasks/" + open).text("assigneeId")).isEqualTo(ama);

    // Not allowed: sharing, integrations, and every ordinary change.
    assertThat(s.post("/api/v1/support/repairs/projects/" + shared + "/workspace-access", Map.of("level", "viewer")).status()).isEqualTo(403);
    assertThat(s.get("/api/v1/support/repairs/shared").status()).isEqualTo(403);
    assertThat(s.post("/api/v1/support/repairs/integrations/" + UUID.randomUUID() + "/sync", null).status()).isEqualTo(403);
    assertThat(s.raw("PATCH", "/api/v1/work/tasks/" + task, Map.of("title", "Changed")).status()).isEqualTo(403);
    assertThat(s.post("/api/v1/work/projects/" + archived + "/archive", null).status()).isEqualTo(403);

    // Every change is kept: the session's list, the workspace's audit log, the staff audit log and the console.
    var mine = s.get("/api/v1/support/repairs").body();
    assertThat(mine.path("changes").size()).isEqualTo(4);
    var changes = owner.get("/api/v1/support-access/sessions/" + session + "/changes").body();
    assertThat(changes.size()).isEqualTo(4);
    assertThat(changes.toString()).contains("Restored the project OLD").contains("Moved SHR-").contains("from ").contains("\"before\"");
    assertThat(member.get("/api/v1/support-access/sessions/" + session + "/changes").status()).isEqualTo(403);
    assertThat(staff.get(base + "/sessions/" + session + "/changes").body().size()).isEqualTo(4);
    assertThat(owner.get("/api/v1/support-access").body().path("sessions").get(0).path("changes").asLong()).isEqualTo(4);
    assertThat(one("select count(*) from audit_log where tenant_id = '" + idOf(ws) + "' and action = 'support.repaired'")).isEqualTo("4");
    assertThat(one("select count(*) from platform.audit where action = 'support.repaired' and workspace_id = '" + idOf(ws) + "'")).isEqualTo("4");

    // Leaving tells the admins how many repairs it made.
    clearInvocations(mailer);
    assertThat(s.post("/api/v1/support/leave", null).status()).isEqualTo(204);
    verify(mailer, atLeastOnce()).send(eq(ws.email()), contains("ended"), contains("made 4 repairs"));
    assertThat(s.post("/api/v1/support/repairs/projects/" + archived + "/restore", null).status()).isIn(401, 403);
  }

  // ---- Break-glass ------------------------------------------------------------------------------------

  @Test
  void breakGlassNeedsASecondOwnerLastsAnHourAndTellsTheWorkspaceWhenItEnds() throws Exception {
    var ws = signUp("s6-glass");
    ws.owner().post("/api/v1/work/projects", Map.of("key", "INC", "name", "Incident project"));
    var first = signIn(OWNER);
    String base = "/api/v1/platform/workspaces/" + idOf(ws) + "/support";
    var ask = Map.of("areas", List.of("work"), "reason", "Security incident 12: checking for a leaked token");

    // Alone, an Owner can't ask at all. Support staff can't ask.
    assertThat(first.post(base + "/break-glass", ask).text("code")).isEqualTo("second_owner_needed");
    String supportEmail = unique("support") + "@companybrain.test";
    accounts.create(supportEmail, "Sam Support", passwords.hash(PASSWORD), StaffRole.SUPPORT);
    assertThat(signIn(supportEmail).post(base + "/break-glass", ask).status()).isEqualTo(403);

    var second = secondOwner();
    assertThat(first.post(base + "/break-glass", Map.of("areas", List.of("chat"), "reason", "Security incident 12")).text("code")).isEqualTo("bad_areas");
    var approval = first.post(base + "/break-glass", ask);
    assertThat(approval.status()).isEqualTo(200);
    assertThat(approval.text("action")).isEqualTo("break_glass");
    assertThat(approval.body().path("needsSecond").asBoolean()).isTrue();
    String approve = "/api/v1/platform/approvals/" + approval.text("id") + "/approve";
    assertThat(first.post(approve, Map.of()).text("code")).isEqualTo("second_owner_needed");
    assertThat(first.get(base).body().path("grants").size()).isZero(); // nothing until approved
    assertThat(second.browser().post(approve, Map.of()).status()).isEqualTo(200);

    var grant = first.get(base).body().path("grants").get(0);
    assertThat(grant.path("kind").asString()).isEqualTo("break_glass");
    assertThat(grant.path("hours").asInt()).isEqualTo(1);
    assertThat(grant.path("usable").asBoolean()).isTrue();
    assertThat(second.browser().get(base).body().path("grants").get(0).path("usable").asBoolean()).isFalse(); // for the Owner who asked
    assertThat(second.browser().post(base + "/sessions", Map.of("grantId", grant.path("id").asString(), "reason", WHY)).status()).isEqualTo(403);
    // The workspace's own audit log has it at once, and its admins see it in Support access.
    assertThat(one("select count(*) from audit_log where tenant_id = '" + idOf(ws) + "' and action = 'support.break_glass'")).isEqualTo("1");
    assertThat(ws.owner().get("/api/v1/support-access").body().path("grants").get(0).path("kind").asString()).isEqualTo("break_glass");

    clearInvocations(mailer);
    var s = start(ws, first, grant.path("id").asString()).browser();
    assertThat(s.get("/api/v1/work/projects").body().toString()).contains("Incident project");
    assertThat(s.get("/api/v1/support/session").text("kind")).isEqualTo("break_glass");
    // Read-only: no repairs, no changes.
    assertThat(s.post("/api/v1/support/repairs/projects/" + UUID.randomUUID() + "/restore", null).status()).isEqualTo(403);
    assertThat(s.post("/api/v1/work/projects", Map.of("key", "BAD", "name", "Nope")).status()).isEqualTo(403);
    // Not told while it is under way; told as soon as it ends.
    verify(mailer, never()).send(eq(ws.email()), contains("has started a session"), anyString());
    assertThat(s.post("/api/v1/support/leave", null).status()).isEqualTo(204);
    verify(mailer).send(eq(ws.email()), contains("emergency access"), contains("Security incident 12"));
    assertThat(one("select count(*) from platform.audit where action = 'approval.approved' and target like 'Break-glass%" + ws.slug() + "%'")).isEqualTo("1");
  }

  // ---- Status page ------------------------------------------------------------------------------------

  @Test
  void theStatusPageShowsOnlyChosenIncidentsAndNothingAboutWorkspaces() throws Exception {
    var ws = signUp("s6-status");
    var staff = signIn(OWNER);
    String shown = staff.post("/api/v1/platform/incidents", Map.of("title", "Slow file uploads", "severity", 2, "message", "Uploads are taking longer than usual.",
        "reason", WHY, "onStatusPage", true)).body().path("incident").path("id").asString();
    staff.post("/api/v1/platform/incidents", Map.of("title", "Internal: database failover drill", "severity", 3, "message", "Drill for " + ws.slug(), "reason", WHY));
    assertThat(staff.put("/api/v1/platform/incidents/" + shown, Map.of("affected", List.of(idOf(ws)), "reason", WHY)).status()).isEqualTo(200);

    clearInvocations(store);
    var state = staff.post("/api/v1/platform/status-page/publish", null);
    assertThat(state.status()).isEqualTo(200);
    assertThat(state.body().path("ok").asBoolean()).isTrue();
    assertThat(state.text("overall")).isEqualTo("partial_outage");

    var html = ArgumentCaptor.forClass(byte[].class);
    verify(store, atLeastOnce()).put(eq("status-page/index.html"), html.capture(), eq("text/html; charset=utf-8"));
    verify(store, atLeastOnce()).put(eq("status-page/status.json"), any(), eq("application/json"));
    String page = new String(html.getValue(), StandardCharsets.UTF_8);
    assertThat(page).contains("Slow file uploads").contains("Uploads are taking longer").contains("Partial outage")
        .doesNotContain("failover drill").doesNotContain(ws.slug()).doesNotContain("<script");
    var preview = staff.raw("GET", "/api/v1/platform/status-page/preview", null);
    assertThat(preview.status()).isEqualTo(200);
    assertThat(staff.get("/api/v1/platform/status-page").body().path("incidents").asInt()).isGreaterThanOrEqualTo(1);

    // Text is escaped, and a resolved incident moves to the resolved list.
    String tricky = staff.post("/api/v1/platform/incidents", Map.of("title", "<img src=x onerror=alert(1)>", "severity", 3, "message", "x", "reason", WHY,
        "onStatusPage", true)).body().path("incident").path("id").asString();
    staff.post("/api/v1/platform/incidents/" + shown + "/updates", Map.of("status", "resolved", "message", "Uploads are back to normal."));
    clearInvocations(store);
    staff.post("/api/v1/platform/status-page/publish", null);
    verify(store, atLeastOnce()).put(eq("status-page/index.html"), html.capture(), anyString());
    page = new String(html.getValue(), StandardCharsets.UTF_8);
    assertThat(page).contains("&lt;img src=x").doesNotContain("<img").contains("Resolved in the last").contains("back to normal");
    staff.post("/api/v1/platform/incidents/" + tricky + "/updates", Map.of("status", "resolved", "message", "Closed."));

    // Without storage it is kept for the preview but not published, and says so.
    when(store.enabled()).thenReturn(false);
    var off = staff.post("/api/v1/platform/status-page/publish", null);
    assertThat(off.body().path("ok").asBoolean()).isFalse();
    assertThat(off.text("detail")).contains("No file storage");
  }
}
