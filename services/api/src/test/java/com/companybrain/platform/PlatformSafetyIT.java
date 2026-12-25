package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.companybrain.shared.Mailer;
import com.companybrain.storage.ObjectStore;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.sql.Connection;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/** ADR 0041: who may do what, the separate database login, the staff audit log, second approval, holds, deletion and owner exports. */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=safety-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.file-removal-poll-millis=3600000",
    "cb.platform.require-mfa=false"})
class PlatformSafetyIT extends IntegrationTest {
  private static final String HOST = "admin.localhost:3000";
  private static final String PASSWORD = "a long platform password";
  private static final String OWNER = "safety-owner@companybrain.test";
  private static final String WHY = "Asked for in ticket 42";

  @MockitoBean Mailer mailer;
  @MockitoBean ObjectStore store;
  @Autowired StaffAccounts accounts;
  @Autowired FileRemovals files;
  @Autowired com.companybrain.identity.Passwords passwords;
  @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

  private final Map<String, String> lastMail = new ConcurrentHashMap<>();
  private final List<String> parked = new ArrayList<>();

  /** Other test classes share this database and have their own Owners; park them so "the only Owner" means what it says. */
  @BeforeEach
  void onlyOurOwner() throws Exception {
    when(mailer.send(anyString(), anyString(), anyString())).thenAnswer(i -> {
      lastMail.put(i.getArgument(0), i.getArgument(2));
      return true;
    });
    when(store.enabled()).thenReturn(true);
    try (var c = ownerConnection(); var st = c.createStatement();
        var rs = st.executeQuery("update platform.staff set disabled_at = now() where disabled_at is null and email <> '" + OWNER + "' returning id")) {
      while (rs.next()) parked.add(rs.getString(1));
    }
  }

  @AfterEach
  void unpark() throws Exception {
    for (String id : parked) sql("update platform.staff set disabled_at = null where id = '" + id + "'");
  }

