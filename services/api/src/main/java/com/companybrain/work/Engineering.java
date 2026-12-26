package com.companybrain.work;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Engineering planning on a project (ADR 0022): task kinds (task, story, bug, epic), a backlog,
 * sprints, releases. Viewers read; editors change; only one sprint is active per project.
 */
@Service
@Transactional
public class Engineering {
  private final JdbcClient jdbc;
  private final ProjectAccess access;

  Engineering(JdbcClient jdbc, ProjectAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  public record Sprint(UUID id, String name, String goal, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn,
      @Schema(allowableValues = {"planned", "active", "completed"}) String status, int taskCount, int doneCount) {}

  public record Release(UUID id, String name, @Nullable LocalDate releasedOn, @Schema(allowableValues = {"planned", "released"}) String status,
      int taskCount, int doneCount) {}

  public record BacklogItem(UUID id, String key, String title, String kind, @Nullable String severity, int priority, String statusKind,
      @Nullable UUID sprintId, @Nullable UUID releaseId, @Nullable UUID epicId, @Nullable String epicKey) {}

  public record Backlog(List<BacklogItem> items, List<Sprint> sprints, List<Release> releases) {}

  private UUID projectOf(UUID taskId) {
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }

  private void need(UUID projectId, String level) {
    access.require(projectId, CurrentUser.require().membershipId(), level, false);
  }

  @Transactional(readOnly = true)
  public Backlog backlog(UUID projectId) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    var items = jdbc.sql("""
            select t.id, p.key || '-' || t.number, t.title, t.kind, t.severity, t.priority, t.status_kind, t.sprint_id, t.release_id, t.epic_id,
                   e.number, p.key
            from tasks t join projects p on p.id = t.project_id left join tasks e on e.id = t.epic_id
            where t.project_id = ? and t.parent_id is null order by t.priority desc, t.position, t.number""").param(projectId)
        .query((rs, n) -> new BacklogItem(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getInt(6),
            rs.getString(7), rs.getObject(8, UUID.class), rs.getObject(9, UUID.class), rs.getObject(10, UUID.class),
            rs.getObject(11) == null ? null : rs.getString(12) + "-" + rs.getInt(11))).list();
    return new Backlog(items, sprints(projectId), releases(projectId));
  }

