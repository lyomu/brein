package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** ADR 0041, stage 2: usage history, the workspace list and pages, notes, address changes, sign-in help and messages to admins. */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=console-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false",
    "cb.platform.usage-history=false"})
class PlatformConsoleIT extends IntegrationTest {
  private static final String HOST = "admin.localhost:3000";
  private static final String PASSWORD = "a long platform password";
  private static final String WHY = "Asked for in ticket 77";
  private static final String P = "/api/v1/platform";

  @MockitoBean Mailer mailer;
  @Autowired StaffAccounts accounts;
  @Autowired UsageHistory history;
  @Autowired com.companybrain.identity.Passwords passwords;

  private final Map<String, String> lastMail = new ConcurrentHashMap<>();

  @BeforeEach
  void mail() {
    when(mailer.send(anyString(), anyString(), anyString())).thenAnswer(i -> {
      lastMail.put(i.getArgument(0), i.getArgument(2));
      return true;
    });
  }

  private Browser staff(StaffRole role) {
    String email = unique(role.key().replace('_', '-')) + "@companybrain.test";
    accounts.create(email, "Sam " + role.key(), passwords.hash(PASSWORD), role);
    var b = browser(HOST);
    assertThat(b.post(P + "/auth/login", Map.of("email", email, "password", PASSWORD)).text("next")).isEqualTo("done");
    return b;
  }

