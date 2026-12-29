package com.companybrain.work;

import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Tasks and subtasks inside a project. A task's level is its project's: viewers read, commenters
 * comment, editors create and change, owners do everything. Every change is written to the task's
 * history, tells open screens, and refreshes search.
 */
@Service
@Transactional
public class Tasks {
  static final int MAX_DEPTH = 3;

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final Outbox outbox;
  private final SearchIndex search;
  private final Notifications notifications;
  private final Idempotency idempotency;
  private final Workflows workflows;
  private final TaskExtras extras;
  private final com.companybrain.automation.Automation automation;
  private final TaskFollowers followers;
  private final org.springframework.beans.factory.ObjectProvider<TaskAgents> agents;
  private final com.companybrain.files.RecordFiles files;
  private final TaskTrash trash;
  private final CommentAssignments assignments;

  Tasks(JdbcClient jdbc, ProjectAccess access, Outbox outbox, SearchIndex search, Notifications notifications, Idempotency idempotency,
      Workflows workflows, @org.springframework.context.annotation.Lazy TaskExtras extras,
      com.companybrain.automation.Automation automation, TaskFollowers followers,
      org.springframework.beans.factory.ObjectProvider<TaskAgents> agents,
      @org.springframework.context.annotation.Lazy com.companybrain.files.RecordFiles files, TaskTrash trash,
      CommentAssignments assignments) {
    this.trash = trash;
    this.assignments = assignments;
    this.followers = followers;
    this.agents = agents;
    this.files = files;
    this.automation = automation;
    this.extras = extras;
    this.workflows = workflows;
    this.jdbc = jdbc;
    this.access = access;
    this.outbox = outbox;
    this.search = search;
    this.notifications = notifications;
    this.idempotency = idempotency;
  }

  public record WorkTask(
      UUID id,
      UUID projectId,
      String projectKey,
      String projectName,
      int number,
      String key,
      @Nullable UUID parentId,
      String title,
      String description,
      String status,
      int priority,
      @Schema(allowableValues = {"membership", "agent"}) @Nullable String assigneeType,
      @Nullable UUID assigneeId,
      @Nullable String assigneeName,
      @Nullable LocalDate dueDate,
      double position,
      List<String> labels,
      UUID createdBy,
      String createdByName,
      int subtaskCount,
      int subtasksDone,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String access,
      Instant createdAt,
      Instant updatedAt,
      @Nullable Instant completedAt,
      @Nullable UUID milestoneId,
      @Nullable String milestoneName,
      int blockedByCount,
      String statusName,
      @Schema(allowableValues = {"backlog", "unstarted", "started", "completed", "canceled"}) String statusKind,
      @Schema(allowableValues = {"task", "story", "bug", "epic"}) String kind,
      @Nullable LocalDate startDate,
      @Nullable UUID sprintId,
      @Nullable String sprintName,
      int commentCount,
      int fileCount) {}

  /**
   * A comment on a task. A comment can be given to one person (B1-4): assigneeCanOpen is false once
   * they leave or lose access to the project, so someone can give it to another person.
   */
  public record WorkComment(UUID id, UUID authorId, String authorName, String body, Instant createdAt, @Nullable Instant editedAt,
      @Nullable UUID assigneeId, @Nullable String assigneeName, boolean assigneeCanOpen, @Nullable Instant resolvedAt,
      @Nullable String resolvedByName) {}

  /** What a new task can also start with. */
  public record NewTaskExtras(@Nullable @Schema(allowableValues = {"membership", "agent"}) String assigneeType,
      @Nullable @Schema(allowableValues = {"task", "story", "bug", "epic"}) String kind, @Nullable LocalDate startDate,
      @Nullable UUID milestoneId, @Nullable UUID sprintId) {
    static final NewTaskExtras NONE = new NewTaskExtras(null, null, null, null, null);
  }

  /**
   * Which of a project's tasks to list; empty lists mean "any". Assignees are member or agent ids, or
   * "me" and "none". Every condition must hold.
   */
  public record Filter(@Nullable String q, List<String> statuses, List<String> assignees, List<Integer> priorities, List<String> kinds,
      List<String> labels, @Nullable LocalDate dueFrom, @Nullable LocalDate dueTo) {
    static final Filter NONE = new Filter(null, List.of(), List.of(), List.of(), List.of(), List.of(), null, null);
  }

  /** One line of "what changed": the latest change to a task. */
  public record WorkActivity(UUID id, String actorName, String taskKey, String taskTitle, String projectName, String field,
      @Nullable String oldValue, @Nullable String newValue, Instant createdAt) {}

  public record WorkTaskEvent(UUID id, String actorName, String field, @Nullable String oldValue, @Nullable String newValue, Instant createdAt) {}

  /** What to change on a task; absent fields stay as they are. */
  public record Patch(@Nullable String title, @Nullable String description, @Nullable String status, @Nullable Integer priority,
      @Nullable UUID assigneeId, boolean clearAssignee, @Nullable LocalDate dueDate, boolean clearDueDate, @Nullable List<String> labels,
      @Nullable UUID milestoneId, boolean clearMilestone, @Nullable String assigneeType, @Nullable String kind, @Nullable UUID sprintId,
      boolean clearSprint, @Nullable LocalDate startDate, boolean clearStartDate) {
    /** The original fields only, for callers that change nothing else. */
    Patch(@Nullable String title, @Nullable String description, @Nullable String status, @Nullable Integer priority,
        @Nullable UUID assigneeId, boolean clearAssignee, @Nullable LocalDate dueDate, boolean clearDueDate, @Nullable List<String> labels,
        @Nullable UUID milestoneId, boolean clearMilestone) {
      this(title, description, status, priority, assigneeId, clearAssignee, dueDate, clearDueDate, labels, milestoneId, clearMilestone,
          null, null, null, false, null, false);
    }
  }