  private List<Sprint> sprints(UUID projectId) {
    return jdbc.sql("""
            select s.id, s.name, s.goal, s.starts_on, s.ends_on, s.status,
                   (select count(*) from tasks t where t.sprint_id = s.id), (select count(*) from tasks t where t.sprint_id = s.id and t.status_kind = 'completed')
            from sprints s where s.project_id = ? order by s.starts_on nulls last, s.created_at""").param(projectId)
        .query((rs, n) -> new Sprint(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, LocalDate.class), rs.getObject(5, LocalDate.class),
            rs.getString(6), rs.getInt(7), rs.getInt(8))).list();
  }

  private List<Release> releases(UUID projectId) {
    return jdbc.sql("""
            select r.id, r.name, r.released_on, r.status,
                   (select count(*) from tasks t where t.release_id = r.id), (select count(*) from tasks t where t.release_id = r.id and t.status_kind = 'completed')
            from releases r where r.project_id = ? order by r.released_on nulls last, r.created_at""").param(projectId)
        .query((rs, n) -> new Release(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, LocalDate.class), rs.getString(4), rs.getInt(5), rs.getInt(6))).list();
  }

  /** Sets what kind of work a task is. Epics group other tasks; a bug can carry a severity. */
  public Backlog classify(UUID taskId, @Nullable String kind, @Nullable String severity, @Nullable UUID epicId, boolean clearEpic) {
    UUID project = projectOf(taskId);
    need(project, ProjectAccess.EDITOR);
    if (kind != null) {
      if (!List.of("task", "story", "bug", "epic").contains(kind)) throw ApiException.badRequest("bad_kind", "A task is a task, story, bug or epic.");
      jdbc.sql("update tasks set kind = ? where id = ?").params(kind, taskId).update();
    }
    if (severity != null) {
      if (!List.of("low", "medium", "high", "critical").contains(severity)) throw ApiException.badRequest("bad_severity", "Severity is low, medium, high or critical.");
      jdbc.sql("update tasks set severity = ? where id = ?").params(severity, taskId).update();
    }
    if (clearEpic) jdbc.sql("update tasks set epic_id = null where id = ?").param(taskId).update();
    else if (epicId != null) {
      int ok = jdbc.sql("select count(*) from tasks where id = ? and project_id = ? and kind = 'epic'").params(epicId, project).query(Integer.class).single();
      if (ok == 0) throw ApiException.badRequest("bad_epic", "Choose an epic in this project.");
      jdbc.sql("update tasks set epic_id = ? where id = ?").params(epicId, taskId).update();
    }
    jdbc.sql("update tasks set updated_at = now() where id = ?").param(taskId).update();
    return backlog(project);
  }

  // ---- Sprints -----------------------------------------------------------------------------

  public Backlog createSprint(UUID projectId, String name, @Nullable String goal, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {
    need(projectId, ProjectAccess.EDITOR);
    if (startsOn != null && endsOn != null && endsOn.isBefore(startsOn)) throw ApiException.badRequest("bad_dates", "A sprint can't end before it starts.");
    jdbc.sql("insert into sprints (id, tenant_id, project_id, name, goal, starts_on, ends_on) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), projectId, clean(name, 80), goal == null ? "" : goal.strip(), startsOn, endsOn).update();
    return backlog(projectId);
  }

  public Backlog setSprintStatus(UUID sprintId, String status) {
    UUID project = jdbc.sql("select project_id from sprints where id = ?").param(sprintId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That sprint doesn't exist."));
    need(project, ProjectAccess.EDITOR);
    if (!List.of("planned", "active", "completed").contains(status)) throw ApiException.badRequest("bad_status", "A sprint is planned, active or completed.");
    if ("active".equals(status)) {
      int other = jdbc.sql("select count(*) from sprints where project_id = ? and status = 'active' and id <> ?").params(project, sprintId).query(Integer.class).single();
      if (other > 0) throw ApiException.conflict("sprint_active", "Finish the active sprint before starting another.");
    }
    jdbc.sql("update sprints set status = ? where id = ?").params(status, sprintId).update();
    if ("completed".equals(status)) {
      // unfinished work goes back to the backlog
      SprintLog.leaveUnfinished(jdbc, sprintId);
      jdbc.sql("update tasks set sprint_id = null where sprint_id = ? and status_kind not in ('completed', 'canceled')").param(sprintId).update();
    }
    return backlog(project);
  }

  public Backlog assignSprint(UUID taskId, @Nullable UUID sprintId) {
    UUID project = projectOf(taskId);
    need(project, ProjectAccess.EDITOR);
    if (sprintId != null) {
      int ok = jdbc.sql("select count(*) from sprints where id = ? and project_id = ?").params(sprintId, project).query(Integer.class).single();
      if (ok == 0) throw ApiException.badRequest("bad_sprint", "Choose a sprint in this project.");
    }
    UUID was = SprintLog.current(jdbc, taskId);
    jdbc.sql("update tasks set sprint_id = ?, updated_at = now() where id = ?").params(sprintId, taskId).update();
    SprintLog.moved(jdbc, taskId, was, sprintId);
    return backlog(project);
  }

  // ---- Releases ----------------------------------------------------------------------------

  public Backlog createRelease(UUID projectId, String name, @Nullable LocalDate releasedOn) {
    need(projectId, ProjectAccess.EDITOR);
    jdbc.sql("insert into releases (id, tenant_id, project_id, name, released_on) values (?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), projectId, clean(name, 80), releasedOn).update();
    return backlog(projectId);
  }

  public Backlog markReleased(UUID releaseId) {
    UUID project = jdbc.sql("select project_id from releases where id = ?").param(releaseId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That release doesn't exist."));
    need(project, ProjectAccess.EDITOR);
    jdbc.sql("update releases set status = 'released', released_on = coalesce(released_on, current_date) where id = ?").param(releaseId).update();
    return backlog(project);
  }

  public Backlog assignRelease(UUID taskId, @Nullable UUID releaseId) {
    UUID project = projectOf(taskId);
    need(project, ProjectAccess.EDITOR);
    if (releaseId != null) {
      int ok = jdbc.sql("select count(*) from releases where id = ? and project_id = ?").params(releaseId, project).query(Integer.class).single();
      if (ok == 0) throw ApiException.badRequest("bad_release", "Choose a release in this project.");
    }
    jdbc.sql("update tasks set release_id = ?, updated_at = now() where id = ?").params(releaseId, taskId).update();
    return backlog(project);
  }

  private static String clean(@Nullable String s, int max) {
    String t = s == null ? "" : s.strip();
    if (t.isEmpty() || t.length() > max) throw ApiException.badRequest("bad_name", "Give it a name under " + max + " characters.");
    return t;
  }
}
