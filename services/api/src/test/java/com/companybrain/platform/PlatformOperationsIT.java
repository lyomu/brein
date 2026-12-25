package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.AccessStates;
import com.companybrain.tenancy.Pauses;
import com.companybrain.tenancy.TenantDirectory;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * ADR 0041, stage 4: failed events, health, pauses, staff alerts, incidents, banners, abuse reports, platform settings, trials and
 * terms, each against its "done when" line.
 */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=ops-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false",
    "cb.platform.limit-warnings=false",
    "cb.platform.staff-alerts=false",
    "cb.platform.mail-guard=false",
    "cb.billing.payment-steps=false",
    "cb.events.publisher-enabled=true"})
class PlatformOperationsIT extends IntegrationTest {
  private static final String WHY = "Checked with the on-call engineer";
  private static final String OWNER = "ops-owner@companybrain.test";

  @MockitoBean Mailer mailer;
  @Autowired Pauses pauses;
  @Autowired StaffAlerts alerts;
  @Autowired AccessStates access;
  @Autowired TenantDirectory directory;

  private Browser platform() {
    var b = browser("admin.localhost:3000");
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", OWNER, "password", "a long platform password")).text("next")).isEqualTo("done");
    return b;
  }

  private static String idOf(Workspace ws) {
    return ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString();
  }

  private void sql(String statement, Object... params) throws SQLException {
    try (var c = ownerConnection(); var st = c.prepareStatement(statement)) {
      for (int i = 0; i < params.length; i++) st.setObject(i + 1, params[i]);
      st.executeUpdate();
    }
  }

  private String one(String query, Object... params) throws SQLException {
    try (var c = ownerConnection(); var st = c.prepareStatement(query)) {
      for (int i = 0; i < params.length; i++) st.setObject(i + 1, params[i]);
      try (var rs = st.executeQuery()) {
        return rs.next() ? rs.getString(1) : null;
      }
    }
  }

  private static String aiCode(Workspace ws) {
    return ws.owner().post("/api/v1/studio/generate", Map.of("kind", "email", "prompt", "hello")).body().path("code").asString();
  }

  // ---- Pauses -------------------------------------------------------------------------------------

  @Test
  void pausingOneWorkspacesAiOrMailStopsItWithinTenSecondsAndLeavesOthersAlone() throws Exception {
    var a = signUp("op-pause-a");
    var b = signUp("op-pause-b");
    var p = platform();
    UUID ida = UUID.fromString(idOf(a));
    UUID idb = UUID.fromString(idOf(b));

    assertThat(p.post("/api/v1/platform/workspaces/" + ida + "/pauses", Map.of("kind", "ai")).status()).isEqualTo(400); // no reason
    var paused = p.post("/api/v1/platform/workspaces/" + ida + "/pauses", Map.of("kind", "ai", "reason", WHY));
    assertThat(paused.status()).isEqualTo(200);
    assertThat(aiCode(a)).isEqualTo("ai_paused");
    assertThat(aiCode(b)).isNotEqualTo("ai_paused");
    assertThat(p.post("/api/v1/platform/workspaces/" + ida + "/pauses", Map.of("kind", "ai", "reason", WHY)).text("code")).isEqualTo("already_paused");
    assertThat(a.owner().get("/api/v1/audit").body().toString()).contains("platform.ai_paused").doesNotContain(WHY);

    assertThat(p.post("/api/v1/platform/pauses/" + paused.text("id") + "/end", Map.of("reason", WHY)).status()).isEqualTo(204);
    assertThat(aiCode(a)).isNotEqualTo("ai_paused");

    // A pause made elsewhere (another instance, straight into the database) reaches this one within ten seconds.
    sql("insert into platform.pauses (id, workspace_id, kind, reason, created_by) values (?, ?, 'mail', 'test', 'test')", UUID.randomUUID(), idb);
    long until = System.currentTimeMillis() + 10_000;
    while (!pauses.mailPaused(idb) && System.currentTimeMillis() < until) Thread.sleep(250);
    assertThat(pauses.mailPaused(idb)).isTrue();
    assertThat(pauses.mailPaused(ida)).isFalse();
    sql("update platform.pauses set ended_at = now() where workspace_id = ?", idb);
  }

