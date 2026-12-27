package com.companybrain.work;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.Repaired;
import com.companybrain.shared.SupportContext;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * The work repairs a workspace can let support make (ADR 0050): restore an archived project, move a task to another status, reassign
 * someone's open tasks, and change a project's workspace-wide access. Only on projects support can see (shared with the workspace), and
 * only from a support session the workspace allowed the repair for; the support module checks that before calling. A repair does not
 * notify followers or start workflow rules: it is recorded in the task's history, the workspace's audit log and the session's changes.
 */
@Service
public class WorkRepairs {
  public record RepairProject(UUID id, String key, String name, OffsetDateTime archivedAt) {}

  public record RepairSharedProject(UUID id, String key, String name, String workspaceAccess) {}

  public record RepairPerson(UUID id, String name) {}

  private final JdbcClient jdbc;
  private final Workflows workflows;
  private final AuditLog audit;
  private final SearchIndex search;
  private final Outbox outbox;

  WorkRepairs(JdbcClient jdbc, Workflows workflows, AuditLog audit, SearchIndex search, Outbox outbox) {
    this.jdbc = jdbc;
    this.workflows = workflows;
    this.audit = audit;
    this.search = search;
    this.outbox = outbox;
  }

  private static void requireRepair(String repair) {
    if (!SupportContext.current().map(s -> s.mayRepair(repair)).orElse(false)) {
      throw ApiException.forbidden("The workspace hasn't allowed this repair.");
    }
  }

  private record Project(String key, String name, String access, boolean archived) {}

  /** A project shared with the workspace; private ones stay out of support's reach, so they are "not found". */
  private Project visible(UUID id) {
    var p = jdbc.sql("select key, name, workspace_access, archived_at is not null from projects where id = ?").param(id)
        .query((rs, n) -> new Project(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBoolean(4))).optional()
        .orElseThrow(() -> ApiException.notFound("That project doesn't exist."));
    if ("none".equals(p.access())) throw ApiException.notFound("That project doesn't exist.");
    return p;
  }

