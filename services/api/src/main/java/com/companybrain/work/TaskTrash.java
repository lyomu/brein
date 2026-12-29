package com.companybrain.work;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.files.RecordFiles;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The trash for tasks (B1-3). Deleting moves a task and its subtasks here, all stamped with the same time; restoring
 * brings back that group with its comments, files, time, checklist, links and dependencies, which never left. After
 * {@link #KEEP_DAYS} days the daily retention job removes them for good, files included.
 *
 * <p>A database rule hides trashed tasks from every query the app makes (migration V88). Only the methods here turn it
 * off, for the moment they need it, inside their own transaction.
 */
@Service
@Transactional
public class TaskTrash {
  /** How long a task stays in the trash. */
  public static final int KEEP_DAYS = 30;

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final SearchIndex search;
  private final Outbox outbox;
  private final AuditLog audit;
  private final RecordFiles files;

  TaskTrash(JdbcClient jdbc, ProjectAccess access, SearchIndex search, Outbox outbox, AuditLog audit,
      @org.springframework.context.annotation.Lazy RecordFiles files) {
    this.jdbc = jdbc;
    this.access = access;
    this.search = search;
    this.outbox = outbox;
    this.audit = audit;
    this.files = files;
  }

  /**
   * One deleted task, the top of what went together.
   *
   * @param subtasks how many subtasks went with it
   * @param removedOn when it is removed for good
   */
  public record TrashedTask(UUID id, String key, String title, UUID projectId, String projectName, OffsetDateTime deletedAt,
      @Nullable String deletedByName, int subtasks, OffsetDateTime removedOn, boolean canRestore) {}

  /** Runs with trashed tasks visible, then hides them again, so what follows in the transaction sees the app's view. */
  private <T> T withTrash(Supplier<T> work) {
    jdbc.sql("select set_config('cb.task_trash', 'on', true)").query(String.class).single();
    try {
      return work.get();
    } finally {
      jdbc.sql("select set_config('cb.task_trash', 'off', true)").query(String.class).single();
    }
  }

  /** Moves a task and its subtasks that aren't already in the trash. Needs the same access as deleting did. */
  void trash(UUID taskId, UUID projectId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    // Found while trashed tasks are still hidden, so a subtask trashed earlier keeps its own time and comes back on its own.
    var ids = jdbc.sql("""
            with recursive down(id) as (select id from tasks where id = ?
              union all select t.id from tasks t join down on t.parent_id = down.id)
            select id from down""").param(taskId).query(UUID.class).list();
    if (ids.isEmpty()) throw ApiException.notFound("That task doesn't exist.");
    withTrash(() -> jdbc.sql("update tasks set deleted_at = now(), deleted_by = :me where id in (:ids)")
        .params(Map.of("me", me.membershipId(), "ids", ids)).update());
    ids.forEach(search::refreshTask);
    audit.record("task.trashed", "task", taskId, Map.of("subtasks", ids.size() - 1));
    outbox.publish("work.task_changed", Map.of("projectId", projectId, "taskId", taskId));
  }

  /** Deleted tasks from projects the signed-in person can open, newest first: the top of each group only. */
  @Transactional(readOnly = true)
  public List<TrashedTask> list() {
    var me = CurrentUser.require();
    var params = new HashMap<String, Object>();
    params.put("me", me.membershipId());
    params.put("member", access.isMember(me.membershipId()));
    params.put("keep", KEEP_DAYS);
    var rows = withTrash(() -> jdbc.sql("""
            select t.id, p.key || '-' || t.number, t.title, p.id, p.name, t.deleted_at, u.name,
                   (select count(*) from tasks s where s.deleted_at = t.deleted_at and s.id <> t.id and s.project_id = t.project_id),
                   t.deleted_at + make_interval(days => :keep)
            from tasks t join projects p on p.id = t.project_id
            left join memberships m on m.id = t.deleted_by left join users u on u.id = m.user_id
            where t.deleted_at is not null
              and (t.parent_id is null or not exists (select 1 from tasks up where up.id = t.parent_id and up.deleted_at = t.deleted_at))
              and %s
            order by t.deleted_at desc limit 200""".formatted(ProjectAccess.visibleTo()))
        .params(params)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class), rs.getString(7), rs.getInt(8), rs.getObject(9, OffsetDateTime.class)}).list());
    return rows.stream().map(r -> new TrashedTask((UUID) r[0], (String) r[1], (String) r[2], (UUID) r[3], (String) r[4], (OffsetDateTime) r[5],
        (String) r[6], (Integer) r[7], (OffsetDateTime) r[8], canEdit((UUID) r[3], me.membershipId()))).toList();
  }

  private boolean canEdit(UUID projectId, UUID me) {
    try {
      access.require(projectId, me, ProjectAccess.EDITOR, false);
      return true;
    } catch (ApiException e) {
      return false;
    }
  }

  /**
   * Brings a task back with the subtasks deleted along with it. A task whose parent is still in the trash (deleted
   * separately) or gone comes back at the top level of its project.
   */
  public void restore(UUID taskId) {
    var me = CurrentUser.require();
    record Found(UUID projectId, OffsetDateTime deletedAt) {}
    var found = withTrash(() -> jdbc.sql("select project_id, deleted_at from tasks where id = ? and deleted_at is not null").param(taskId)
        .query((rs, n) -> new Found(rs.getObject(1, UUID.class), rs.getObject(2, OffsetDateTime.class))).optional())
        .orElseThrow(() -> ApiException.notFound("That task isn't in the trash."));
    // Someone who can't open the project gets the same answer as for a task that isn't there.
    if (access.of(found.projectId(), me.membershipId()).isEmpty()) throw ApiException.notFound("That task isn't in the trash.");
    access.require(found.projectId(), me.membershipId(), ProjectAccess.EDITOR, false);
    var ids = withTrash(() -> {
      var back = jdbc.sql("""
              with recursive down(id) as (
                select id from tasks where id = :id and deleted_at = :at
                union all select t.id from tasks t join down on t.parent_id = down.id where t.deleted_at = :at)
              update tasks set deleted_at = null, deleted_by = null where id in (select id from down) returning id""")
          .params(Map.of("id", taskId, "at", found.deletedAt())).query(UUID.class).list();
      jdbc.sql("update tasks set parent_id = null where id = ? and parent_id in (select id from tasks where deleted_at is not null)")
          .param(taskId).update();
      if (!back.isEmpty()) repair(back);
      return back;
    });
    ids.forEach(search::refreshTask);
    audit.record("task.restored", "task", taskId, Map.of("subtasks", Math.max(0, ids.size() - 1)));
    outbox.publish("work.task_changed", Map.of("projectId", found.projectId(), "taskId", taskId));
  }

  /**
   * Bulk changes made while the tasks were away passed them by. A status the workflow no longer has becomes the
   * workflow's first status of the same kind (or its first status), and a sprint that has finished is let go.
   */
  private void repair(List<UUID> ids) {
    jdbc.sql("""
        update tasks t set status = coalesce(
            (select s.key from workflow_statuses s where s.workflow_id = p.workflow_id and s.kind = t.status_kind order by s.position limit 1),
            (select s.key from workflow_statuses s where s.workflow_id = p.workflow_id order by s.position limit 1)),
          status_kind = coalesce(
            (select s.kind from workflow_statuses s where s.workflow_id = p.workflow_id and s.kind = t.status_kind order by s.position limit 1),
            (select s.kind from workflow_statuses s where s.workflow_id = p.workflow_id order by s.position limit 1))
        from projects p
        where p.id = t.project_id and t.id in (:ids) and p.workflow_id is not null
          and not exists (select 1 from workflow_statuses s where s.workflow_id = p.workflow_id and s.key = t.status)""")
        .param("ids", ids).update();
    jdbc.sql("update tasks set sprint_id = null where id in (:ids) and sprint_id in (select id from sprints where status = 'completed')")
        .param("ids", ids).update();
  }

  /**
   * Removes for good what has been in the trash longer than {@code days}, files included. Runs as the system for one
   * workspace (the retention job). Returns how many tasks went, subtasks included.
   */
  public int purgeOlderThan(int days) {
    return withTrash(() -> {
      var tops = jdbc.sql("""
              select t.id, t.deleted_at from tasks t
              where t.deleted_at < now() - make_interval(days => ?)
                and (t.parent_id is null or not exists (select 1 from tasks up where up.id = t.parent_id and up.deleted_at = t.deleted_at))""")
          .param(days).query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getObject(2, OffsetDateTime.class))).list();
      int removed = 0;
      for (var top : tops) {
        // Everything under it goes too: the foreign key removes subtasks, comments, time, checklist and links.
        var all = jdbc.sql("""
                with recursive down(id) as (select id from tasks where id = ?
                  union all select t.id from tasks t join down on t.parent_id = down.id)
                select id from down""").param(top.getKey()).query(UUID.class).list();
        if (all.isEmpty()) continue;
        all.forEach(id -> files.deleteAllFor("task", id));
        jdbc.sql("delete from tasks where id = ?").param(top.getKey()).update();
        audit.record("task.removed_for_good", "task", top.getKey(), Map.of("tasks", all.size(), "deletedAt", top.getValue().toString()));
        removed += all.size();
      }
      return removed;
    });
  }
}