  private static final String SELECT = """
      select t.id, t.project_id, p.key, p.name, t.number, t.parent_id, t.title, t.description, t.status, t.priority,
             t.assignee_type, t.assignee_id, coalesce(au.name, ag.name), t.due_date, t.position, t.labels,
             t.created_by, cu.name, t.created_at, t.updated_at, t.completed_at,
             (select count(*) from tasks s where s.parent_id = t.id),
             (select count(*) from tasks s where s.parent_id = t.id and s.status_kind = 'completed'),
             t.milestone_id, ml.name,
             (select count(*) from task_dependencies d join tasks b on b.id = d.blocker_id
               where d.blocked_id = t.id and b.status_kind not in ('completed', 'canceled')),
             coalesce(ws.name, t.status), t.status_kind, t.kind, t.start_date, t.sprint_id, sp.name,
             (select count(*) from task_comments c where c.task_id = t.id),
             (select count(*) from record_files f where f.subject_type = 'task' and f.subject_id = t.id)
      from tasks t
      left join milestones ml on ml.id = t.milestone_id
      left join sprints sp on sp.id = t.sprint_id
      join projects p on p.id = t.project_id
      left join workflow_statuses ws on ws.workflow_id = p.workflow_id and ws.key = t.status
      join memberships cm on cm.id = t.created_by join users cu on cu.id = cm.user_id
      left join memberships am on t.assignee_type = 'membership' and am.id = t.assignee_id left join users au on au.id = am.user_id
      left join agents ag on t.assignee_type = 'agent' and ag.id = t.assignee_id""";

  private WorkTask row(java.sql.ResultSet rs, UUID me) throws java.sql.SQLException {
    UUID projectId = rs.getObject(2, UUID.class);
    String level = access.of(projectId, me).map(ProjectAccess.Level::relation).orElse("viewer");
    String key = rs.getString(3) + "-" + rs.getInt(5);
    var labels = rs.getArray(16) == null ? List.<String>of() : List.of((String[]) rs.getArray(16).getArray());
    return new WorkTask(rs.getObject(1, UUID.class), projectId, rs.getString(3), rs.getString(4), rs.getInt(5), key,
        rs.getObject(6, UUID.class), rs.getString(7), rs.getString(8), rs.getString(9), rs.getInt(10), rs.getString(11),
        rs.getObject(12, UUID.class), rs.getString(13), rs.getObject(14, LocalDate.class), rs.getDouble(15), labels,
        rs.getObject(17, UUID.class), rs.getString(18), rs.getInt(22), rs.getInt(23), level,
        rs.getObject(19, OffsetDateTime.class).toInstant(), rs.getObject(20, OffsetDateTime.class).toInstant(),
        rs.getObject(21, OffsetDateTime.class) == null ? null : rs.getObject(21, OffsetDateTime.class).toInstant(),
        rs.getObject(24, UUID.class), rs.getString(25), rs.getInt(26), rs.getString(27), rs.getString(28), rs.getString(29),
        rs.getObject(30, LocalDate.class), rs.getObject(31, UUID.class), rs.getString(32), rs.getInt(33), rs.getInt(34));
  }

  private UUID projectOf(UUID taskId) {
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }

  // ---- Reading ----------------------------------------------------------------------------

  /** A project's tasks, optionally by status, assignee or parent (use {@code topLevel} for tasks that are not subtasks). */
  @Transactional(readOnly = true)
  public List<WorkTask> list(UUID projectId, @Nullable String status, @Nullable UUID assigneeId, @Nullable UUID parentId, boolean topLevel) {
    return list(projectId, status, assigneeId, parentId, topLevel, Filter.NONE);
  }

