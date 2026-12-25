package com.companybrain.work;

import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Planning on top of tasks: which task waits on which (across projects), and a project's
 * milestones. A link to a task the asker can't open comes back without its name (ADR 0017).
 */
@Service
@Transactional
public class Plan {
  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final Tasks tasks;
  private final Outbox outbox;
  private final com.companybrain.audit.AuditLog audit;

  Plan(JdbcClient jdbc, ProjectAccess access, Tasks tasks, Outbox outbox, com.companybrain.audit.AuditLog audit) {
    this.audit = audit;
    this.jdbc = jdbc;
    this.access = access;
    this.tasks = tasks;
    this.outbox = outbox;
  }

  /** The other end of a link. When {@code visible} is false only the id is known. */
  public record DepLink(
      UUID taskId,
      boolean visible,
      @Nullable String key,
      @Nullable String title,
      @Nullable String status,
      boolean finished,
      @Nullable UUID projectId,
      @Nullable String projectName) {}

  public record Dependencies(List<DepLink> blockedBy, List<DepLink> blocks) {}

  public record Milestone(
      UUID id,
      UUID projectId,
      String name,
      String description,
      @Nullable LocalDate dueDate,
      @Schema(allowableValues = {"open", "reached"}) String status,
      @Nullable Instant reachedAt,
      int taskCount,
      int doneCount,
      boolean overdue) {}

  private UUID projectOf(UUID taskId) {
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }

  // ---- Dependencies -----------------------------------------------------------------------

  @Transactional(readOnly = true)
  public Dependencies dependencies(UUID taskId) {
    var me = CurrentUser.require();
    access.require(projectOf(taskId), me.membershipId(), ProjectAccess.VIEWER, true);
    return new Dependencies(links(taskId, true, me.membershipId()), links(taskId, false, me.membershipId()));
  }

  private List<DepLink> links(UUID taskId, boolean blockers, UUID me) {
    String sql = """
        select o.id, o.project_id, p.key || '-' || o.number, o.title, o.status, p.name, o.status_kind in ('completed', 'canceled')
        from task_dependencies d join tasks o on o.id = d.%s join projects p on p.id = o.project_id
        where d.%s = ? order by d.created_at""".formatted(blockers ? "blocker_id" : "blocked_id", blockers ? "blocked_id" : "blocker_id");
    return jdbc.sql(sql).param(taskId).query((rs, n) -> {
      UUID other = rs.getObject(1, UUID.class);
      UUID project = rs.getObject(2, UUID.class);
      if (access.of(project, me).isEmpty()) return new DepLink(other, false, null, null, null, false, null, null);
      return new DepLink(other, true, rs.getString(3), rs.getString(4), rs.getString(5), rs.getBoolean(7), project, rs.getString(6));
    }).list();
  }

  /** Makes {@code blockedId} wait on {@code blockerId}. */
  public void addBlocker(UUID blockedId, UUID blockerId) {
    var me = CurrentUser.require();
    if (blockedId.equals(blockerId)) throw ApiException.badRequest("self_dependency", "A task can't wait on itself.");
    UUID blockedProject = projectOf(blockedId);
    access.require(blockedProject, me.membershipId(), ProjectAccess.EDITOR, false);
    UUID blockerProject = projectOf(blockerId);
    access.require(blockerProject, me.membershipId(), ProjectAccess.VIEWER, true);
    boolean exists = jdbc.sql("select count(*) from task_dependencies where blocker_id = ? and blocked_id = ?")
        .params(blockerId, blockedId).query(Integer.class).single() > 0;
    if (exists) return;
    // A loop would form if the blocked task already (directly or not) holds up the blocker.
    boolean loop = jdbc.sql("""
            with recursive down(id) as (
              select blocked_id from task_dependencies where blocker_id = :blocked
              union
              select d.blocked_id from task_dependencies d join down on d.blocker_id = down.id)
            select count(*) from down where id = :blocker""")
        .param("blocked", blockedId).param("blocker", blockerId).query(Integer.class).single() > 0;
    if (loop) throw ApiException.badRequest("dependency_cycle", "That would make the tasks wait on each other in a circle.");
    jdbc.sql("insert into task_dependencies (id, tenant_id, blocker_id, blocked_id, created_by) values (?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), blockerId, blockedId, me.membershipId()).update();
    tasks.event(blockedId, "blocked by", null, keyOf(blockerId));
    touched(blockedId, blockedProject, blockerId, blockerProject);
  }

  public void removeBlocker(UUID blockedId, UUID blockerId) {
    var me = CurrentUser.require();
    UUID blockedProject = projectOf(blockedId);
    access.require(blockedProject, me.membershipId(), ProjectAccess.EDITOR, false);
    int gone = jdbc.sql("delete from task_dependencies where blocker_id = ? and blocked_id = ?").params(blockerId, blockedId).update();
    if (gone == 0) return;
    // The old blocker's key is only recorded to people allowed to read it, the same rule as listing.
    tasks.event(blockedId, "blocked by", keyOf(blockerId), null);
    touched(blockedId, blockedProject, blockerId, projectOf(blockerId));
  }

  private String keyOf(UUID taskId) {
    return jdbc.sql("select p.key || '-' || t.number from tasks t join projects p on p.id = t.project_id where t.id = ?")
        .param(taskId).query(String.class).single();
  }

  private void touched(UUID blockedId, UUID blockedProject, UUID blockerId, UUID blockerProject) {
    tasks.changed(blockedProject, blockedId);
    outbox.publish("work.task_changed", Map.of("projectId", blockerProject, "taskId", blockerId));
  }

  // ---- Milestones -------------------------------------------------------------------------

  private static final String MILESTONE = """
      select m.id, m.project_id, m.name, m.description, m.due_date, m.status, m.reached_at,
             (select count(*) from tasks t where t.milestone_id = m.id),
             (select count(*) from tasks t where t.milestone_id = m.id and t.status_kind = 'completed'),
             m.status = 'open' and m.due_date is not null and m.due_date < current_date
      from milestones m""";

  private Milestone milestoneRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    var reached = rs.getObject(7, OffsetDateTime.class);
    return new Milestone(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
        rs.getObject(5, LocalDate.class), rs.getString(6), reached == null ? null : reached.toInstant(), rs.getInt(8), rs.getInt(9),
        rs.getBoolean(10));
  }