  private long count(String query) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery(query)) {
      rs.next();
      return rs.getLong(1);
    }
  }

  private void sql(String statement) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.execute(statement);
    }
  }

  private String idOf(String slug) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery("select id from tenants where slug = '" + slug + "'")) {
      rs.next();
      return rs.getString(1);
    }
  }

  @Test
  void savedUsageMatchesADirectCount() throws Exception {
    var ws = signUp("usage");
    String id = idOf(ws.slug());
    invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null).get("/api/v1/auth/me");
    ws.owner().get("/api/v1/auth/me");
    sql("insert into ai_usage (id, tenant_id, feature, capability, provider, model, cost_micros, status) values "
        + "(gen_random_uuid(), '" + id + "', 'chat', 'chat', 'stub', 'm', 1500, 'ok'), (gen_random_uuid(), '" + id + "', 'chat', 'chat', 'stub', 'm', 0, 'error')");
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    history.snapshot(today);

    var day = staff(StaffRole.READ_ONLY).get(P + "/workspaces/" + id + "/usage?days=1").body().get(0);
    assertThat(day.path("day").asString()).isEqualTo(today.toString());
    assertThat(day.path("people").asLong()).isEqualTo(count("select count(*) from memberships where status = 'active' and tenant_id = '" + id + "'")).isEqualTo(2);
    assertThat(day.path("activePeople").asLong()).isEqualTo(count("select count(*) from daily_activity where day = (now() at time zone 'UTC')::date and tenant_id = '" + id + "'"))
        .isEqualTo(2);
    assertThat(day.path("aiCalls").asLong()).isEqualTo(2);
    assertThat(day.path("aiCostMicros").asLong()).isEqualTo(1500);
    assertThat(day.path("errors").asLong()).isEqualTo(1);

    // Running it again replaces the day instead of adding to it.
    history.snapshot(today);
    assertThat(count("select count(*) from platform.usage_daily where day = (now() at time zone 'UTC')::date and workspace_id = '" + id + "'")).isEqualTo(1);
  }

  @Test
  void theListStaysQuickWithAThousandWorkspaces() throws Exception {
    String prefix = unique("bulk");
    sql("insert into tenants (id, slug, name, plan) select gen_random_uuid(), '" + prefix + "-' || g, 'Bulk ' || g, case when g % 3 = 0 then 'growth' else 'trial' end "
        + "from generate_series(1, 1000) g");
    try {
      history.snapshot(LocalDate.now(ZoneOffset.UTC));
      var b = staff(StaffRole.READ_ONLY);
      var page = b.get(P + "/workspaces?q=" + prefix + "&plan=growth&sort=people&page=2");
      assertThat(page.body().path("total").asInt()).isEqualTo(333);
      assertThat(page.body().path("items").size()).isEqualTo(50);
      long best = Long.MAX_VALUE;
      for (int i = 0; i < 5; i++) {
        long start = System.nanoTime();
        assertThat(b.get(P + "/workspaces?sort=ai").status()).isEqualTo(200);
        assertThat(b.get(P + "/workspaces?q=owner@&sort=people").status()).isEqualTo(200);
        best = Math.min(best, (System.nanoTime() - start) / 2_000_000);
      }
      assertThat(best).as("milliseconds per list request").isLessThan(500);
    } finally {
      sql("delete from tenants where slug like '" + prefix + "-%'");
    }
  }

  @Test
  void noConsoleResponseCarriesCompanyContent() throws Exception {
    var ws = signUp("secret");
    String id = idOf(ws.slug());
    String marker = "Quartz-" + UUID.randomUUID();
    String project = ws.owner().post("/api/v1/work/projects", Map.of("key", "SEC", "name", marker)).text("id");
    assertThat(ws.owner().post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", marker)).status()).isEqualTo(201);
    history.snapshot(LocalDate.now(ZoneOffset.UTC));

    var b = staff(StaffRole.OWNER);
    for (String path : new String[] {"/overview", "/workspaces", "/workspaces?q=" + ws.slug(), "/workspaces/" + id, "/workspaces/" + id + "/timeline",
        "/workspaces/" + id + "/usage", "/logins?email=" + ws.email(), "/operations", "/health"}) {
      var res = b.getForText(P + path);
      assertThat(res.status()).as(path).isEqualTo(200);
      assertThat(res.text()).as(path).doesNotContain(marker);
    }
  }

  @Test
  void notesAreTheTeamsAndOnlyTheirAuthorCanTakeThemBack() throws Exception {
    var ws = signUp("notes");
    String id = idOf(ws.slug());
    var support = staff(StaffRole.SUPPORT);
    var billing = staff(StaffRole.BILLING);
    String note = support.post(P + "/workspaces/" + id + "/notes", Map.of("body", "Called the owner about seats.")).text("id");

    var timeline = support.get(P + "/workspaces/" + id + "/timeline").body();
    assertThat(timeline.get(0).path("kind").asString()).isEqualTo("note");
    assertThat(timeline.get(0).path("mine").asBoolean()).isTrue();
    assertThat(billing.get(P + "/workspaces/" + id + "/timeline").body().get(0).path("mine").asBoolean()).isFalse();
    assertThat(billing.delete(P + "/workspaces/" + id + "/notes/" + note).status()).isEqualTo(403);
    assertThat(staff(StaffRole.READ_ONLY).post(P + "/workspaces/" + id + "/notes", Map.of("body", "x")).status()).isEqualTo(403);
    assertThat(support.delete(P + "/workspaces/" + id + "/notes/" + note).status()).isEqualTo(204);
    assertThat(count("select count(*) from platform.audit where workspace_id = '" + id + "' and action like 'workspace.note_%'")).isEqualTo(2);
    assertThat(support.get(P + "/workspaces/" + id + "/timeline").body().size()).isEqualTo(1);
  }

  @Test
  void aNewAddressKeepsTheOldOneForwardingAndTaken() throws Exception {
    var ws = signUp("moving");
    String id = idOf(ws.slug());
    var b = staff(StaffRole.SUPPORT);
    String to = unique("moved");

    assertThat(b.put(P + "/workspaces/" + id + "/name", Map.of("name", "Renamed Ltd", "reason", WHY)).text("name")).isEqualTo("Renamed Ltd");
    // Signing in counts as entering a fresh code; stage 1 covers the 428 once it is older than five minutes.
    var moved = b.put(P + "/workspaces/" + id + "/address", Map.of("address", to, "reason", WHY));
    assertThat(moved.text("slug")).isEqualTo(to);
    assertThat(moved.body().path("oldAddresses").get(0).asString()).isEqualTo(ws.slug());

    // Its members are told where it went; to anyone else the old name is a company that doesn't exist (ADR 0052).
    var old = ws.owner().get("/api/v1/auth/me");
    assertThat(old.text("code")).isEqualTo("workspace_moved");
    assertThat(old.text("location")).isEqualTo("/w/" + to);
    assertThat(browser(ws.host()).get("/api/v1/auth/me").text("code")).isNotEqualTo("workspace_moved");
    assertThat(browser(to + ".localhost:3000").post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password())).status()).isEqualTo(200);
    assertThat(browser("localhost").post("/api/v1/auth/signup", Map.of("organisationName", "Squatter", "subdomain", ws.slug(), "name", "Sam",
        "email", "sam@" + ws.slug() + ".example.org", "password", "correct horse battery staple")).status()).isEqualTo(409);
    assertThat(lastMail.get(ws.email())).contains("/w/" + to);
    assertThat(count("select count(*) from audit_log where tenant_id = '" + id + "' and action = 'platform.workspace_address_changed'")).isEqualTo(1);

    // Moving back to its own old address is allowed.
    assertThat(b.put(P + "/workspaces/" + id + "/address", Map.of("address", ws.slug(), "reason", WHY)).text("slug")).isEqualTo(ws.slug());
  }

  @Test
  void theOwnerInvitationCanBeSentAgainUntilAnOwnerJoins() throws Exception {
    var b = staff(StaffRole.SUPPORT);
    String slug = unique("invitee");
    var created = b.post(P + "/tenants", Map.of("name", "Invitee Ltd", "subdomain", slug, "ownerEmail", "typo@" + slug + ".exmple.com"));
    assertThat(created.status()).isEqualTo(201);
    String id = idOf(slug);
    String corrected = "owner@" + slug + ".example.com";

    var sent = b.post(P + "/workspaces/" + id + "/owner-invite", Map.of("email", corrected, "reason", WHY));
    assertThat(sent.text("email")).isEqualTo(corrected);
    assertThat(count("select count(*) from invitations where tenant_id = '" + id + "' and status = 'pending'")).isEqualTo(1);
    assertThat(count("select count(*) from invitations where tenant_id = '" + id + "' and status = 'revoked' and email like 'typo@%'")).isEqualTo(1);
    assertThat(lastMail.get(corrected)).contains("/invite/");

    var joined = signUp("joined");
    assertThat(b.post(P + "/workspaces/" + idOf(joined.slug()) + "/owner-invite", Map.of("email", corrected, "reason", WHY)).text("code"))
        .isEqualTo("owner_joined");
  }

  @Test
  void signInHelpTellsThePersonAndBothAuditLogs() throws Exception {
    var ws = signUp("helped");
    String id = idOf(ws.slug());
    var support = staff(StaffRole.SUPPORT);

    var login = support.get(P + "/logins?email=" + ws.email().toUpperCase());
    assertThat(login.body().path("workspaces").get(0).path("slug").asString()).isEqualTo(ws.slug());
    assertThat(support.get(P + "/logins?email=nobody@example.com").status()).isEqualTo(404);

    var stranger = browser(ws.host());
    for (int i = 0; i < 10; i++) stranger.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", "wrong password " + i));
    assertThat(stranger.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password())).status()).isEqualTo(429);
    var help = Map.of("email", ws.email(), "workspaceId", id, "reason", WHY);
    assertThat(staff(StaffRole.BILLING).post(P + "/logins/unlock", help).status()).isEqualTo(403);
    assertThat(support.post(P + "/logins/unlock", Map.of("email", ws.email(), "workspaceId", id)).text("code")).isEqualTo("reason_required");
    assertThat(support.post(P + "/logins/unlock", help).status()).isEqualTo(204);
    assertThat(lastMail.get(ws.email())).contains("cleared the lock");
    assertThat(browser(ws.host()).post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password())).status()).isEqualTo(200);

    assertThat(support.post(P + "/logins/password-reset", help).status()).isEqualTo(204);
    assertThat(lastMail.get(ws.email())).contains("/reset-password?token=");

    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(support.post(P + "/logins/end-sessions", help).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(401);
    assertThat(lastMail.get(ws.email())).contains("signed you out");

    assertThat(count("select count(*) from platform.audit where target = '" + ws.email() + "' and reason = '" + WHY + "' and action like 'login.%'")).isEqualTo(3);
    assertThat(count("select count(*) from audit_log where tenant_id = '" + id + "' and action like 'platform.login_%'")).isEqualTo(3);
  }

  @Test
  void messagesShowWhoTheyReachBeforeSending() throws Exception {
    var ws = signUp("message");
    String id = idOf(ws.slug());
    invite(ws, "admin@" + ws.slug() + ".example.com", "member", "admin");
    invite(ws, "member@" + ws.slug() + ".example.com", "member", null);
    var b = staff(StaffRole.BILLING);
    var draft = Map.<String, Object>of("workspaceId", id, "subject", "Planned maintenance", "body", "We will be down for ten minutes on Sunday.");

    var preview = b.post(P + "/messages/preview", draft);
    assertThat(preview.body().path("recipients").asInt()).isEqualTo(2);
    assertThat(b.post(P + "/messages/preview", Map.of("subject", "x", "body", "y")).text("code")).isEqualTo("audience_required");

    var wrong = new java.util.HashMap<String, Object>(draft);
    wrong.put("confirmRecipients", 5);
    assertThat(b.post(P + "/messages", wrong).text("code")).isEqualTo("audience_changed");
    wrong.put("confirmRecipients", 2);
    var sent = b.post(P + "/messages", wrong);
    assertThat(sent.body().path("delivered").asInt()).isEqualTo(2);
    assertThat(lastMail.get("admin@" + ws.slug() + ".example.com")).contains("ten minutes");
    assertThat(lastMail.get("member@" + ws.slug() + ".example.com")).doesNotContain("ten minutes");
    assertThat(count("select count(*) from platform.admin_messages where workspace_id = '" + id + "' and recipients = 2")).isEqualTo(1);
  }

  @Test
  void theOverviewCountsAndPointsAtProblems() throws Exception {
    var b = staff(StaffRole.READ_ONLY);
    String slug = unique("stale");
    staff(StaffRole.OWNER).post(P + "/tenants", Map.of("name", "Stale Ltd", "subdomain", slug, "ownerEmail", "owner@" + slug + ".example.com"));
    sql("update tenants set created_at = now() - interval '5 days' where slug = '" + slug + "'");

    var overview = b.get(P + "/overview").body();
    assertThat(overview.path("workspaces").asInt()).isEqualTo((int) count("select count(*) from tenants"));
    assertThat(overview.path("growth").size()).isEqualTo(30);
    boolean flagged = false;
    for (var a : overview.path("attention")) flagged |= a.path("slug").asString().equals(slug) && a.path("kind").asString().equals("owner_not_joined");
    assertThat(flagged).isTrue();
    assertThat(b.get(P + "/workspaces?status=active&q=" + slug).body().path("total").asInt()).isEqualTo(1);
  }
}