  @Test
  void theAutomaticMailPauseNeedsAHundredMessagesAndThenFivePercentBouncesOrThreeComplaints() {
    assertThat(MailGuard.tooMany(99, 50, 50)).isFalse();
    assertThat(MailGuard.tooMany(100, 5, 0)).isFalse();
    assertThat(MailGuard.tooMany(100, 6, 0)).isTrue();
    assertThat(MailGuard.tooMany(1000, 0, 2)).isFalse(); // one bad week can't come from two people
    assertThat(MailGuard.tooMany(1000, 0, 3)).isTrue();
    assertThat(MailGuard.tooMany(10_000, 0, 10)).isFalse();
    assertThat(MailGuard.tooMany(10_000, 0, 11)).isTrue();
  }

  // ---- Failed events and alerts ----------------------------------------------------------------------

  @Test
  void aRetriedEventIsDeliveredAndStaffNeverSeeWhatItCarried() throws Exception {
    var ws = signUp("op-events");
    var p = platform();
    UUID event = UUID.randomUUID();
    sql("""
        insert into outbox_events (id, tenant_id, type, payload, status, attempts, last_error)
        values (?, ?, 'test.happened', '{"secret":"do-not-show-staff"}', 'dead', 10, 'Redis was down')""", event, UUID.fromString(idOf(ws)));

    var dead = p.get("/api/v1/platform/events/dead?workspace=" + idOf(ws));
    assertThat(dead.body().toString()).contains("test.happened").contains("Redis was down").doesNotContain("do-not-show-staff");
    assertThat(p.post("/api/v1/platform/events/retry", Map.of("ids", List.of(event))).status()).isEqualTo(400); // no reason
    assertThat(p.post("/api/v1/platform/events/retry", Map.of("ids", List.of(event), "reason", WHY)).body().path("retried").asInt()).isEqualTo(1);

    long until = System.currentTimeMillis() + 10_000;
    while (!"published".equals(one("select status from outbox_events where id = ?", event)) && System.currentTimeMillis() < until) Thread.sleep(250);
    assertThat(one("select status from outbox_events where id = ?", event)).isEqualTo("published");
    assertThat(p.post("/api/v1/platform/events/retry", Map.of("ids", List.of(event), "reason", WHY)).status()).isEqualTo(404);
  }

  @Test
  void aStoppedJobRaisesOneAlertAndRepeatsAreHeldBackForAnHour() throws Exception {
    platform();
    sql("""
        insert into platform.job_runs (job, last_started_at, last_finished_at, last_gap_seconds, runs)
        values ('TestJob.run', now() - interval '2 hours', now() - interval '2 hours', 60, 5) on conflict (job) do nothing""");
    clearInvocations(mailer);
    alerts.check(Set.of("TestJob.run"));
    verify(mailer).send(eq(OWNER), contains("TestJob.run"), anyString());
    clearInvocations(mailer);
    alerts.check(Set.of("TestJob.run"));
    verify(mailer, never()).send(eq(OWNER), contains("TestJob.run"), anyString());
    assertThat(one("select held from platform.alerts where key = 'job:TestJob.run'")).isEqualTo("1");

    // A job this instance doesn't run (one removed from the code, say) never alerts.
    clearInvocations(mailer);
    alerts.check(Set.of());
    verify(mailer, never()).send(eq(OWNER), contains("TestJob.run"), anyString());
    assertThat(JobRuns.stopped(java.time.OffsetDateTime.now().minusMinutes(5), java.time.OffsetDateTime.now().minusMinutes(5), 60,
        java.time.OffsetDateTime.now())).isFalse();
    sql("delete from platform.job_runs where job = 'TestJob.run'");
    sql("delete from platform.alerts where key = 'job:TestJob.run'");
  }

  @Test
  void healthNamesEachServiceAndJob() throws Exception {
    var p = platform();
    long until = System.currentTimeMillis() + 40_000;
    var health = p.get("/api/v1/platform/health").body();
    while (!health.path("jobs").toString().contains("OutboxPublisher.publishDue") && System.currentTimeMillis() < until) {
      Thread.sleep(1000);
      health = p.get("/api/v1/platform/health").body();
    }
    assertThat(health.path("services").toString()).contains("Database").contains("Redis").contains("File storage").contains("Virus scanner");
    assertThat(health.path("jobs").toString()).contains("OutboxPublisher.publishDue");
  }

  // ---- Banners ------------------------------------------------------------------------------------