  @Transactional(readOnly = true)
  public List<Milestone> milestones(UUID projectId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql(MILESTONE + " where m.project_id = ? order by (m.due_date is null), m.due_date, m.position").param(projectId)
        .query((rs, n) -> milestoneRow(rs)).list();
  }

  private Milestone milestone(UUID id) {
    return jdbc.sql(MILESTONE + " where m.id = ?").param(id).query((rs, n) -> milestoneRow(rs)).single();
  }

  private UUID milestoneProject(UUID id) {
    return jdbc.sql("select project_id from milestones where id = ?").param(id).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That milestone doesn't exist."));
  }

  public Milestone createMilestone(UUID projectId, String name, @Nullable String description, @Nullable LocalDate dueDate) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    String title = name == null ? "" : name.strip();
    if (title.isEmpty() || title.length() > 120) throw ApiException.badRequest("bad_name", "Give the milestone a name under 120 characters.");
    if (description != null && description.length() > 2000) throw ApiException.badRequest("bad_description", "Keep the description under 2,000 characters.");
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into milestones (id, tenant_id, project_id, name, description, due_date, position, created_by)
            values (?, ?, ?, ?, ?, ?, (select coalesce(max(position), 0) + 1 from milestones where project_id = ?), ?)""")
        .params(id, TenantContext.require(), projectId, title, description == null ? "" : description.strip(), dueDate, projectId,
            me.membershipId()).update();
    audit.record("work.milestone_added", "project", projectId, Map.of("milestoneId", id.toString(), "name", title));
    outbox.publish("work.project_changed", Map.of("projectId", projectId));
    return milestone(id);
  }

  public Milestone updateMilestone(UUID id, @Nullable String name, @Nullable String description, @Nullable LocalDate dueDate,
      boolean clearDueDate, @Nullable String status) {
    var me = CurrentUser.require();
    UUID projectId = milestoneProject(id);
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    if (name != null) {
      String t = name.strip();
      if (t.isEmpty() || t.length() > 120) throw ApiException.badRequest("bad_name", "Give the milestone a name under 120 characters.");
      jdbc.sql("update milestones set name = ? where id = ?").params(t, id).update();
    }
    if (description != null) {
      if (description.length() > 2000) throw ApiException.badRequest("bad_description", "Keep the description under 2,000 characters.");
      jdbc.sql("update milestones set description = ? where id = ?").params(description.strip(), id).update();
    }
    if (clearDueDate) jdbc.sql("update milestones set due_date = null where id = ?").param(id).update();
    else if (dueDate != null) jdbc.sql("update milestones set due_date = ? where id = ?").params(dueDate, id).update();
    if (status != null) {
      if (!status.equals("open") && !status.equals("reached")) throw ApiException.badRequest("bad_status", "A milestone is open or reached.");
      boolean wasReached = "reached".equals(jdbc.sql("select status from milestones where id = ?").param(id).query(String.class).single());
      jdbc.sql("update milestones set status = ?, reached_at = case when ? = 'reached' then coalesce(reached_at, now()) end where id = ?")
          .params(status, status, id).update();
      if (!wasReached && "reached".equals(status)) {
        String title = jdbc.sql("select name from milestones where id = ?").param(id).query(String.class).single();
        audit.record("work.milestone_reached", "project", projectId, Map.of("milestoneId", id.toString(), "name", title));
      }
    }
    jdbc.sql("update milestones set updated_at = now() where id = ?").param(id).update();
    outbox.publish("work.project_changed", Map.of("projectId", projectId));
    return milestone(id);
  }

  /** Deletes a milestone; its tasks stay, without one. */
  public void deleteMilestone(UUID id) {
    var me = CurrentUser.require();
    UUID projectId = milestoneProject(id);
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    String title = jdbc.sql("select name from milestones where id = ?").param(id).query(String.class).single();
    jdbc.sql("delete from milestones where id = ?").param(id).update();
    audit.record("work.milestone_removed", "project", projectId, Map.of("name", title));
    outbox.publish("work.project_changed", Map.of("projectId", projectId));
    outbox.publish("work.task_changed", Map.of("projectId", projectId));
  }
}
