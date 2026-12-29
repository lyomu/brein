package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.support.IntegrationTest;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/**
 * The guarantee everything else rests on: one tenant can never see or change another's data,
 * whether through the API, a replayed session, or the database itself.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class TenantIsolationIT extends IntegrationTest {
  private static final List<String> TENANT_TABLES = List.of("memberships", "organisations", "departments", "teams",
      "team_members", "employee_profiles", "roles", "role_permissions", "role_assignments", "resource_grants", "agents",
      "invitations", "audit_log", "outbox_events", "support_grants", "password_resets", "locations", "notifications",
      "notification_preferences", "search_documents", "search_embeddings", "search_index_state",
      "wiki_pages", "wiki_page_updates", "wiki_page_versions", "wiki_comments", "wiki_favourites",
      "wiki_subscriptions", "wiki_page_views", "ai_policy", "ai_usage", "daily_activity", "ai_conversations", "ai_messages",
      "wiki_reactions", "wiki_suggestions", "projects", "tasks", "task_comments", "task_events", "idempotency_keys",
      "milestones", "task_dependencies", "workflows", "workflow_statuses", "project_documents", "calendars", "events", "event_attendees", "event_exclusions", "event_overrides", "event_reminders_sent", "event_guests", "rooms",
      "time_entries", "meetings", "meeting_agenda_items", "meeting_actions", "decisions", "decision_tasks", "goals", "key_results", "key_result_links", "goal_updates",
      "sprints", "releases", "task_checklist_items", "custom_fields", "task_field_values", "code_repos", "code_links",
      "automation_rules", "automation_rule_versions", "automation_runs", "automation_approvals", "forms", "requests", "request_comments", "lifecycle_processes", "lifecycle_items",
      "leave_types", "leave_requests", "review_cycles", "reviews", "one_on_ones", "assets", "licences", "licence_assignments", "budgets", "expense_requests",
      "memories", "memory_revisions", "ai_budgets", "agent_runs", "agent_approvals", "ai_eval_runs", "wiki_reviews", "alerts", "briefings", "studio_drafts", "access_requests", "data_policies", "sso_connections", "sso_states", "scim_tokens", "saved_reports", "report_schedules", "billing_accounts", "billing_invoices", "mcp_servers", "custom_apps", "custom_app_versions", "custom_app_shares", "custom_app_rows", "cost_centres", "vendors", "purchase_orders", "invoices", "crm_leads", "crm_customers", "crm_opportunities", "crm_contracts", "crm_onboarding_items", "chat_channels", "chat_members", "chat_messages", "chat_reactions", "chat_files", "chat_pins", "chat_saved", "chat_link_previews", "chat_message_links", "task_followers", "task_saved_views", "task_agent_runs",
      "record_files", "crm_contacts", "crm_activities", "crm_followups", "crm_products", "crm_quotes", "crm_quote_lines", "purchase_order_lines", "invoice_lines", "expense_lines", "crm_invoices", "crm_invoice_lines", "asset_events", "asset_maintenance", "licence_events", "sprint_changes", "briefing_schedules", "briefing_shares", "tenant_settings",
      "mail_domains", "mailboxes", "mailbox_members", "mail_folders", "mail_threads", "mail_messages", "mail_attachments", "mail_outbound", "mail_reply_drafts", "mail_uploads", "mail_suppressions", "mail_thread_notes", "mail_entity_links",
      "portfolios", "portfolio_projects", "portfolio_goals", "project_templates", "project_risks", "project_status_reports", "project_members", "project_goals", "project_comments", "skills", "person_skills", "employment_history",
      "integrations", "integration_states", "integration_apps", "tenant_setup", "document_formats", "document_counters", "sso_tests", "sso_domains", "integration_log", "external_events", "transcript_consents", "meeting_transcripts", "terms_acceptances",
      "support_sessions", "support_views", "support_repairs", "ai_feature_settings", "ai_limits", "ai_limit_warnings", "member_preferences", "ai_proposals", "ai_proposal_steps", "ai_proposal_approvals", "document_templates", "client_documents", "crm_response_targets",
      // Operations rebuild (V64-V66). fx_rates is global reference data with no tenant_id, so it is not listed.
      "request_events", "one_on_one_points", "one_on_one_private_notes", "finance_settings", "fx_rate_overrides", "approval_tiers", "approval_steps",
      // Wiki blocks (V72)
      "wiki_mentions", "wiki_reminders");

  private Workspace a;
  private Workspace b;
  private UUID tenantA;
  private UUID tenantB;

  @BeforeAll
  void twoWorkspaces() {
    a = signUp("iso-a");
    b = signUp("iso-b");
    a.owner().post("/api/v1/departments", Map.of("name", "A secret department"));
    b.owner().post("/api/v1/departments", Map.of("name", "B secret department"));
    a.owner().post("/api/v1/invitations", Map.of("email", "pending@a.example.com"));
    tenantA = UUID.fromString(a.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
    tenantB = UUID.fromString(b.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
  }

  // --- Through the API ---------------------------------------------------------------------------

  @Test
  void everyTableWithATenantIdIsCoveredByRowLevelSecurity() throws SQLException {
    var missing = new java.util.ArrayList<String>();
    try (var c = ownerConnection(); var s = c.createStatement(); var rs = s.executeQuery("""
        select c.relname, c.relrowsecurity from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
        where n.nspname = 'public' and c.relkind = 'r'""")) {
      while (rs.next()) {
        if (!rs.getBoolean(2) || !TENANT_TABLES.contains(rs.getString(1))) missing.add(rs.getString(1));
      }
    }
    assertThat(missing).as("tables with tenant_id lacking RLS or missing from TENANT_TABLES").isEmpty();
  }

  @Test
  void aSessionFromOneWorkspaceIsRejectedOnAnother() {
    var replay = browser(a.host());
    replay.post("/api/v1/auth/login", Map.of("email", a.email(), "password", a.password()));
    assertThat(replay.get("/api/v1/auth/me").status()).isEqualTo(200);
    replay.on(b.host());
    // Not a member of b: b answers as a company that doesn't exist (ADR 0052).
    assertThat(replay.get("/api/v1/auth/me").status()).isEqualTo(404);
    assertThat(replay.get("/api/v1/members").status()).isEqualTo(404);
    assertThat(replay.get("/api/v1/departments").status()).isEqualTo(404);
    assertThat(replay.post("/api/v1/departments", Map.of("name", "Planted")).status()).isEqualTo(404);
    assertThat(replay.post("/api/v1/auth/open", Map.of("slug", b.slug())).status()).isEqualTo(404);
    assertThat(b.owner().get("/api/v1/departments").body().toString()).doesNotContain("Planted");
  }

  @Test
  void aTenantSessionIsUselessOnThePlatformHost() {
    var replay = browser(a.host());
    replay.post("/api/v1/auth/login", Map.of("email", a.email(), "password", a.password()));
    replay.on("admin.localhost:3000");
    assertThat(replay.get("/api/v1/platform/tenants").status()).isIn(401, 403);
  }

  @Test
  void aMemberOfOneWorkspaceCantSignInToAnother() {
    // The password is right, so the person signs in; opening b, where they aren't a member, finds nothing (ADR 0052).
    var res = browser(b.host()).post("/api/v1/auth/login", Map.of("email", a.email(), "password", a.password()));
    assertThat(res.status()).isEqualTo(404);
  }

  @Test
  void listsOnlyEverContainTheCurrentWorkspace() {
    assertThat(a.owner().get("/api/v1/departments").body().toString())
        .contains("A secret department").doesNotContain("B secret department");
    assertThat(a.owner().get("/api/v1/members").body().toString()).doesNotContain(b.email());
    assertThat(a.owner().get("/api/v1/audit").body().toString()).doesNotContain(b.slug());
  }

  @Test
  void idsFromAnotherWorkspaceBehaveAsIfTheyDontExist() {
    String bDept = b.owner().get("/api/v1/departments").body().get(0).path("id").asString();
    var res = a.owner().post("/api/v1/departments", Map.of("name", "Child", "parentId", bDept));
    assertThat(res.status()).isIn(400, 403, 404);
    String bTeam = b.owner().post("/api/v1/teams", Map.of("name", "B team", "departmentId", bDept)).text("id");
    String aMember = a.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    assertThat(a.owner().post("/api/v1/teams/" + bTeam + "/members", Map.of("membershipId", aMember)).status())
        .isIn(400, 403, 404);
  }

  @Test
  void unknownAndMalformedHostsAreRefused() {
    // A company's old address is an unknown host: no host name names a company (ADR 0052).
    assertThat(browserOnHost(a.host()).get("/api/v1/auth/csrf").status()).isEqualTo(404);
    assertThat(browserOnHost(a.host()).post("/api/v1/auth/login", Map.of("email", a.email(), "password", a.password())).status()).isEqualTo(404);
    assertThat(browserOnHost("nobody-here.localhost").get("/api/v1/auth/csrf").status()).isEqualTo(404);
    assertThat(browser("nobody-here.localhost").get("/api/v1/members").status()).isEqualTo(404);
    assertThat(browser("evil.example").get("/api/v1/auth/csrf").status()).isEqualTo(404);
    assertThat(browser("x." + a.host()).get("/api/v1/auth/csrf").status()).isEqualTo(404);
  }

  // --- At the database ---------------------------------------------------------------------------

  @Test
  void withNoTenantSetTheAppRoleSeesNothing() throws SQLException {
    try (var c = appConnection(); var s = c.createStatement()) {
      for (String table : TENANT_TABLES) {
        try (var rs = s.executeQuery("select count(*) from " + table)) {
          rs.next();
          assertThat(rs.getLong(1)).as(table).isZero();
        }
      }
    }
  }

  @Test
  void withTenantASetTheAppRoleSeesOnlyTenantA() throws SQLException {
    try (var c = appConnection()) {
      c.setAutoCommit(false);
      try (var set = c.prepareStatement("select set_config('app.tenant_id', ?, true)")) {
        set.setString(1, tenantA.toString());
        set.execute();
      }
      try (var s = c.createStatement()) {
        for (String table : TENANT_TABLES) {
          try (var rs = s.executeQuery("select count(*) from " + table + " where tenant_id <> '" + tenantA + "'")) {
            rs.next();
            assertThat(rs.getLong(1)).as(table).isZero();
          }
        }
        try (var rs = s.executeQuery("select count(*) from departments")) {
          rs.next();
          assertThat(rs.getLong(1)).isPositive();
        }
      }
      c.rollback();
    }
  }

  @Test
  void theAppRoleCantWriteIntoAnotherTenant() throws SQLException {
    try (var c = appConnection()) {
      c.setAutoCommit(false);
      try (var set = c.prepareStatement("select set_config('app.tenant_id', ?, true)")) {
        set.setString(1, tenantA.toString());
        set.execute();
      }
      try (var ins = c.prepareStatement("""
          insert into departments (id, tenant_id, organisation_id, name)
          select gen_random_uuid(), ?, organisation_id, 'Smuggled' from departments limit 1""")) {
        ins.setObject(1, tenantB);
        assertThatThrownBy(ins::executeUpdate).isInstanceOf(SQLException.class).hasMessageContaining("row-level security");
      }
      c.rollback();
    }
  }

  @Test
  void crossTenantReferencesAreRefusedEvenWhenRowsAreGuessed() throws SQLException {
    // Foreign keys ignore row-level security; the composite (tenant_id, id) keys close that gap.
    UUID bDept;
    try (var c = ownerConnection(); var s = c.prepareStatement("select id from departments where tenant_id = ? limit 1")) {
      s.setObject(1, tenantB);
      try (var rs = s.executeQuery()) {
        rs.next();
        bDept = rs.getObject(1, UUID.class);
      }
    }
    try (var c = appConnection()) {
      c.setAutoCommit(false);
      try (var set = c.prepareStatement("select set_config('app.tenant_id', ?, true)")) {
        set.setString(1, tenantA.toString());
        set.execute();
      }
      try (var ins = c.prepareStatement("""
          insert into teams (id, tenant_id, department_id, name) values (gen_random_uuid(), ?, ?, 'Squatter')""")) {
        ins.setObject(1, tenantA);
        ins.setObject(2, bDept);
        assertThatThrownBy(ins::executeUpdate).isInstanceOf(SQLException.class).hasMessageContaining("foreign key");
      }
      c.rollback();
    }
  }

  @Test
  void theAppRoleCantRewriteOrDeleteTheAuditLog() throws SQLException {
    try (var c = appConnection()) {
      c.setAutoCommit(false);
      try (var set = c.prepareStatement("select set_config('app.tenant_id', ?, true)")) {
        set.setString(1, tenantA.toString());
        set.execute();
      }
      try (var s = c.createStatement()) {
        assertThatThrownBy(() -> s.executeUpdate("update audit_log set action = 'nothing'"))
            .isInstanceOf(SQLException.class).hasMessageContaining("permission denied");
      }
      c.rollback();
      try (var s = c.createStatement()) {
        assertThatThrownBy(() -> s.executeUpdate("delete from audit_log"))
            .isInstanceOf(SQLException.class).hasMessageContaining("permission denied");
      }
      c.rollback();
    }
  }

  @Test
  void theAppRoleCantSwitchOffRowLevelSecurity() throws SQLException {
    try (var c = appConnection(); var s = c.createStatement()) {
      assertThatThrownBy(() -> s.execute("alter table departments disable row level security"))
          .isInstanceOf(SQLException.class);
      assertThatThrownBy(() -> s.execute("set row_security = off; select * from departments"))
          .isInstanceOf(SQLException.class);
    }
  }
}