  @Test
  void bannersReachTheirAudienceAndAReadOnlyWorkspaceAlwaysSaysWhy() throws Exception {
    var a = signUp("op-banner-a");
    var b = signUp("op-banner-b");
    var p = platform();
    var made = p.post("/api/v1/platform/banners", Map.of("message", "Maintenance on Sunday", "audience", "workspaces", "workspaces", List.of(idOf(a)), "reason", WHY));
    assertThat(made.status()).isEqualTo(200);
    assertThat(a.owner().get("/api/v1/banners").body().toString()).contains("Maintenance on Sunday");
    assertThat(b.owner().get("/api/v1/banners").body().toString()).doesNotContain("Maintenance on Sunday");
    assertThat(p.post("/api/v1/platform/banners", Map.of("message", "x", "audience", "plans", "plans", List.of("nope"), "reason", WHY)).text("code")).isEqualTo("bad_plan");

    var everyone = p.post("/api/v1/platform/banners", Map.of("message", "Everyone sees this", "tone", "warning", "reason", WHY));
    assertThat(b.owner().get("/api/v1/banners").body().toString()).contains("Everyone sees this");
    assertThat(p.post("/api/v1/platform/banners/" + everyone.text("id") + "/end", Map.of("reason", WHY)).status()).isEqualTo(204);
    assertThat(b.owner().get("/api/v1/banners").body().toString()).doesNotContain("Everyone sees this");
    p.post("/api/v1/platform/banners/" + made.text("id") + "/end", Map.of("reason", WHY));

    sql("update tenants set access_mode = 'read_only' where slug = ?", b.slug());
    directory.evict(b.slug());
    var shown = b.owner().get("/api/v1/banners").body();
    assertThat(shown.get(0).path("id").asString()).isEqualTo("read-only");
    assertThat(shown.get(0).path("dismissible").asBoolean()).isFalse();
    sql("update tenants set access_mode = 'full' where slug = ?", b.slug());
    directory.evict(b.slug());
  }

  // ---- Incidents ----------------------------------------------------------------------------------