  public List<RepairProject> archivedProjects() {
    requireRepair("restore");
    return jdbc.sql("""
            select id, key, name, archived_at from projects where archived_at is not null and workspace_access <> 'none'
            order by archived_at desc limit 200""")
        .query((rs, n) -> new RepairProject(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class))).list();
  }

  public List<RepairSharedProject> sharedProjects() {
    requireRepair("sharing");
    return jdbc.sql("select id, key, name, workspace_access from projects where workspace_access <> 'none' and archived_at is null order by lower(name) limit 500")
        .query((rs, n) -> new RepairSharedProject(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4))).list();
  }

  /** Active members, for reassigning. */
  public List<RepairPerson> people() {
    requireRepair("workflow");
    return jdbc.sql("""
            select m.id, u.name from memberships m join users u on u.id = m.user_id
            where m.status = 'active' and m.kind = 'member' order by lower(u.name) limit 2000""")
        .query((rs, n) -> new RepairPerson(rs.getObject(1, UUID.class), rs.getString(2))).list();
  }

  public Repaired restoreProject(UUID id) {
    requireRepair("restore");
    var p = visible(id);
    if (!p.archived()) throw ApiException.conflict("not_archived", "This project isn't archived.");
    jdbc.sql("update projects set archived_at = null, updated_at = now() where id = ?").param(id).update();
    audit.record("work.project_restored", "project", id, Map.of("by", "support"));
    search.refreshProject(id);
    outbox.publish("work.project_changed", Map.of("projectId", id));
    return new Repaired("project", id, "Restored the project " + p.key() + " " + p.name(), Map.of("archived", true), Map.of("archived", false));
  }

  public Repaired projectAccess(UUID id, @Nullable String level) {
    requireRepair("sharing");
    if (level == null || !Projects.WORKSPACE_LEVELS.contains(level)) throw ApiException.badRequest("bad_access", "Choose none, viewer, commenter or editor.");
    var p = visible(id);
    if (p.access().equals(level)) throw ApiException.conflict("unchanged", "The project already has that access.");
    jdbc.sql("update projects set workspace_access = ?, updated_at = now() where id = ?").params(level, id).update();
    audit.record("work.project_shared", "project", id, Map.of("workspaceAccess", level, "by", "support"));
    search.refreshProject(id);
    outbox.publish("work.project_changed", Map.of("projectId", id));
    return new Repaired("project", id, "Changed who in the workspace can see " + p.key() + " " + p.name(),
        Map.of("workspaceAccess", p.access()), Map.of("workspaceAccess", level));
  }

  private record Task(UUID projectId, String key, String title, String status, String kind) {}

  private Task task(UUID id) {
    var t = jdbc.sql("""
            select t.project_id, p.key || '-' || t.number, t.title, t.status, t.status_kind from tasks t join projects p on p.id = t.project_id
            where t.id = ?""").param(id)
        .query((rs, n) -> new Task(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5))).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
    visible(t.projectId());
    return t;
  }

  public Repaired taskStatus(UUID id, @Nullable String status) {
    requireRepair("workflow");
    var t = task(id);
    if (status == null || status.isBlank()) throw ApiException.badRequest("bad_status", "Choose a status.");
    var target = workflows.resolve(t.projectId(), status).orElseThrow(() -> ApiException.badRequest("bad_status", "This project has no status \"" + status + "\"."));
    if (status.equals(t.status())) throw ApiException.conflict("unchanged", "The task already has that status.");
    jdbc.sql("update tasks set status = ?, status_kind = ?, completed_at = case when ? = 'completed' then coalesce(completed_at, now()) end, updated_at = now() where id = ?")
        .params(status, target.kind(), target.kind(), id).update();
    event(id, "status", t.status(), status);
    audit.record("work.task_moved", "task", id, Map.of("from", t.status(), "to", status, "by", "support"));
    search.refreshTask(id);
    outbox.publish("work.task_changed", Map.of("projectId", t.projectId(), "taskId", id));
    return new Repaired("task", id, "Moved " + t.key() + " " + t.title() + " to " + target.name(), Map.of("status", t.status()), Map.of("status", status));
  }

  /** Moves everyone's open tasks from one person to another, in one project or every project support can see. */
  public Repaired reassign(@Nullable UUID from, @Nullable UUID to, @Nullable UUID projectId) {
    requireRepair("workflow");
    if (from == null || to == null || from.equals(to)) throw ApiException.badRequest("bad_people", "Choose two different people.");
    String fromName = name(from).orElseThrow(() -> ApiException.badRequest("bad_people", "That person isn't in this workspace."));
    boolean active = jdbc.sql("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'").param(to).query(Integer.class).single() > 0;
    if (!active) throw ApiException.badRequest("bad_people", "Tasks can only go to an active member.");
    String toName = name(to).orElseThrow();
    String scope = "";
    if (projectId != null) scope = " " + visible(projectId).key();
    var moved = jdbc.sql("""
            update tasks t set assignee_id = :to, updated_at = now()
            from projects p
            where p.id = t.project_id and p.workspace_access <> 'none'
              and (cast(:project as text) is null or p.id = cast(cast(:project as text) as uuid))
              and t.assignee_type = 'membership' and t.assignee_id = :from and t.status_kind not in ('completed', 'canceled')
            returning t.id, t.project_id, p.key || '-' || t.number""")
        .params(params(to, from, projectId))
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)}).list();
    if (moved.isEmpty()) throw ApiException.conflict("nothing_to_move", fromName + " has no open tasks there.");
    var keys = moved.stream().map(r -> (String) r[2]).sorted().toList();
    for (var r : moved) {
      event((UUID) r[0], "assignee", fromName, toName);
      search.refreshTask((UUID) r[0]);
      outbox.publish("work.task_changed", Map.of("projectId", r[1], "taskId", r[0]));
    }
    audit.record("work.tasks_reassigned", "membership", from, Map.of("to", to.toString(), "tasks", keys.size(), "by", "support"));
    return new Repaired("membership", from, "Reassigned " + keys.size() + (keys.size() == 1 ? " open task" : " open tasks") + scope + " from " + fromName + " to " + toName,
        Map.of("assignee", fromName, "tasks", keys), Map.of("assignee", toName, "tasks", keys));
  }

  private static Map<String, Object> params(UUID to, UUID from, @Nullable UUID project) {
    var m = new HashMap<String, Object>();
    m.put("to", to);
    m.put("from", from);
    m.put("project", project == null ? null : project.toString());
    return m;
  }

  private java.util.Optional<String> name(UUID membershipId) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(membershipId).query(String.class).optional();
  }

  /** The task's history line: no person in the workspace made the change, so it has no actor and reads "Company Brain support". */
  private void event(UUID taskId, String field, @Nullable String oldValue, @Nullable String newValue) {
    jdbc.sql("insert into task_events (id, tenant_id, task_id, actor_id, field, old_value, new_value) values (?, ?, ?, null, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), taskId, field, oldValue, newValue).update();
  }
}
