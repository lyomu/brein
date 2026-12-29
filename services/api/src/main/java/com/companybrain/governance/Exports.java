package com.companybrain.governance;

import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Exports. The workspace export is for owners and covers shared organisational records only: it leaves out private
 * messages, private pages, personal AI history, private memories, HR reviews and every connected-account secret. A person
 * can always export their own data.
 */
@Service
@Transactional
public class Exports {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  /** Table, then a condition that keeps out anything private. */
  private static final Map<String, String> WORKSPACE_TABLES = new LinkedHashMap<>();
  static {
    for (String t : new String[] {"organisations", "departments", "teams", "team_members", "locations", "employee_profiles", "roles", "role_permissions",
        "role_assignments", "projects", "milestones", "tasks", "task_comments", "task_events", "task_dependencies", "task_checklist_items", "time_entries",
        "workflows", "workflow_statuses", "project_documents", "sprints", "releases", "goals", "key_results", "key_result_links", "meetings",
        "meeting_agenda_items", "meeting_actions", "decisions", "decision_tasks", "forms", "requests", "request_comments", "request_events", "assets", "licences",
        "licence_assignments", "budgets", "expense_requests", "approval_tiers", "approval_steps", "fx_rate_overrides", "automation_rules", "agents", "audit_log",
        "chat_channels"}) {
      WORKSPACE_TABLES.put(t, "true");
    }
    WORKSPACE_TABLES.put("chat_channels", "kind = 'channel' and not is_private");
    WORKSPACE_TABLES.put("wiki_pages", "workspace_access <> 'none' and not draft");
    WORKSPACE_TABLES.put("memories", "scope = 'workspace'");
    WORKSPACE_TABLES.put("calendars", "kind <> 'personal'");
  }

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;

  Exports(JdbcClient jdbc, PermissionService permissions, AuditLog audit) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
  }

  /** Writes the workspace archive to a temporary file and returns it. The caller streams it and deletes it. */
  public Path workspace() {
    if (!DataPolicies.isOwner(permissions)) throw ApiException.forbidden("Only an owner can export the workspace.");
    Path file = write();
    audit.record("governance.workspace_exported", "workspace", TenantContext.require(), Map.of());
    return file;
  }

  /** For an owner who opened an export link instead of signing in. The caller has checked who they are, and runs this as their workspace. */
  public Path workspaceByLink(UUID ownerUserId, String ownerName) {
    Path file = write();
    audit.recordAs("user", ownerUserId, ownerName, "governance.workspace_exported", "workspace", TenantContext.require(), Map.of("via", "export link"));
    return file;
  }

  private Path write() {
    includeTrashedTasks();
    try {
      Path file = Files.createTempFile("workspace-export-", ".zip");
      try (OutputStream raw = Files.newOutputStream(file); ZipOutputStream zip = new ZipOutputStream(raw)) {
        put(zip, "README.txt", readme());
        var members = jdbc.sql("""
                select m.id, u.name, u.email, m.kind, m.status, m.created_at from memberships m join users u on u.id = m.user_id order by m.created_at""")
            .query((rs, n) -> {
              var row = new LinkedHashMap<String, Object>();
              row.put("id", rs.getObject(1, UUID.class)); row.put("name", rs.getString(2)); row.put("email", rs.getString(3));
              row.put("kind", rs.getString(4)); row.put("status", rs.getString(5)); row.put("joined", String.valueOf(rs.getObject(6)));
              return row;
            }).list();
        zip.putNextEntry(new ZipEntry("members.jsonl"));
        for (var m : members) zip.write((JSON.writeValueAsString(m) + "\n").getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
        for (var e : WORKSPACE_TABLES.entrySet()) {
          zip.putNextEntry(new ZipEntry(e.getKey() + ".jsonl"));
          var rows = jdbc.sql("select (to_jsonb(t) - 'state' - 'ydoc')::text from " + e.getKey() + " t where " + e.getValue()).query(String.class).list();
          for (String r : rows) zip.write((r + "\n").getBytes(StandardCharsets.UTF_8));
          zip.closeEntry();
        }
      }
      return file;
    } catch (IOException ex) {
      throw new IllegalStateException(ex);
    }
  }

  private static void put(ZipOutputStream zip, String name, String text) throws IOException {
    zip.putNextEntry(new ZipEntry(name));
    zip.write(text.getBytes(StandardCharsets.UTF_8));
    zip.closeEntry();
  }

  /**
   * Tasks in the trash are still held, so exports include them, with deleted_at set, and their comments and time stay
   * consistent with them (B1-3). Only for this transaction.
   */
  private void includeTrashedTasks() {
    jdbc.sql("select set_config('cb.task_trash', 'on', true)").query(String.class).single();
  }

  private static String readme() {
    return """
        Company Brain workspace export
        One file per kind of record, one JSON object per line.

        Included: people (name, email, status), organisation structure, roles, projects and tasks, goals, meetings, decisions,
        service requests, assets and budgets, automation rules, agents, shared wiki pages (workspace-visible only), workspace
        memories, shared calendars, public chat channels (not their messages), and the audit log. Tasks in the trash are
        included until they are removed for good, with deleted_at set.

        Left out on purpose: private and direct messages, chat message text, private wiki pages, personal calendars, personal
        AI conversations and drafts, private memories, performance reviews and one-to-ones, notifications, and every secret
        (passwords, connected-account tokens, signing keys).
        """;
  }

  /** The signed-in person's own data, as one JSON document. */
  public Map<String, Object> mine() {
    UUID me = CurrentUser.require().membershipId();
    includeTrashedTasks();
    var out = new LinkedHashMap<String, Object>();
    out.put("exportedFor", CurrentUser.require().name());
    out.put("profile", list("select (to_jsonb(p))::text from employee_profiles p where membership_id = ?", me));
    out.put("tasksCreatedByMe", list("select (to_jsonb(t) - 'document')::text from tasks t where created_by = ?", me));
    out.put("tasksAssignedToMe", list("select (to_jsonb(t) - 'document')::text from tasks t where assignee_type = 'membership' and assignee_id = ?", me));
    out.put("taskComments", list("select (to_jsonb(c))::text from task_comments c where author_id = ?", me));
    out.put("chatMessages", list("select (to_jsonb(c) - 'document')::text from chat_messages c where author_id = ? and deleted_at is null", me));
    out.put("wikiPagesCreated", list("select jsonb_build_object('id', id, 'title', title, 'createdAt', created_at)::text from wiki_pages where created_by = ?", me));
    out.put("memories", list("select (to_jsonb(m))::text from memories m where created_by = ?", me));
    out.put("notifications", list("select (to_jsonb(n))::text from notifications n where recipient_id = ?", me));
    out.put("assistantConversations", list("select jsonb_build_object('id', id, 'title', title, 'createdAt', created_at)::text from ai_conversations where membership_id = ?", me));
    out.put("auditEntriesAboutMe", list("select (to_jsonb(a))::text from audit_log a where actor_id = ?", CurrentUser.require().id()));
    audit.record("governance.personal_export", "membership", me, Map.of());
    return out;
  }

  private List<Object> list(String sql, UUID me) {
    var rows = new ArrayList<Object>();
    for (String json : jdbc.sql(sql).param(me).query(String.class).list()) rows.add(JSON.readTree(json));
    return rows;
  }
}