  @Test
  void anIncidentRunsFromDeclaredToReviewedAndTellsTheWorkspacesItTouches() {
    var ws = signUp("op-incident");
    var p = platform();
    var made = p.post("/api/v1/platform/incidents", Map.of("title", "Mail delayed", "severity", 2, "message", "Looking into it", "reason", WHY));
    assertThat(made.status()).isEqualTo(200);
    String id = made.body().path("incident").path("id").asString();
    assertThat(p.put("/api/v1/platform/incidents/" + id, Map.of("affected", List.of(idOf(ws)), "reason", WHY)).body().path("affected").size()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("platform.incident_affects");
    assertThat(p.post("/api/v1/platform/incidents/" + id + "/updates", Map.of("status", "nonsense", "message", "x")).text("code")).isEqualTo("bad_status");
    var resolved = p.post("/api/v1/platform/incidents/" + id + "/updates", Map.of("status", "resolved", "message", "Fixed"));
    assertThat(resolved.body().path("incident").path("resolvedAt").asString()).isNotEmpty();
    assertThat(resolved.body().path("updates").size()).isEqualTo(2);
    assertThat(p.put("/api/v1/platform/incidents/" + id, Map.of("review", "The queue filled up.", "reason", WHY)).body().path("review").asString())
        .isEqualTo("The queue filled up.");
  }

  // ---- Abuse reports ------------------------------------------------------------------------------

  @Test
  void anyoneCanReportAbuseAFewTimesAnHourAndStaffRecordWhatTheyDid() {
    var ws = signUp("op-abuse");
    var p = platform();
    var anyone = browser("localhost");
    String email = "reporter-" + UUID.randomUUID() + "@example.org";
    var form = Map.of("email", email, "address", "https://" + ws.slug() + ".localhost:3000/wiki/x", "category", "phishing", "details", "Asks for bank logins");
    assertThat(anyone.post("/api/v1/public/abuse-reports", Map.of("email", "nope", "address", "x", "category", "spam", "details", "x")).status()).isEqualTo(400);
    for (int i = 0; i < PER_EMAIL; i++) assertThat(anyone.post("/api/v1/public/abuse-reports", form).status()).isEqualTo(202);
    assertThat(anyone.post("/api/v1/public/abuse-reports", form).status()).isEqualTo(429);

    var open = p.get("/api/v1/platform/abuse-reports").body();
    var mine = java.util.stream.StreamSupport.stream(open.spliterator(), false).filter(r -> email.equals(r.path("reporterEmail").asString())).toList();
    assertThat(mine).hasSize(PER_EMAIL);
    assertThat(mine.get(0).path("workspaceSlug").asString()).isEqualTo(ws.slug());
    String id = mine.get(0).path("id").asString();
    assertThat(p.post("/api/v1/platform/abuse-reports/" + id + "/close", Map.of("action", "warned")).status()).isEqualTo(400);
    var closed = p.post("/api/v1/platform/abuse-reports/" + id + "/close", Map.of("action", "warned", "reason", WHY));
    assertThat(closed.text("status")).isEqualTo("closed");
    assertThat(p.post("/api/v1/platform/abuse-reports/" + id + "/close", Map.of("action", "warned", "reason", WHY)).text("code")).isEqualTo("already_closed");
  }

  private static final int PER_EMAIL = 3;

  // ---- Settings, trials and terms -----------------------------------------------------------------

  @Test
  void closedSignUpIsRefusedAndReservedAddressesAreTaken() {
    var p = platform();
    var anyone = browser("localhost");
    try {
      assertThat(p.put("/api/v1/platform/settings", Map.of("signupOpen", false, "reservedAddresses", List.of("held-back"), "reason", WHY)).status()).isEqualTo(200);
      assertThat(anyone.get("/api/v1/public/signup").body().path("open").asBoolean()).isFalse();
      var res = anyone.post("/api/v1/auth/signup", Map.of("organisationName", "Closed", "subdomain", "op-closed-" + UUID.randomUUID().toString().substring(0, 6),
          "name", "A Person", "email", "closed@example.org", "password", "correct horse battery staple"));
      assertThat(res.status()).isEqualTo(403);
      assertThat(res.text("code")).isEqualTo("signup_closed");
      assertThat(anyone.get("/api/v1/auth/subdomains/held-back").body().path("available").asBoolean()).isFalse();
      assertThat(p.put("/api/v1/platform/settings", Map.of("trialDays", 0, "reason", WHY)).text("code")).isEqualTo("bad_trial");
    } finally {
      p.put("/api/v1/platform/settings", Map.of("signupOpen", true, "reservedAddresses", List.of(), "reason", WHY));
    }
  }

  @Test
  void anEndedTrialIsReadOnlyUntilStaffExtendIt() throws Exception {
    var ws = signUp("op-trial");
    var p = platform();
    String id = idOf(ws);
    assertThat(one("select trial_ends_at > now() + interval '13 days' from tenants where id = ?::uuid", id)).isEqualTo("t");
    sql("update tenants set trial_ends_at = now() - interval '1 hour' where id = ?::uuid", id);
    access.applyTrials();
    assertThat(one("select access_mode from tenants where id = ?::uuid", id)).isEqualTo("read_only");
    assertThat(ws.owner().get("/api/v1/banners").body().toString()).contains("trial has ended");
    var refused = ws.owner().post("/api/v1/work/projects", Map.of("name", "After the trial"));
    assertThat(refused.body().path("code").asString()).isEqualTo("workspace_read_only");
    assertThat(refused.body().path("detail").asString()).contains("trial has ended").doesNotContain("payment");
    verify(mailer, timeout(2000)).send(eq(ws.email()), contains("trial"), anyString());

    assertThat(p.put("/api/v1/platform/workspaces/" + id + "/trial", Map.of("endsAt", java.time.OffsetDateTime.now().plusDays(7).toString(), "reason", WHY)).status())
        .isEqualTo(204);
    assertThat(one("select access_mode from tenants where id = ?::uuid", id)).isEqualTo("full");
  }

  @Test
  void aNewTermsVersionAsksOwnersAgainUntilTheyAccept() {
    var ws = signUp("op-terms");
    var p = platform();
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("termsToAccept").has("version")).isFalse(); // signing up accepted the current version
    String version = "test-" + UUID.randomUUID().toString().substring(0, 8);
    assertThat(p.post("/api/v1/platform/terms", Map.of("version", version, "body", "New terms", "reason", WHY)).status()).isEqualTo(200);
    assertThat(p.post("/api/v1/platform/terms", Map.of("version", version, "body", "Again", "reason", WHY)).text("code")).isEqualTo("version_taken");
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("termsToAccept").path("version").asString()).isEqualTo(version);
    assertThat(ws.owner().post("/api/v1/auth/terms/accept", Map.of("version", "old")).text("code")).isEqualTo("terms_changed");
    assertThat(ws.owner().post("/api/v1/auth/terms/accept", Map.of("version", version)).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("termsToAccept").has("version")).isFalse();
  }
}