  private void sql(String statement) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.execute(statement);
    }
  }

  private long count(String query) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery(query)) {
      rs.next();
      return rs.getLong(1);
    }
  }

  private Browser signIn(String email) {
    var b = browser(HOST);
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", email, "password", PASSWORD)).text("next")).isEqualTo("done");
    return b;
  }

  /** A signed-in staff member with the given role, created straight in the database. */
  private record Member(UUID id, String email, Browser browser) {}

  private Member staff(StaffRole role) {
    String email = unique(role.key().replace('_', '-')) + "@companybrain.test";
    UUID id = accounts.create(email, "Sam " + role.key(), passwords.hash(PASSWORD), role);
    return new Member(id, email, signIn(email));
  }

  private String idOf(String slug) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery("select id from tenants where slug = '" + slug + "'")) {
      rs.next();
      return rs.getString(1);
    }
  }

  // --- Roles ------------------------------------------------------------------------------------

  @Test
  void everyConsoleEndpointEnforcesEveryRole() {
    var wrong = new ArrayList<String>();
    int checked = 0;
    for (var role : StaffRole.values()) {
      var who = staff(role);
      for (var e : mappings.getHandlerMethods().entrySet()) {
        for (String path : e.getKey().getPatternValues()) {
          if (!path.startsWith("/api/v1/platform/") || path.startsWith("/api/v1/platform/auth/")) continue;
          String method = e.getKey().getMethodsCondition().getMethods().iterator().next().name();
          var needs = e.getValue().getMethodAnnotation(StaffOnly.class);
          if (needs == null) {
            wrong.add(method + " " + path + " doesn't say what it needs");
            continue;
          }
          var res = who.browser().raw(method, path.replaceAll("\\{[^}]+}", UUID.randomUUID().toString()), method.equals("GET") || method.equals("DELETE") ? null : Map.of());
          boolean refused = res.status() == 403;
          if (refused == role.may(needs.value()) || res.status() == 401 || res.status() >= 500) wrong.add(role + " " + method + " " + path + " -> " + res.status());
          checked++;
        }
      }
    }
    assertThat(wrong).isEmpty();
    assertThat(checked).isGreaterThan(100);
  }

  @Test
  void aRoleChangeOrADisabledAccountAppliesToTheNextRequest() {
    var owner = signIn(OWNER);
    var support = staff(StaffRole.SUPPORT);
    assertThat(support.browser().get("/api/v1/platform/tenants").status()).isEqualTo(200);
    assertThat(owner.put("/api/v1/platform/staff/" + support.id() + "/role", Map.of("role", "billing", "reason", WHY)).status()).isEqualTo(200);
    assertThat(support.browser().get("/api/v1/platform/tenants").status()).isEqualTo(401);
    var again = signIn(support.email());
    assertThat(again.get("/api/v1/platform/auth/me").text("role")).isEqualTo("billing");
    assertThat(owner.post("/api/v1/platform/staff/" + support.id() + "/disable", Map.of("reason", WHY)).status()).isEqualTo(200);
    assertThat(again.get("/api/v1/platform/tenants").status()).isEqualTo(401);
    owner.withHeader("X-Forwarded-For", "6.6.6.6, 203.0.113.9").post("/api/v1/platform/staff/" + support.id() + "/sessions/end", Map.of("reason", WHY));
    assertThat(owner.get("/api/v1/platform/audit?q=sessions_ended").body().get(0).path("ip").asString()).isEqualTo("203.0.113.9");
    assertThat(browser(HOST).post("/api/v1/platform/auth/login", Map.of("email", support.email(), "password", PASSWORD)).status()).isEqualTo(401);
    assertThat(owner.get("/api/v1/platform/audit?q=" + support.email()).body().toString()).contains("staff.role_changed").contains("staff.disabled").contains("staff.sign_in_failed");
  }

  // --- The database login --------------------------------------------------------------------------

  @Test
  void theConsoleLoginReadsNoContentAndTheAppLoginCantTouchStaffOrDeleteAWorkspace() throws Exception {
    var readable = new ArrayList<String>();
    try (var c = platformConnection(); var st = c.createStatement(); var rs = st.executeQuery("""
        select table_schema || '.' || table_name from information_schema.tables
        where table_schema = 'public' and has_table_privilege(current_user, format('%I.%I', table_schema, table_name), 'select,insert,update,delete')""")) {
      while (rs.next()) readable.add(rs.getString(1));
    }
    assertThat(readable).containsExactly("public.tenants");
    refused(platformConnection(), "select * from users");
    refused(platformConnection(), "select cb_delete_tenant(gen_random_uuid())");
    refused(platformConnection(), "update platform.audit set reason = 'x'");
    refused(platformConnection(), "delete from platform.audit");
    refused(platformConnection(), "delete from platform.deletion_records");
    refused(appConnection(), "select * from platform.staff");
    refused(appConnection(), "select * from platform.audit");
    refused(appConnection(), "select * from platform.abuse_reports");
    refused(appConnection(), "select * from platform.pauses");
    refused(platformConnection(), "select * from terms_acceptances");
    refused(appConnection(), "delete from tenants");
    for (String call : List.of("cb_delete_tenant(gen_random_uuid())", "cb_erase_tenant(gen_random_uuid())", "cb_tenant_files(gen_random_uuid())",
        "cb_tenant_owners(gen_random_uuid())", "cb_platform_audit(gen_random_uuid(), gen_random_uuid(), 'x', 'x', '{}')",
        "cb_dead_events(1, null)", "cb_retry_events(null, null)", "cb_mail_health(gen_random_uuid())", "cb_integration_health(null)", "cb_mail_send_stats()",
        "cb_outbox_counts()", "cb_support_grants(gen_random_uuid())", "cb_support_sessions(gen_random_uuid())",
        "cb_support_views(gen_random_uuid(), gen_random_uuid())", "cb_support_request(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x', 'x')",
        "cb_support_start(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x')")) {
      refused(appConnection(), "select * from " + call);
    }
  }

  private static void refused(Connection connection, String statement) throws Exception {
    try (var c = connection; var st = c.createStatement()) {
      assertThatThrownBy(() -> st.execute(statement)).as(statement).hasMessageContaining("permission denied");
    }
  }

  // --- Suspension, holds and deletion -----------------------------------------------------------------

  @Test
  void cancellingADeletionPutsTheWorkspaceBackAsItWas() throws Exception {
    var owner = signIn(OWNER);
    for (boolean suspendedBefore : List.of(false, true)) {
      var ws = signUp("sf-undo");
      String t = "/api/v1/platform/tenants/" + idOf(ws.slug());
      if (suspendedBefore) owner.post(t + "/suspend", Map.of("reason", WHY));
      assertThat(owner.post(t + "/deletion", Map.of("reason", WHY)).status()).isEqualTo(204);
      assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(403);
      assertThat(owner.post(t + "/reactivate", Map.of("reason", WHY)).text("code")).isEqualTo("deletion_scheduled");
      assertThat(owner.post(t + "/deletion/cancel", Map.of("reason", WHY)).status()).isEqualTo(204);
      assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(suspendedBefore ? 403 : 200);
      if (!suspendedBefore) {
        // The workspace sees what happened to it, without the staff member's private reason.
        assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("platform.deletion_requested").contains("platform.deletion_cancelled").doesNotContain(WHY);
      }
    }
  }

  @Test
  void deletionNeedsTheGracePeriodNoHoldAndASecondOwnerThenLeavesOnlyItsRecord() throws Exception {
    var first = signIn(OWNER);
    var second = staff(StaffRole.OWNER);
    var doomed = signUp("sf-del");
    var kept = signUp("sf-keep");
    kept.owner().post("/api/v1/work/projects", Map.of("key", "KEP", "name", "Kept project"));
    doomed.owner().post("/api/v1/work/projects", Map.of("key", "DEL", "name", "Doomed project"));
    String id = idOf(doomed.slug());
    String t = "/api/v1/platform/tenants/" + id;
    var ask = Map.of("confirm", doomed.slug(), "reason", WHY);

    // Files from chat, and from mail (which used to be left behind).
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.execute("set session_replication_role = replica"); // skips foreign keys: only the file keys matter here
      st.execute("insert into chat_files (id, tenant_id, channel_id, uploaded_by, name, content_type, size, storage_key) values (gen_random_uuid(), '" + id
          + "', gen_random_uuid(), gen_random_uuid(), 'a.txt', 'text/plain', 1, '" + id + "/chat/a')");
      st.execute("insert into mail_attachments (id, tenant_id, message_id, file_name, content_type, size_bytes, storage_key) values (gen_random_uuid(), '" + id
          + "', gen_random_uuid(), 'b.txt', 'text/plain', 1, '" + id + "/mail/b')");
    }

    assertThat(first.post(t + "/delete", ask).text("code")).isEqualTo("not_scheduled");
    assertThat(first.post(t + "/hold", Map.of("reason", "Court order 7")).status()).isEqualTo(204);
    assertThat(first.post(t + "/deletion", Map.of("reason", WHY)).text("code")).isEqualTo("legal_hold");
    String lift = first.post(t + "/hold/lift", Map.of("reason", WHY)).text("id");
    assertThat(first.post("/api/v1/platform/approvals/" + lift + "/approve", Map.of()).text("code")).isEqualTo("second_owner_needed");
    assertThat(second.browser().post("/api/v1/platform/approvals/" + lift + "/approve", Map.of()).status()).isEqualTo(200);

    assertThat(first.post(t + "/deletion", Map.of("reason", WHY)).status()).isEqualTo(204);
    assertThat(first.post(t + "/delete", Map.of("confirm", "wrong", "reason", WHY)).text("code")).isEqualTo("confirm_mismatch");
    sql("update tenants set deletion_requested_at = now() - interval '29 days' where id = '" + id + "'");
    assertThat(first.post(t + "/delete", ask).text("code")).isEqualTo("grace_period");
    sql("update tenants set deletion_requested_at = now() - interval '31 days' where id = '" + id + "'");
    var asked = first.post(t + "/delete", ask);
    assertThat(asked.status()).isEqualTo(202);
    assertThat(first.post(t + "/delete", ask).text("code")).isEqualTo("already_requested");
    assertThat(lastMail.get(second.email())).contains(doomed.slug()).contains(WHY).contains("/approvals");

    // Everything is checked again at the moment of deletion: a hold placed since then still stops it.
    first.post(t + "/hold", Map.of("reason", "Court order 8"));
    String approve = "/api/v1/platform/approvals/" + asked.text("id") + "/approve";
    assertThat(second.browser().post(approve, Map.of()).text("code")).isEqualTo("legal_hold");
    sql("update platform.legal_holds set lifted_at = now() where workspace_id = '" + id + "'");

    doThrow(new IllegalStateException("storage is down")).when(store).delete(any());
    assertThat(second.browser().post(approve, Map.of()).status()).isEqualTo(200);
    assertThat(count("select count(*) from tenants where id = '" + id + "'")).isZero();
    assertThat(count("select count(*) from memberships where tenant_id = '" + id + "'")).isZero();
    assertThat(count("select count(*) from projects where tenant_id = '" + id + "'")).isZero();
    assertThat(count("select count(*) from users where email = '" + doomed.email() + "'")).isZero();
    assertThat(kept.owner().get("/api/v1/work/projects").body().toString()).contains("Kept project");

    // Storage was down: both files are still queued, and go once it is back.
    files.run();
    assertThat(count("select count(*) from platform.file_removals where storage_key like '" + id + "%'")).isEqualTo(2);
    doNothing().when(store).delete(any());
    sql("update platform.file_removals set next_attempt_at = now()");
    files.run();
    verify(store, org.mockito.Mockito.atLeastOnce()).delete(id + "/mail/b");
    assertThat(count("select count(*) from platform.file_removals where storage_key like '" + id + "%'")).isZero();

    var record = first.get("/api/v1/platform/deletions").body().toString();
    assertThat(record).contains(doomed.slug()).contains(WHY).contains("Sam owner");
    assertThat(first.get("/api/v1/platform/audit?workspace=" + id).body().toString()).contains("workspace.deleted").contains("workspace.hold_placed").contains("127.0.0.1");
  }

  @Test
  void aLoginSharedWithAnotherWorkspaceSurvivesTheDeletion() throws Exception {
    var first = signUp("sf-one");
    var second = signUp("sf-two");
    invite(first, "shared@" + first.slug() + ".example.com", "member", null);
    sql("insert into memberships (id, tenant_id, user_id, kind) select gen_random_uuid(), '" + idOf(second.slug()) + "', id, 'member' from users where email = 'shared@"
        + first.slug() + ".example.com'");
    try (var c = platformConnection(); var st = c.createStatement(); var rs = st.executeQuery("select cb_erase_tenant('" + idOf(first.slug()) + "')")) {
      rs.next();
      assertThat(rs.getLong(1)).isEqualTo(1); // the owner only
    }
    assertThat(count("select count(*) from users where email = 'shared@" + first.slug() + ".example.com'")).isEqualTo(1);
  }

  // --- One Owner alone, and the last Owner ---------------------------------------------------------------

  @Test
  void theOnlyOwnerWaitsADayAndTheLastOwnerStays() throws Exception {
    var owner = signIn(OWNER);
    var support = staff(StaffRole.SUPPORT);
    String me = owner.get("/api/v1/platform/auth/me").text("id");
    assertThat(owner.post("/api/v1/platform/staff/" + me + "/disable", Map.of("reason", WHY)).text("code")).isEqualTo("last_owner");
    assertThat(owner.put("/api/v1/platform/staff/" + me + "/role", Map.of("role", "support", "reason", WHY)).text("code")).isEqualTo("last_owner");

    var promote = owner.put("/api/v1/platform/staff/" + support.id() + "/role", Map.of("role", "owner", "reason", WHY));
    String id = promote.body().path("approval").path("id").asString();
    assertThat(promote.body().path("approval").path("needsSecond").asBoolean()).isFalse();
    String approve = "/api/v1/platform/approvals/" + id + "/approve";
    assertThat(owner.post(approve, Map.of()).text("code")).isEqualTo("still_waiting");
    assertThat(support.browser().post(approve, Map.of()).status()).isEqualTo(403);
    sql("update platform.approvals set ready_at = now() - interval '1 minute' where id = '" + id + "'");
    assertThat(owner.post(approve, Map.of()).status()).isEqualTo(200);
    var promoted = signIn(support.email());
    assertThat(promoted.get("/api/v1/platform/auth/me").text("role")).isEqualTo("owner");

    // Two Owners: removing one can't wait for the person it is about, so it waits a day, and either can cancel.
    var remove = owner.post("/api/v1/platform/staff/" + support.id() + "/disable", Map.of("reason", WHY)).body().path("approval");
    assertThat(remove.path("needsSecond").asBoolean()).isFalse();
    assertThat(promoted.post("/api/v1/platform/approvals/" + remove.path("id").asString() + "/cancel", Map.of()).text("status")).isEqualTo("cancelled");
    assertThat(owner.post("/api/v1/platform/approvals/" + remove.path("id").asString() + "/approve", Map.of()).text("code")).isEqualTo("not_waiting");
  }

  // --- Export on request ----------------------------------------------------------------------------------

  @Test
  void anExportLinkGoesToTheOwnersAndOnlyAnOwnerCanOpenItEvenWhileSuspended() throws Exception {
    var staff = signIn(OWNER);
    var ws = signUp("sf-exp");
    String member = "kofi@" + ws.slug() + ".example.com";
    invite(ws, member, "member", null);
    String t = "/api/v1/platform/tenants/" + idOf(ws.slug());
    staff.post(t + "/suspend", Map.of("reason", WHY));
    var sent = staff.post(t + "/export-link", Map.of("reason", WHY));
    assertThat(sent.status()).isEqualTo(200);
    assertThat(sent.body().toString()).doesNotContain("token");
    assertThat(lastMail.getOrDefault(member, "")).doesNotContain("workspace-export");
    String token = lastMail.get(ws.email()).replaceAll("(?s).*workspace-export\\?token=([^\\s]+).*", "$1");

    var open = new HashMap<String, Object>(Map.of("token", token, "email", ws.email(), "password", ws.password()));
    var root = browser("localhost");
    var zip = root.postForText("/api/v1/export-links/open", open);
    assertThat(zip.status()).isEqualTo(200);
    assertThat(zip.text()).startsWith("PK").contains("members.jsonl");
    open.put("password", "not the password");
    assertThat(root.post("/api/v1/export-links/open", open).status()).isEqualTo(401);
    assertThat(root.post("/api/v1/export-links/open", Map.of("token", token, "email", member, "password", "another long password")).status()).isEqualTo(401);
    open.put("password", ws.password());
    assertThat(browser(HOST).post("/api/v1/export-links/open", open).status()).isEqualTo(404);
    sql("update platform.export_links set expires_at = now()");
    assertThat(root.post("/api/v1/export-links/open", open).text("code")).isEqualTo("invalid_link");
  }
}