  @Transactional(readOnly = true)
  public List<WorkTask> list(UUID projectId, @Nullable String status, @Nullable UUID assigneeId, @Nullable UUID parentId, boolean topLevel, Filter f) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.VIEWER, true);
    var sql = new StringBuilder(SELECT).append(" where t.project_id = :project");
    var params = new java.util.HashMap<String, Object>();
    params.put("project", projectId);
    if (status != null) {
      sql.append(" and t.status = :status");
      params.put("status", status);
    }
    if (assigneeId != null) {
      sql.append(" and t.assignee_id = :assignee");
      params.put("assignee", assigneeId);
    }
    if (parentId != null) {
      sql.append(" and t.parent_id = :parent");
      params.put("parent", parentId);
    } else if (topLevel) sql.append(" and t.parent_id is null");
    filter(f, me.membershipId(), sql, params);
    sql.append(" order by t.position, t.number");
    return jdbc.sql(sql.toString()).params(params).query((rs, n) -> row(rs, me.membershipId())).list();
  }

  private static final int MAX_FILTER_VALUES = 50;

  /** Adds the filter's conditions. Values are bound, never written into the SQL. */
  private static void filter(Filter f, UUID me, StringBuilder sql, Map<String, Object> params) {
    if (f.q() != null && !f.q().isBlank()) {
      String q = f.q().strip().toLowerCase(java.util.Locale.ROOT);
      if (q.length() > 200) throw ApiException.badRequest("bad_query", "Search for something shorter.");
      sql.append(" and (strpos(lower(t.title), :q) > 0 or strpos(lower(t.description), :q) > 0 or strpos(lower(p.key || '-' || t.number), :q) > 0)");
      params.put("q", q);
    }
    for (var list : List.of(f.statuses(), f.assignees(), f.priorities(), f.kinds(), f.labels())) {
      if (list.size() > MAX_FILTER_VALUES) throw ApiException.badRequest("bad_filter", "Filter by at most " + MAX_FILTER_VALUES + " values at a time.");
    }
    if (!f.statuses().isEmpty()) {
      sql.append(" and t.status in (:statuses)");
      params.put("statuses", f.statuses());
    }
    if (!f.assignees().isEmpty()) {
      var ids = new ArrayList<UUID>();
      boolean none = false;
      for (String a : f.assignees()) {
        if ("none".equals(a)) none = true;
        else if ("me".equals(a)) ids.add(me);
        else {
          try {
            ids.add(UUID.fromString(a));
          } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("bad_filter", "Filter by people with their id, \"me\" or \"none\".");
          }
        }
      }
      if (ids.isEmpty()) ids.add(new UUID(0, 0));
      sql.append(" and (t.assignee_id in (:assignees)").append(none ? " or t.assignee_id is null)" : ")");
      params.put("assignees", ids);
    }
    if (!f.priorities().isEmpty()) {
      sql.append(" and t.priority in (:priorities)");
      params.put("priorities", f.priorities());
    }
    if (!f.kinds().isEmpty()) {
      sql.append(" and t.kind in (:kinds)");
      params.put("kinds", f.kinds());
    }
    if (!f.labels().isEmpty()) {
      sql.append(" and t.labels && cast(:labels as text[])");
      params.put("labels", f.labels().toArray(new String[0]));
    }
    if (f.dueFrom() != null) {
      sql.append(" and t.due_date >= :dueFrom");
      params.put("dueFrom", f.dueFrom());
    }
    if (f.dueTo() != null) {
      sql.append(" and t.due_date <= :dueTo");
      params.put("dueTo", f.dueTo());
    }
  }

  @Transactional(readOnly = true)
  public WorkTask get(UUID taskId) {
    var me = CurrentUser.require();
    access.require(projectOf(taskId), me.membershipId(), ProjectAccess.VIEWER, true);
    return load(taskId, me.membershipId());
  }

  /** A task by the key people see, such as HIRE-2. A key nobody uses and one the asker can't open read the same. */
  @Transactional(readOnly = true)
  public WorkTask byKey(String key) {
    var me = CurrentUser.require();
    var parts = java.util.regex.Pattern.compile("([A-Za-z][A-Za-z0-9]*)-(\\d{1,9})").matcher(key.strip());
    if (!parts.matches()) throw ApiException.notFound("That task doesn't exist.");
    UUID id = jdbc.sql("select t.id from tasks t join projects p on p.id = t.project_id where p.key = ? and t.number = ?")
        .params(parts.group(1).toUpperCase(java.util.Locale.ROOT), Integer.parseInt(parts.group(2))).query(UUID.class).optional()
        .filter(t -> access.of(projectOf(t), me.membershipId()).isPresent())
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
    return load(id, me.membershipId());
  }

  /** The address of a task's own page. */
  public static String link(String key) {
    return "/work/tasks/" + key;
  }

  /** The task if it exists and the asker can open it; empty otherwise (never throws, safe inside another transaction). */
  @Transactional(readOnly = true)
  public java.util.Optional<WorkTask> find(UUID taskId) {
    var me = CurrentUser.require();
    var project = jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional();
    if (project.isEmpty() || access.of(project.get(), me.membershipId()).isEmpty()) return java.util.Optional.empty();
    return java.util.Optional.of(load(taskId, me.membershipId()));
  }

  private WorkTask load(UUID taskId, UUID me) {
    return jdbc.sql(SELECT + " where t.id = ?").param(taskId).query((rs, n) -> row(rs, me)).single();
  }

  /** Tasks in projects the asker can see whose title or description contains any of the words (letters and digits only). */
  @Transactional(readOnly = true)
  public List<WorkTask> relevant(List<String> words, int limit) {
    var me = CurrentUser.require();
    if (words.isEmpty()) return List.of();
    var params = new java.util.HashMap<String, Object>();
    params.put("me", me.membershipId());
    params.put("member", access.isMember(me.membershipId()));
    var match = new StringBuilder();
    for (int i = 0; i < words.size(); i++) {
      if (i > 0) match.append(" or ");
      match.append("lower(t.title) like :w").append(i).append(" or lower(t.description) like :w").append(i);
      params.put("w" + i, "%" + words.get(i).toLowerCase(java.util.Locale.ROOT) + "%");
    }
    params.put("n", Math.max(1, Math.min(limit, 20)));
    return jdbc.sql(SELECT + " where p.archived_at is null and " + ProjectAccess.visibleTo() + " and (" + match + ") order by t.updated_at desc limit :n")
        .params(params).query((rs, n) -> row(rs, me.membershipId())).list();
  }

  /** Tasks assigned to the asker, in projects they can still see. */
  @Transactional(readOnly = true)
  public List<WorkTask> mine(boolean includeDone) {
    var me = CurrentUser.require();
    return jdbc.sql(SELECT + " where t.assignee_type = 'membership' and t.assignee_id = :me and p.archived_at is null and "
            + ProjectAccess.visibleTo() + (includeDone ? "" : " and t.status_kind not in ('completed', 'canceled')")
            + " order by (t.due_date is null), t.due_date, t.priority desc, t.number")
        .params(Map.of("me", me.membershipId(), "member", access.isMember(me.membershipId())))
        .query((rs, n) -> row(rs, me.membershipId())).list();
  }

  /**
   * The latest change to each task that changed in the last two weeks, newest first, among projects the
   * person can open. Only changes worth a line on the home page: new work, status, owner, dates and priority.
   */
  @Transactional(readOnly = true)
  public List<WorkActivity> recentActivity(int limit) {
    var me = CurrentUser.require();
    return jdbc.sql("""
            select * from (
              select distinct on (e.task_id) e.id, u.name as actor, p.key || '-' || t.number as task_key, t.title, p.name as project,
                     e.field, e.old_value, e.new_value, e.created_at
              from task_events e join tasks t on t.id = e.task_id join projects p on p.id = t.project_id
              join memberships m on m.id = e.actor_id join users u on u.id = m.user_id
              where e.created_at > now() - interval '14 days' and p.archived_at is null
                and e.field in ('created', 'status', 'assignee', 'due date', 'priority') and\s""" + ProjectAccess.visibleTo() + """

              order by e.task_id, e.created_at desc, e.id
            ) latest order by created_at desc, task_key limit :n""")
        .params(Map.of("me", me.membershipId(), "member", access.isMember(me.membershipId()), "n", Math.clamp(limit, 1, 50)))
        .query((rs, n) -> new WorkActivity(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getString(6), rs.getString(7), rs.getString(8), rs.getObject(9, OffsetDateTime.class).toInstant())).list();
  }

  @Transactional(readOnly = true)
  public List<WorkTaskEvent> history(UUID taskId) {
    var me = CurrentUser.require();
    access.require(projectOf(taskId), me.membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("""
            select e.id, coalesce(u.name, 'Company Brain support'), e.field, e.old_value, e.new_value, e.created_at
            from task_events e left join memberships m on m.id = e.actor_id left join users u on u.id = m.user_id
            where e.task_id = ? order by e.created_at, e.id""")
        .param(taskId).query((rs, n) -> new WorkTaskEvent(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
            rs.getString(4), rs.getString(5), rs.getObject(6, OffsetDateTime.class).toInstant())).list();
  }

  // ---- Creating and changing ----------------------------------------------------------------

  public WorkTask create(UUID projectId, String title, @Nullable UUID parentId, @Nullable String description, @Nullable String status,
      @Nullable Integer priority, @Nullable UUID assigneeId, @Nullable LocalDate dueDate, @Nullable List<String> labels,
      @Nullable String idempotencyKey) {
    return create(projectId, title, parentId, description, status, priority, assigneeId, dueDate, labels, idempotencyKey, NewTaskExtras.NONE);
  }

  public WorkTask create(UUID projectId, String title, @Nullable UUID parentId, @Nullable String description, @Nullable String status,
      @Nullable Integer priority, @Nullable UUID assigneeId, @Nullable LocalDate dueDate, @Nullable List<String> labels,
      @Nullable String idempotencyKey, NewTaskExtras x) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    String name = title == null ? "" : title.strip();
    if (name.isEmpty() || name.length() > 300) throw ApiException.badRequest("bad_title", "Give the task a title under 300 characters.");
    String state = status == null ? workflows.initialKey(projectId) : status;
    var resolved = workflows.resolve(projectId, state).orElseThrow(() -> ApiException.badRequest("bad_status", "This project has no status \"" + status + "\"."));
    int prio = priority == null ? 0 : priority;
    if (prio < 0 || prio > 4) throw ApiException.badRequest("bad_priority", "Priority is 0 (none) to 4 (urgent).");
    if (description != null && description.length() > 20_000) throw ApiException.badRequest("bad_description", "Keep the description under 20,000 characters.");
    boolean toAgent = assigneeId != null && "agent".equals(x.assigneeType());
    if (x.kind() != null && !KINDS.contains(x.kind())) throw ApiException.badRequest("bad_kind", "A task is a task, story, bug or epic.");
    String hash = Idempotency.hash(projectId, name, parentId, description, state, prio, assigneeId, dueDate, labels, x.assigneeType(), x.kind(),
        x.startDate(), x.milestoneId(), x.sprintId());
    var earlier = idempotency.existing(idempotencyKey, hash);
    if (earlier.isPresent()) return load(earlier.get(), me.membershipId());

    if (parentId != null) {
      UUID parentProject = jdbc.sql("select project_id from tasks where id = ?").param(parentId).query(UUID.class).optional()
          .orElseThrow(() -> ApiException.notFound("That parent task doesn't exist."));
      if (!parentProject.equals(projectId)) throw ApiException.badRequest("bad_parent", "A subtask stays in its parent's project.");
      if (depth(parentId) >= MAX_DEPTH) throw ApiException.badRequest("too_deep", "Subtasks can go " + MAX_DEPTH + " levels deep.");
    }
    String agentName = null;
    if (toAgent) agentName = agents().requireAssignable(assigneeId);
    else if (assigneeId != null) requireAssignable(assigneeId);
    if (x.milestoneId() != null) requireMilestone(projectId, x.milestoneId());
    if (x.sprintId() != null) requireSprint(projectId, x.sprintId());
    int number = jdbc.sql("update projects set next_number = next_number + 1, updated_at = now() where id = ? returning next_number - 1")
        .param(projectId).query(Integer.class).single();
    double position = jdbc.sql("select coalesce(max(position), 0) + 1 from tasks where project_id = ? and status = ? and parent_id is not distinct from ?")
        .params(projectId, state, parentId).query(Double.class).single();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into tasks (id, tenant_id, project_id, parent_id, number, title, description, status, priority,
                               assignee_type, assignee_id, due_date, position, labels, created_by, completed_at, status_kind)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), projectId, parentId, number, name, description == null ? "" : description.strip(), state, prio,
            assigneeId == null ? null : toAgent ? "agent" : "membership", assigneeId, dueDate, position, cleanLabels(labels).toArray(new String[0]),
            me.membershipId(), "completed".equals(resolved.kind()) ? OffsetDateTime.now() : null, resolved.kind()).update();
    jdbc.sql("update tasks set kind = coalesce(?, kind), start_date = ?, milestone_id = ?, sprint_id = ? where id = ?")
        .params(x.kind(), x.startDate(), x.milestoneId(), x.sprintId(), id).update();
    SprintLog.moved(jdbc, id, null, x.sprintId());
    idempotency.remember(idempotencyKey, hash, id);
    event(id, "created", null, name);
    followers.add(id, me.membershipId());
    var made = load(id, me.membershipId());
    if (!made.description().isEmpty()) followers.mentioned(id, projectId, made.key(), made.title(), null, made.description(), "in");
    if (toAgent) handTo(made, assigneeId, agentName);
    else if (assigneeId != null) {
      followers.add(id, assigneeId);
      notifyAssigned(id, assigneeId);
    }
    changed(projectId, id);
    fire("task.created", id, null, state);
    return load(id, me.membershipId());
  }

  public WorkTask update(UUID taskId, Patch p) {
    var me = CurrentUser.require();
    UUID projectId = projectOf(taskId);
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    var before = load(taskId, me.membershipId());
    if (p.title() != null) {
      String t = p.title().strip();
      if (t.isEmpty() || t.length() > 300) throw ApiException.badRequest("bad_title", "Give the task a title under 300 characters.");
      if (!t.equals(before.title())) {
        jdbc.sql("update tasks set title = ? where id = ?").params(t, taskId).update();
        event(taskId, "title", before.title(), t);
      }
    }
    var changes = new ArrayList<String>();
    var spared = new LinkedHashSet<UUID>();
    if (p.description() != null) {
      if (p.description().length() > 20_000) throw ApiException.badRequest("bad_description", "Keep the description under 20,000 characters.");
      String text = p.description().strip();
      if (!text.equals(before.description())) {
        jdbc.sql("update tasks set description = ? where id = ?").params(text, taskId).update();
        spared.addAll(followers.mentioned(taskId, projectId, before.key(), before.title(), before.description(), text, "in"));
      }
    }
    if (p.status() != null) {
      String moved = setStatus(taskId, before.status(), p.status());
      if (moved != null) changes.add("moved it to " + moved);
    }
    if (p.priority() != null) {
      if (p.priority() < 0 || p.priority() > 4) throw ApiException.badRequest("bad_priority", "Priority is 0 (none) to 4 (urgent).");
      if (p.priority() != before.priority()) {
        jdbc.sql("update tasks set priority = ? where id = ?").params(p.priority(), taskId).update();
        event(taskId, "priority", String.valueOf(before.priority()), String.valueOf(p.priority()));
      }
    }
    String agentTo = null;
    String agentName = null;
    if (p.clearAssignee() && before.assigneeId() != null) {
      jdbc.sql("update tasks set assignee_type = null, assignee_id = null where id = ?").param(taskId).update();
      event(taskId, "assignee", before.assigneeName(), null);
      changes.add("unassigned it");
    } else if (p.assigneeId() != null) {
      boolean toAgent = "agent".equals(p.assigneeType());
      String type = toAgent ? "agent" : "membership";
      if (!p.assigneeId().equals(before.assigneeId()) || !type.equals(before.assigneeType())) {
        String name;
        if (toAgent) name = agentName = agents().requireAssignable(p.assigneeId());
        else {
          requireAssignable(p.assigneeId());
          name = nameOf(p.assigneeId());
        }
        jdbc.sql("update tasks set assignee_type = ?, assignee_id = ? where id = ?").params(type, p.assigneeId(), taskId).update();
        event(taskId, "assignee", before.assigneeName(), name);
        changes.add("assigned it to " + name);
        if (toAgent) agentTo = p.assigneeId().toString();
        else {
          followers.add(taskId, p.assigneeId());
          notifyAssigned(taskId, p.assigneeId());
          spared.add(p.assigneeId());
        }
      }
    }
    if (p.clearDueDate() && before.dueDate() != null) {
      jdbc.sql("update tasks set due_date = null where id = ?").param(taskId).update();
      event(taskId, "due date", String.valueOf(before.dueDate()), null);
      changes.add("removed the due date");
    } else if (p.dueDate() != null && !p.dueDate().equals(before.dueDate())) {
      jdbc.sql("update tasks set due_date = ? where id = ?").params(p.dueDate(), taskId).update();
      event(taskId, "due date", before.dueDate() == null ? null : String.valueOf(before.dueDate()), String.valueOf(p.dueDate()));
      changes.add("set the due date to " + p.dueDate());
    }
    if (p.clearStartDate() && before.startDate() != null) {
      jdbc.sql("update tasks set start_date = null where id = ?").param(taskId).update();
      event(taskId, "start date", String.valueOf(before.startDate()), null);
    } else if (p.startDate() != null && !p.startDate().equals(before.startDate())) {
      jdbc.sql("update tasks set start_date = ? where id = ?").params(p.startDate(), taskId).update();
      event(taskId, "start date", before.startDate() == null ? null : String.valueOf(before.startDate()), String.valueOf(p.startDate()));
    }
    if (p.kind() != null && !p.kind().equals(before.kind())) {
      if (!KINDS.contains(p.kind())) throw ApiException.badRequest("bad_kind", "A task is a task, story, bug or epic.");
      jdbc.sql("update tasks set kind = ? where id = ?").params(p.kind(), taskId).update();
      event(taskId, "type", before.kind(), p.kind());
    }
    if (p.clearSprint() && before.sprintId() != null) {
      jdbc.sql("update tasks set sprint_id = null where id = ?").param(taskId).update();
      SprintLog.moved(jdbc, taskId, before.sprintId(), null);
      event(taskId, "sprint", before.sprintName(), null);
    } else if (p.sprintId() != null && !p.sprintId().equals(before.sprintId())) {
      String name = requireSprint(projectId, p.sprintId());
      jdbc.sql("update tasks set sprint_id = ? where id = ?").params(p.sprintId(), taskId).update();
      SprintLog.moved(jdbc, taskId, before.sprintId(), p.sprintId());
      event(taskId, "sprint", before.sprintName(), name);
    }
    if (p.clearMilestone() && before.milestoneId() != null) {
      jdbc.sql("update tasks set milestone_id = null where id = ?").param(taskId).update();
      event(taskId, "milestone", before.milestoneName(), null);
    } else if (p.milestoneId() != null && !p.milestoneId().equals(before.milestoneId())) {
      String name = requireMilestone(projectId, p.milestoneId());
      jdbc.sql("update tasks set milestone_id = ? where id = ?").params(p.milestoneId(), taskId).update();
      event(taskId, "milestone", before.milestoneName(), name);
    }
    if (p.labels() != null) {
      jdbc.sql("update tasks set labels = ? where id = ?").params(cleanLabels(p.labels()).toArray(new String[0]), taskId).update();
    }
    jdbc.sql("update tasks set updated_at = now() where id = ?").param(taskId).update();
    if (agentTo != null) handTo(load(taskId, me.membershipId()), UUID.fromString(agentTo), agentName);
    tellChanged(before, projectId, changes, spared);
    changed(projectId, taskId);
    return load(taskId, me.membershipId());
  }

  /** Tells followers what changed, in one notification. */
  private void tellChanged(WorkTask task, UUID projectId, List<String> changes, Set<UUID> spared) {
    if (changes.isEmpty()) return;
    followers.tell(task.id(), projectId, NotificationType.TASK_UPDATED, CurrentUser.require().name() + " changed " + task.key() + " " + task.title(),
        String.join(", ", changes), task.key(), spared);
  }

  /** Moves a task to a status and a place in its column (a position between its neighbours). */
  public WorkTask move(UUID taskId, String status, double position) {
    var me = CurrentUser.require();
    UUID projectId = projectOf(taskId);
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    if (!Double.isFinite(position)) throw ApiException.badRequest("bad_position", "That position isn't valid.");
    var before = load(taskId, me.membershipId());
    String moved = setStatus(taskId, before.status(), status);
    jdbc.sql("update tasks set position = ?, updated_at = now() where id = ?").params(position, taskId).update();
    if (moved != null) tellChanged(before, projectId, List.of("moved it to " + moved), Set.of());
    changed(projectId, taskId);
    return load(taskId, me.membershipId());
  }

  /** Deletes a task and its subtasks. The deletion is not kept in the task's own history (it goes with it). */
  public void delete(UUID taskId) {
    var me = CurrentUser.require();
    UUID projectId = projectOf(taskId);
    // To the trash, with its subtasks; restored whole, or removed for good after TaskTrash.KEEP_DAYS (B1-3).
    trash.trash(taskId, projectId);
  }

  // ---- Comments ---------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<WorkComment> comments(UUID taskId) {
    var me = CurrentUser.require();
    UUID projectId = projectOf(taskId);
    access.require(projectId, me.membershipId(), ProjectAccess.VIEWER, true);
    var canOpen = new java.util.HashMap<UUID, Boolean>();
    return jdbc.sql("""
            select c.id, c.author_id, u.name, c.body, c.created_at, c.edited_at, c.assignee_id, au.name, c.resolved_at, ru.name
            from task_comments c join memberships m on m.id = c.author_id join users u on u.id = m.user_id
            left join memberships am on am.id = c.assignee_id left join users au on au.id = am.user_id
            left join memberships rm on rm.id = c.resolved_by left join users ru on ru.id = rm.user_id
            where c.task_id = ? order by c.created_at, c.id""")
        .param(taskId).query((rs, n) -> {
          UUID assignee = rs.getObject(7, UUID.class);
          return new WorkComment(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
              rs.getString(4), rs.getObject(5, OffsetDateTime.class).toInstant(), instant(rs.getObject(6, OffsetDateTime.class)),
              assignee, rs.getString(8), assignee != null && canOpen.computeIfAbsent(assignee, a -> assignments.canOpen(projectId, a)),
              instant(rs.getObject(9, OffsetDateTime.class)), rs.getString(10));
        }).list();
  }

  private static @Nullable Instant instant(@Nullable OffsetDateTime t) {
    return t == null ? null : t.toInstant();
  }

  public WorkComment comment(UUID taskId, String body) {
    return comment(taskId, body, null);
  }

  /**
   * Adds a comment, optionally given to one person (B1-4). That person hears about it once, as a
   * comment given to them, not also as a mention or a new comment.
   */
  public WorkComment comment(UUID taskId, String body, @Nullable UUID assigneeId) {
    var me = CurrentUser.require();
    UUID projectId = projectOf(taskId);
    access.require(projectId, me.membershipId(), ProjectAccess.COMMENTER, false);
    String text = commentText(body);
    if (assigneeId != null) assignments.requireAssignable(projectId, assigneeId);
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into task_comments (id, tenant_id, task_id, author_id, body, assignee_id, assigned_by, assigned_at)
            values (?, ?, ?, ?, ?, ?, ?, case when ? then now() end)""")
        .params(id, TenantContext.require(), taskId, me.membershipId(), text, assigneeId, assigneeId == null ? null : me.membershipId(),
            assigneeId != null).update();
    var task = load(taskId, me.membershipId());
    followers.add(taskId, me.membershipId());
    var skip = assigneeId == null ? java.util.Set.<UUID>of() : java.util.Set.of(assigneeId);
    var told = new java.util.HashSet<>(followers.mentioned(taskId, projectId, task.key(), task.title(), null, text, "in a comment on", skip));
    told.addAll(skip);
    followers.tell(taskId, projectId, NotificationType.TASK_COMMENT, me.name() + " commented on " + task.key() + " " + task.title(),
        followers.snippet(text), task.key(), told);
    if (assigneeId != null) {
      followers.add(taskId, assigneeId);
      assignments.tellAssigned(id, assigneeId);
    }
    outbox.publish("work.task_changed", Map.of("projectId", projectId, "taskId", taskId));
    return comments(taskId).stream().filter(c -> c.id().equals(id)).findFirst().orElseThrow();
  }

  /** Its author corrects a comment. People newly mentioned are told. */
  public WorkComment editComment(UUID commentId, String body) {
    var me = CurrentUser.require();
    var c = commentRow(commentId);
    access.require(c.projectId(), me.membershipId(), ProjectAccess.COMMENTER, false);
    if (!c.authorId().equals(me.membershipId())) throw ApiException.forbidden("Only the person who wrote a comment can change it.");
    String text = commentText(body);
    if (!text.equals(c.body())) {
      jdbc.sql("update task_comments set body = ?, edited_at = now() where id = ?").params(text, commentId).update();
      var task = load(c.taskId(), me.membershipId());
      followers.mentioned(c.taskId(), c.projectId(), task.key(), task.title(), c.body(), text, "in a comment on");
      outbox.publish("work.task_changed", Map.of("projectId", c.projectId(), "taskId", c.taskId()));
    }
    return comments(c.taskId()).stream().filter(x -> x.id().equals(commentId)).findFirst().orElseThrow();
  }

  /** Its author, or one of the project's owners, removes a comment. */
  public void deleteComment(UUID commentId) {
    var me = CurrentUser.require();
    var c = commentRow(commentId);
    String level = access.require(c.projectId(), me.membershipId(), ProjectAccess.COMMENTER, false);
    if (!c.authorId().equals(me.membershipId()) && !ProjectAccess.OWNER.equals(level)) {
      throw ApiException.forbidden("Only the person who wrote a comment, or the project's owners, can remove it.");
    }
    jdbc.sql("delete from task_comments where id = ?").param(commentId).update();
    outbox.publish("work.task_changed", Map.of("projectId", c.projectId(), "taskId", c.taskId()));
  }

  private record CommentRow(UUID taskId, UUID projectId, UUID authorId, String body) {}

  private CommentRow commentRow(UUID commentId) {
    var me = CurrentUser.require().membershipId();
    return jdbc.sql("select c.task_id, t.project_id, c.author_id, c.body from task_comments c join tasks t on t.id = c.task_id where c.id = ?")
        .param(commentId).query((rs, n) -> new CommentRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4)))
        .optional().filter(c -> access.of(c.projectId(), me).isPresent())
        .orElseThrow(() -> ApiException.notFound("That comment doesn't exist."));
  }

  private static String commentText(@Nullable String body) {
    String text = body == null ? "" : body.strip();
    if (text.isEmpty() || text.length() > 20_000) throw ApiException.badRequest("bad_comment", "Write a comment under 20,000 characters.");
    return text;
  }

  // ---- Agents -----------------------------------------------------------------------------

  /** Agents the signed-in person may give tasks to; none when agents are turned off. */
  @Transactional(readOnly = true)
  public List<TaskAgents.AssignableAgent> assignableAgents() {
    var a = agents.getIfAvailable();
    return a == null ? List.of() : a.assignable();
  }

  /** How the agent work this task started is going. */
  @Transactional(readOnly = true)
  public List<TaskAgents.AgentWork> agentWork(UUID taskId) {
    var me = CurrentUser.require();
    access.require(projectOf(taskId), me.membershipId(), ProjectAccess.VIEWER, true);
    var a = agents.getIfAvailable();
    if (a == null) return List.of();
    var runs = jdbc.sql("select run_id from task_agent_runs where task_id = ? order by created_at desc limit 20").param(taskId).query(UUID.class).list();
    return runs.isEmpty() ? List.of() : a.work(runs);
  }

  /** Asks the task's agent to look at it again, for example after new comments. */
  public List<TaskAgents.AgentWork> askAgentAgain(UUID taskId) {
    var me = CurrentUser.require();
    UUID projectId = projectOf(taskId);
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    var task = load(taskId, me.membershipId());
    if (!"agent".equals(task.assigneeType()) || task.assigneeId() == null) {
      throw ApiException.conflict("not_an_agent", "This task isn't assigned to an agent.");
    }
    handTo(task, task.assigneeId(), agents().requireAssignable(task.assigneeId()));
    return agentWork(taskId);
  }

  /**
   * Queues a run of the agent, acting for the signed-in person. The task's details go in between
   * event tags, as data. Changes it wants wait for a person to approve.
   */
  private void handTo(WorkTask task, UUID agentId, String agentName) {
    var data = new StringBuilder();
    data.append("Task: ").append(task.key()).append(" ").append(task.title()).append('\n');
    data.append("Project: ").append(task.projectName()).append('\n');
    data.append("Status: ").append(task.statusName()).append("; priority: ").append(task.priority());
    if (task.dueDate() != null) data.append("; due ").append(task.dueDate());
    data.append('\n');
    if (!task.description().isEmpty()) data.append("Description:\n").append(task.description()).append('\n');
    var recent = jdbc.sql("""
            select u.name, c.body from task_comments c join memberships m on m.id = c.author_id join users u on u.id = m.user_id
            where c.task_id = ? order by c.created_at desc limit 5""").param(task.id())
        .query((rs, n) -> rs.getString(1) + ": " + rs.getString(2)).list();
    if (!recent.isEmpty()) {
      data.append("Latest comments, newest first:\n");
      recent.forEach(r -> data.append("- ").append(r).append('\n'));
    }
    String facts = data.toString().replace("</event>", "");
    if (facts.length() > 3_200) facts = facts.substring(0, 3_200) + "…";
    String input = "You have been given the task " + task.key() + ". Work on it as far as you are allowed: look things up, draft, and propose "
        + "comments or new tasks for a person to approve. When you finish, say briefly what you did and what is waiting for approval."
        + "\n<event>\n" + facts + "\n</event>";
    UUID run = agents().start(agentId, input);
    jdbc.sql("insert into task_agent_runs (tenant_id, task_id, run_id) values (?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), task.id(), run).update();
    event(task.id(), "agent", null, agentName + " started work");
  }

  private TaskAgents agents() {
    var a = agents.getIfAvailable();
    if (a == null) throw ApiException.badRequest("bad_assignee", "AI agents aren't available in this workspace.");
    return a;
  }

  // ---- Helpers ----------------------------------------------------------------------------

  /** Returns the new status's name, or null when it didn't change. */
  private @Nullable String setStatus(UUID taskId, String from, String to) {
    var target = workflows.resolve(projectOf(taskId), to).orElseThrow(() -> ApiException.badRequest("bad_status", "This project has no status \"" + to + "\"."));
    if (to.equals(from)) return null;
    String fromKind = jdbc.sql("select status_kind from tasks where id = ?").param(taskId).query(String.class).single();
    jdbc.sql("update tasks set status = ?, status_kind = ?, completed_at = case when ? = 'completed' then coalesce(completed_at, now()) end where id = ?")
        .params(to, target.kind(), target.kind(), taskId).update();
    event(taskId, "status", from, to);
    boolean wasOpen = !"completed".equals(fromKind) && !"canceled".equals(fromKind);
    if (wasOpen && ("completed".equals(target.kind()) || "canceled".equals(target.kind()))) notifyUnblocked(taskId);
    if (wasOpen && "completed".equals(target.kind())) extras.spawnNext(taskId);
    fire("task.status_changed", taskId, from, to);
    return target.name();
  }

  /** Tells the workflow builder what happened, with the facts rules can test (status, kind, project, key, title). */
  private void fire(String trigger, UUID taskId, @Nullable String from, String to) {
    var facts = new java.util.HashMap<String, Object>();
    jdbc.sql("select t.project_id, p.key || '-' || t.number, t.title, t.status_kind, t.priority, t.assignee_id from tasks t join projects p on p.id = t.project_id where t.id = ?")
        .param(taskId).query((rs, n) -> {
          facts.put("projectId", rs.getString(1));
          facts.put("key", rs.getString(2));
          facts.put("title", rs.getString(3));
          facts.put("statusKind", rs.getString(4));
          facts.put("priority", rs.getInt(5));
          if (rs.getString(6) != null) facts.put("assigneeId", rs.getString(6));
          return 1;
        }).list();
    facts.put("taskId", taskId.toString());
    facts.put("status", to);
    if (from != null) facts.put("fromStatus", from);
    automation.fire(trigger, facts);
  }

  /** Tells the assignee of each task whose last open blocker has just finished. */
  private void notifyUnblocked(UUID blockerId) {
    var me = CurrentUser.require();
    var freed = jdbc.sql("""
            select t.id, t.assignee_id, t.project_id from task_dependencies d join tasks t on t.id = d.blocked_id
            where d.blocker_id = ? and t.assignee_type = 'membership' and not exists (
              select 1 from task_dependencies d2 join tasks b on b.id = d2.blocker_id
              where d2.blocked_id = t.id and b.status_kind not in ('completed', 'canceled'))""")
        .param(blockerId).query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)}).list();
    if (freed.isEmpty()) return;
    String blockerKey = load(blockerId, me.membershipId()).key();
    for (UUID[] f : freed) {
      if (f[1].equals(me.membershipId()) || access.of(f[2], f[1]).isEmpty()) continue;
      String key = jdbc.sql("select p.key || '-' || t.number from tasks t join projects p on p.id = t.project_id where t.id = ?")
          .param(f[0]).query(String.class).single();
      notifications.notify(List.of(f[1]), NotificationType.TASK_UNBLOCKED, blockerKey + " is finished, so " + key + " is no longer blocked",
          null, link(key), me.membershipId());
    }
  }

  private int depth(UUID taskId) {
    return jdbc.sql("""
            with recursive up(id, parent_id, d) as (
              select id, parent_id, 1 from tasks where id = ?
              union all select t.id, t.parent_id, up.d + 1 from tasks t join up on t.id = up.parent_id)
            select max(d) from up""").param(taskId).query(Integer.class).single();
  }

  private void requireAssignable(UUID membershipId) {
    boolean ok = jdbc.sql("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'")
        .param(membershipId).query(Integer.class).single() > 0;
    if (!ok) throw ApiException.badRequest("bad_assignee", "That person isn't an active member of this workspace.");
  }

  static final List<String> KINDS = List.of("task", "story", "bug", "epic");

  private String requireMilestone(UUID projectId, UUID milestoneId) {
    return jdbc.sql("select name from milestones where id = ? and project_id = ?").params(milestoneId, projectId)
        .query(String.class).optional().orElseThrow(() -> ApiException.badRequest("bad_milestone", "That milestone isn't in this project."));
  }

  private String requireSprint(UUID projectId, UUID sprintId) {
    return jdbc.sql("select name from sprints where id = ? and project_id = ?").params(sprintId, projectId)
        .query(String.class).optional().orElseThrow(() -> ApiException.badRequest("bad_sprint", "That sprint isn't in this project."));
  }

  private String nameOf(UUID membershipId) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(membershipId)
        .query(String.class).optional().orElse("Someone");
  }

  void event(UUID taskId, String field, @Nullable String oldValue, @Nullable String newValue) {
    jdbc.sql("insert into task_events (id, tenant_id, task_id, actor_id, field, old_value, new_value) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), taskId, CurrentUser.require().membershipId(), field, oldValue, newValue).update();
  }

  private void notifyAssigned(UUID taskId, UUID assignee) {
    var me = CurrentUser.require();
    if (assignee.equals(me.membershipId())) return;
    var task = load(taskId, me.membershipId());
    if (access.of(task.projectId(), assignee).isEmpty()) return;
    notifications.notify(List.of(assignee), NotificationType.TASK_ASSIGNED, me.name() + " assigned you " + task.key() + " " + task.title(),
        null, link(task.key()), me.membershipId());
  }

  void changed(UUID projectId, UUID taskId) {
    search.refreshTask(taskId);
    outbox.publish("work.task_changed", Map.of("projectId", projectId, "taskId", taskId));
  }

  private static List<String> cleanLabels(@Nullable List<String> labels) {
    if (labels == null) return List.of();
    var out = new ArrayList<String>();
    for (String l : labels) {
      String t = l == null ? "" : l.strip();
      if (t.isEmpty()) continue;
      if (t.length() > 40) throw ApiException.badRequest("bad_label", "A label is at most 40 characters.");
      if (!out.contains(t)) out.add(t);
    }
    if (out.size() > 20) throw ApiException.badRequest("too_many_labels", "A task can have up to 20 labels.");
    return out;
  }

  @SuppressWarnings("unused")
  private static boolean same(Object a, Object b) {
    return Objects.equals(a, b);
  }
}
