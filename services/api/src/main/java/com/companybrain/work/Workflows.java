package com.companybrain.work;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Workflows: the ordered statuses a project's tasks move through (ADR 0018). Each status has a
 * kind, and everything that asks "is it finished?" reads the kind. All writes to a task's status
 * and kind go through here or {@link Tasks}, which asks this class to resolve the key.
 */
@Service
@Transactional
public class Workflows {
  static final List<String> KINDS = List.of("backlog", "unstarted", "started", "completed", "canceled");
  /** Where a task lands when its kind is missing from a workflow, in order of preference. */
  private static final Map<String, List<String>> FALLBACK = Map.of(
      "backlog", List.of("backlog", "unstarted", "started"),
      "unstarted", List.of("unstarted", "backlog", "started"),
      "started", List.of("started", "unstarted", "backlog"),
      "completed", List.of("completed"),
      "canceled", List.of("canceled"));

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final ProjectAccess access;
  private final AuditLog audit;
  private final Outbox outbox;
  private final SearchIndex search;

  Workflows(JdbcClient jdbc, PermissionService permissions, ProjectAccess access, AuditLog audit, Outbox outbox, SearchIndex search) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.access = access;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
  }

  public record WorkflowStatus(
      String key,
      String name,
      @Schema(allowableValues = {"backlog", "unstarted", "started", "completed", "canceled"}) String kind) {}

  public record Workflow(UUID id, String name, @Nullable UUID departmentId, @Nullable String departmentName, boolean isDefault,
      List<WorkflowStatus> statuses) {}

  /** A status in a save request; no key means a new status. */
  public record StatusInput(@Nullable String key, String name,
      @Schema(allowableValues = {"backlog", "unstarted", "started", "completed", "canceled"}) String kind) {}

  /** Where the tasks of a removed status go. */
  public record StatusMove(String key, String moveTo) {}

  // ---- Reading ----------------------------------------------------------------------------

  /** The workspace's default workflow, created the first time it is needed. */
  public UUID ensureDefault() {
    var found = jdbc.sql("select id from workflows where is_default").query(UUID.class).optional();
    if (found.isPresent()) return found.get();
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into workflows (id, tenant_id, name, is_default) values (?, ?, 'Default', true)").params(id, TenantContext.require()).update();
    int pos = 1;
    for (String[] s : new String[][] {{"backlog", "Backlog", "backlog"}, {"todo", "To do", "unstarted"}, {"in_progress", "In progress", "started"},
        {"in_review", "In review", "started"}, {"done", "Done", "completed"}, {"cancelled", "Cancelled", "canceled"}}) {
      insertStatus(id, s[0], s[1], s[2], pos++);
    }
    return id;
  }

  private void insertStatus(UUID workflowId, String key, String name, String kind, int position) {
    jdbc.sql("insert into workflow_statuses (id, tenant_id, workflow_id, key, name, kind, position) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), workflowId, key, name, kind, position).update();
  }

  /** The workflow a department's projects use: its own, else the workspace default. */
  public UUID workflowFor(@Nullable UUID departmentId) {
    UUID dflt = ensureDefault();
    if (departmentId == null) return dflt;
    return jdbc.sql("select id from workflows where department_id = ?").param(departmentId).query(UUID.class).optional().orElse(dflt);
  }

  List<WorkflowStatus> statusesOf(UUID workflowId) {
    return jdbc.sql("select key, name, kind from workflow_statuses where workflow_id = ? order by position").param(workflowId)
        .query((rs, n) -> new WorkflowStatus(rs.getString(1), rs.getString(2), rs.getString(3))).list();
  }

  /** The status with this key in the project's workflow, if it has one. */
  Optional<WorkflowStatus> resolve(UUID projectId, String key) {
    return jdbc.sql("""
            select s.key, s.name, s.kind from workflow_statuses s join projects p on p.workflow_id = s.workflow_id
            where p.id = ? and s.key = ?""").params(projectId, key)
        .query((rs, n) -> new WorkflowStatus(rs.getString(1), rs.getString(2), rs.getString(3))).optional();
  }

  /** The key a new task starts in: the first unstarted status, else the first one. */
  String initialKey(UUID projectId) {
    return jdbc.sql("""
            select s.key from workflow_statuses s join projects p on p.workflow_id = s.workflow_id
            where p.id = ? order by (s.kind = 'unstarted') desc, s.position limit 1""").param(projectId).query(String.class).single();
  }

  public List<WorkflowStatus> statusesOfProject(UUID projectId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("""
            select s.key, s.name, s.kind from workflow_statuses s join projects p on p.workflow_id = s.workflow_id
            where p.id = ? order by s.position""").param(projectId)
        .query((rs, n) -> new WorkflowStatus(rs.getString(1), rs.getString(2), rs.getString(3))).list();
  }

  public List<Workflow> list() {
    CurrentUser.require();
    ensureDefault();
    return jdbc.sql("""
            select w.id, w.name, w.department_id, d.name, w.is_default from workflows w
            left join departments d on d.id = w.department_id order by w.is_default desc, lower(d.name)""")
        .query((rs, n) -> new Workflow(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
            rs.getBoolean(5), statusesOf(rs.getObject(1, UUID.class)))).list();
  }

  // ---- Changing ---------------------------------------------------------------------------

  private Scope scopeOf(UUID workflowId) {
    var dept = jdbc.sql("select department_id from workflows where id = ?").param(workflowId)
        .query((rs, n) -> Optional.ofNullable(rs.getObject(1, UUID.class))).optional();
    if (dept.isEmpty()) throw ApiException.notFound("That workflow doesn't exist.");
    UUID d = dept.get().orElse(null);
    return d == null ? Scope.TENANT : Scope.department(d);
  }

  private void requireAdmin(Scope scope) {
    permissions.require(Principal.membership(CurrentUser.require().membershipId()), Permissions.ORG_MANAGE, scope);
  }

  /** Gives a department its own workflow, starting as a copy of the default. */
  public Workflow createForDepartment(UUID departmentId) {
    requireAdmin(Scope.department(departmentId));
    String name = jdbc.sql("select name from departments where id = ?").param(departmentId).query(String.class).optional()
        .orElseThrow(() -> ApiException.notFound("That department doesn't exist."));
    if (jdbc.sql("select count(*) from workflows where department_id = ?").param(departmentId).query(Integer.class).single() > 0) {
      throw ApiException.conflict("workflow_exists", "That department already has its own workflow.");
    }
    UUID dflt = ensureDefault();
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into workflows (id, tenant_id, name, department_id) values (?, ?, ?, ?)")
        .params(id, TenantContext.require(), name, departmentId).update();
    int pos = 1;
    for (WorkflowStatus s : statusesOf(dflt)) insertStatus(id, s.key(), s.name(), s.kind(), pos++);
    audit.record("work.workflow_created", "workflow", id, Map.of("department", name));
    outbox.publish("work.workflow_changed", Map.of("workflowId", id));
    return list().stream().filter(w -> w.id().equals(id)).findFirst().orElseThrow();
  }

  /** Replaces a workflow's statuses. Statuses with tasks in them need somewhere for those tasks to go. */
  public Workflow save(UUID workflowId, @Nullable String name, List<StatusInput> statuses, @Nullable List<StatusMove> moves) {
    requireAdmin(scopeOf(workflowId));
    var wanted = validate(statuses);
    var existing = new HashMap<String, WorkflowStatus>();
    for (WorkflowStatus s : statusesOf(workflowId)) existing.put(s.key(), s);
    var kept = new LinkedHashSet<String>();
    for (StatusInput s : wanted) if (s.key() != null && existing.containsKey(s.key())) kept.add(s.key());
    var moveTo = new HashMap<String, String>();
    if (moves != null) for (StatusMove m : moves) moveTo.put(m.key(), m.moveTo());

    // Tasks in removed statuses move first, so nothing is left pointing at a status that is going away.
    for (String key : existing.keySet()) {
      if (kept.contains(key)) continue;
      int using = jdbc.sql("select count(*) from tasks t join projects p on p.id = t.project_id where p.workflow_id = ? and t.status = ?")
          .params(workflowId, key).query(Integer.class).single();
      if (using == 0) continue;
      String target = moveTo.get(key);
      if (target == null || !kept.contains(target)) {
        throw ApiException.conflict("status_in_use", using + " task" + (using == 1 ? "" : "s") + " use \"" + existing.get(key).name()
            + "\". Choose where they should go.");
      }
      String kind = wanted.stream().filter(w -> target.equals(w.key())).findFirst().orElseThrow().kind();
      moveTasks(workflowId, key, target, kind);
    }
    jdbc.sql("delete from workflow_statuses where workflow_id = ? and not (key = any(?))").params(workflowId, kept.toArray(new String[0])).update();

    var taken = new LinkedHashSet<>(kept);
    int pos = 1;
    for (StatusInput s : wanted) {
      String key = s.key() != null && existing.containsKey(s.key()) ? s.key() : uniqueKey(s.name(), taken);
      taken.add(key);
      if (existing.containsKey(key)) {
        jdbc.sql("update workflow_statuses set name = ?, kind = ?, position = ? where workflow_id = ? and key = ?")
            .params(s.name().strip(), s.kind(), pos, workflowId, key).update();
        if (!existing.get(key).kind().equals(s.kind())) {
          jdbc.sql("""
                  update tasks t set status_kind = ?, completed_at = case when ? = 'completed' then coalesce(t.completed_at, now()) end
                  from projects p where p.id = t.project_id and p.workflow_id = ? and t.status = ?""")
              .params(s.kind(), s.kind(), workflowId, key).update();
        }
      } else {
        insertStatus(workflowId, key, s.name().strip(), s.kind(), pos);
      }
      pos++;
    }
    if (name != null && !name.isBlank()) jdbc.sql("update workflows set name = ? where id = ?").params(name.strip(), workflowId).update();
    jdbc.sql("update workflows set updated_at = now() where id = ?").param(workflowId).update();
    reindex(workflowId);
    audit.record("work.workflow_changed", "workflow", workflowId, Map.of("statuses", wanted.size()));
    outbox.publish("work.workflow_changed", Map.of("workflowId", workflowId));
    return list().stream().filter(w -> w.id().equals(workflowId)).findFirst().orElseThrow();
  }

  /** Removes a department's workflow; its projects go back to the default, tasks mapped by kind. */
  public void deleteForDepartment(UUID workflowId) {
    Scope scope = scopeOf(workflowId);
    if (scope.type() == Scope.Type.TENANT) throw ApiException.badRequest("default_workflow", "The default workflow can't be deleted.");
    requireAdmin(scope);
    UUID dflt = ensureDefault();
    for (UUID project : jdbc.sql("select id from projects where workflow_id = ?").param(workflowId).query(UUID.class).list()) {
      remapProject(project, dflt);
    }
    jdbc.sql("delete from workflows where id = ?").param(workflowId).update();
    audit.record("work.workflow_deleted", "workflow", workflowId, Map.of());
    outbox.publish("work.workflow_changed", Map.of("workflowId", dflt));
  }

  /**
   * Points a project at another workflow and maps its tasks: the same key if the new workflow has
   * it, otherwise the first status of the same kind. Each change is written to the task's history.
   */
  void remapProject(UUID projectId, UUID newWorkflowId) {
    UUID current = jdbc.sql("select workflow_id from projects where id = ?").param(projectId).query(UUID.class).single();
    if (current.equals(newWorkflowId)) return;
    var target = statusesOf(newWorkflowId);
    UUID actor = CurrentUser.require().membershipId();
    var pairs = jdbc.sql("select distinct status from tasks where project_id = ?").param(projectId).query(String.class).list();
    var oldKinds = new HashMap<String, String>();
    for (WorkflowStatus s : statusesOf(current)) oldKinds.put(s.key(), s.kind());
    for (String key : pairs) {
      String kind = oldKinds.getOrDefault(key, "unstarted");
      WorkflowStatus dest = target.stream().filter(s -> s.key().equals(key) && s.kind().equals(kind)).findFirst()
          .or(() -> FALLBACK.get(kind).stream().flatMap(k -> target.stream().filter(s -> s.kind().equals(k)).limit(1)).findFirst())
          .orElseThrow(() -> ApiException.badRequest("no_matching_status", "The new workflow has no status for " + kind + " tasks."));
      jdbc.sql("""
              insert into task_events (id, tenant_id, task_id, actor_id, field, old_value, new_value)
              select gen_random_uuid(), ?, t.id, ?, 'status', ?, ? from tasks t where t.project_id = ? and t.status = ? and t.status <> ?""")
          .params(TenantContext.require(), actor, key, dest.key(), projectId, key, dest.key()).update();
      jdbc.sql("""
              update tasks set status = ?, status_kind = ?, completed_at = case when ? = 'completed' then coalesce(completed_at, now()) end
              where project_id = ? and status = ?""").params(dest.key(), dest.kind(), dest.kind(), projectId, key).update();
    }
    jdbc.sql("update projects set workflow_id = ?, updated_at = now() where id = ?").params(newWorkflowId, projectId).update();
    search.refreshProject(projectId);
  }

  private void moveTasks(UUID workflowId, String from, String to, String toKind) {
    UUID actor = CurrentUser.require().membershipId();
    jdbc.sql("""
            insert into task_events (id, tenant_id, task_id, actor_id, field, old_value, new_value)
            select gen_random_uuid(), ?, t.id, ?, 'status', ?, ? from tasks t join projects p on p.id = t.project_id
            where p.workflow_id = ? and t.status = ?""").params(TenantContext.require(), actor, from, to, workflowId, from).update();
    jdbc.sql("""
            update tasks t set status = ?, status_kind = ?, completed_at = case when ? = 'completed' then coalesce(t.completed_at, now()) end
            from projects p where p.id = t.project_id and p.workflow_id = ? and t.status = ?""")
        .params(to, toKind, toKind, workflowId, from).update();
  }

  private void reindex(UUID workflowId) {
    for (UUID project : jdbc.sql("select id from projects where workflow_id = ?").param(workflowId).query(UUID.class).list()) {
      search.refreshProject(project);
    }
  }

  private List<StatusInput> validate(@Nullable List<StatusInput> statuses) {
    if (statuses == null || statuses.size() < 2 || statuses.size() > 20) {
      throw ApiException.badRequest("bad_statuses", "A workflow has 2 to 20 statuses.");
    }
    var names = new LinkedHashSet<String>();
    var kinds = new LinkedHashSet<String>();
    var keys = new LinkedHashSet<String>();
    for (StatusInput s : statuses) {
      String n = s.name() == null ? "" : s.name().strip();
      if (n.isEmpty() || n.length() > 40) throw ApiException.badRequest("bad_status_name", "Name each status in 40 characters or fewer.");
      if (!names.add(n.toLowerCase(Locale.ROOT))) throw ApiException.badRequest("duplicate_status", "Two statuses are both called \"" + n + "\".");
      if (!KINDS.contains(s.kind())) throw ApiException.badRequest("bad_kind", "Unknown kind of status.");
      if (s.key() != null && !keys.add(s.key())) throw ApiException.badRequest("duplicate_status", "A status appears twice.");
      kinds.add(s.kind());
    }
    if (!kinds.contains("completed") || !kinds.contains("canceled") || !(kinds.contains("unstarted") || kinds.contains("backlog"))) {
      throw ApiException.badRequest("missing_kind",
          "Keep at least one \"not started\" or backlog status, one done and one cancelled, so tasks can start and finish.");
    }
    return statuses;
  }

  private static String uniqueKey(String name, Set<String> taken) {
    String base = name.strip().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "_").replaceAll("^_+|_+$", "");
    if (base.isEmpty() || !Character.isLetter(base.charAt(0))) base = "s_" + base;
    if (base.length() > 36) base = base.substring(0, 36);
    String key = base;
    for (int i = 2; taken.contains(key); i++) key = base + "_" + i;
    return key;
  }
}
