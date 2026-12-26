package com.companybrain.work;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * A project's progress panel, its activity (what changed, updates posted, comments) and its comments
 * (ADR 0016 update, December 2026). Everything here is for people who can open the project.
 */
@Service
@Transactional
public class ProjectActivity {
  static final int MAX_SERIES_DAYS = 180;

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final AuditLog audit;
  private final Outbox outbox;
  private final JsonMapper json;

  ProjectActivity(JdbcClient jdbc, ProjectAccess access, AuditLog audit, Outbox outbox, JsonMapper json) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.outbox = outbox;
    this.json = json;
  }

  /** Tasks in one slice of the project: one person, one tag or one milestone. */
  public record ProjectProgressSlice(@Nullable String id, String name, int scope, int completed) {}

  /** Tasks in scope and completed by the end of a day. */
  public record ProjectProgressDay(LocalDate day, int scope, int completed) {}

  public record ProjectProgress(int scope, int started, int completed, List<ProjectProgressSlice> byAssignee, List<ProjectProgressSlice> byLabel,
      List<ProjectProgressSlice> byMilestone, List<ProjectProgressDay> series, @Nullable LocalDate targetDate) {}

  @Transactional(readOnly = true)
  public ProjectProgress progress(UUID projectId) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    record Counts(int scope, int started, int completed) {}
    var counts = jdbc.sql("""
            select count(*), count(*) filter (where status_kind = 'started'), count(*) filter (where status_kind = 'completed')
            from tasks where project_id = ? and status_kind <> 'canceled'""").param(projectId)
        .query((rs, n) -> new Counts(rs.getInt(1), rs.getInt(2), rs.getInt(3))).single();
    var byAssignee = jdbc.sql("""
            select t.assignee_id::text, coalesce(u.name, a.name, 'No assignee'), count(*), count(*) filter (where t.status_kind = 'completed')
            from tasks t
            left join memberships m on t.assignee_type = 'membership' and m.id = t.assignee_id left join users u on u.id = m.user_id
            left join agents a on t.assignee_type = 'agent' and a.id = t.assignee_id
            where t.project_id = ? and t.status_kind <> 'canceled'
            group by 1, 2 order by count(*) desc, 2 limit 30""").param(projectId)
        .query((rs, n) -> new ProjectProgressSlice(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getInt(4))).list();
    var byLabel = jdbc.sql("""
            select l, count(*), count(*) filter (where t.status_kind = 'completed')
            from tasks t cross join unnest(t.labels) l
            where t.project_id = ? and t.status_kind <> 'canceled'
            group by l order by count(*) desc, l limit 30""").param(projectId)
        .query((rs, n) -> new ProjectProgressSlice(null, rs.getString(1), rs.getInt(2), rs.getInt(3))).list();
    var byMilestone = jdbc.sql("""
            select m.id::text, coalesce(m.name, 'No milestone'), count(t.id), count(t.id) filter (where t.status_kind = 'completed')
            from tasks t left join milestones m on m.id = t.milestone_id
            where t.project_id = ? and t.status_kind <> 'canceled'
            group by m.id, m.name, m.position order by (m.id is null), m.position""").param(projectId)
        .query((rs, n) -> new ProjectProgressSlice(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getInt(4))).list();
    record Dates(@Nullable LocalDate start, LocalDate created, @Nullable LocalDate target) {}
    var dates = jdbc.sql("select start_date, created_at::date, target_date from projects where id = ?").param(projectId)
        .query((rs, n) -> new Dates(rs.getObject(1, LocalDate.class), rs.getObject(2, LocalDate.class), rs.getObject(3, LocalDate.class))).single();
    LocalDate today = LocalDate.now(java.time.ZoneId.of("UTC"));
    LocalDate from = dates.start() != null && !dates.start().isAfter(today) ? dates.start() : dates.created();
    if (from.isBefore(today.minusDays(MAX_SERIES_DAYS))) from = today.minusDays(MAX_SERIES_DAYS);
    var series = jdbc.sql("""
            select d::date,
                   count(t.id) filter (where t.created_at < d + interval '1 day'),
                   count(t.id) filter (where t.status_kind = 'completed' and t.completed_at < d + interval '1 day')
            from generate_series(cast(? as date), cast(? as date), interval '1 day') d
            left join tasks t on t.project_id = ? and t.status_kind <> 'canceled'
            group by d order by d""").params(from, today, projectId)
        .query((rs, n) -> new ProjectProgressDay(rs.getObject(1, LocalDate.class), rs.getInt(2), rs.getInt(3))).list();
    return new ProjectProgress(counts.scope(), counts.started(), counts.completed(), byAssignee, byLabel, byMilestone, series, dates.target());
  }

  // ---- Activity -------------------------------------------------------------------------------

  /**
   * One line of a project's history. `kind` says what it is: an event (something changed, with `action` and
   * `details`), an update (a status report, with `health` and `body`) or a comment (with `body`).
   */
  public record ProjectActivityEntry(
      String id,
      @Schema(allowableValues = {"event", "update", "comment"}) String kind,
      String action,
      @Nullable UUID actorId,
      String actorName,
      Instant at,
      String body,
      Map<String, Object> details,
      @Nullable @Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health,
      boolean mine) {}

  /** Actions shown in a project's activity; anything else in the audit log (sharing, AI use…) stays out. */
  static final List<String> SHOWN = List.of("work.project_created", "work.project_updated", "work.project_archived", "work.project_restored",
      "work.project_member_added", "work.project_member_removed", "work.milestone_added", "work.milestone_reached", "work.milestone_removed",
      "risk.created", "risk.updated", "risk.deleted");

  @Transactional(readOnly = true)
  public List<ProjectActivityEntry> activity(UUID projectId, int limit) {
    var me = CurrentUser.require().membershipId();
    access.require(projectId, me, ProjectAccess.VIEWER, true);
    int n = Math.max(1, Math.min(limit, 200));
    var out = new ArrayList<ProjectActivityEntry>();
    jdbc.sql("""
            select id::text, action, actor_id, coalesce(actor_name, 'Someone'), occurred_at, details::text from audit_log
            where target_type = 'project' and target_id = :p and action in (:shown) order by occurred_at desc limit :n""")
        .param("p", projectId.toString()).param("shown", SHOWN).param("n", n)
        .query((rs, i) -> out.add(new ProjectActivityEntry(rs.getString(1), "event", rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
            rs.getObject(5, OffsetDateTime.class).toInstant(), "", details(rs.getString(6)), null, me.equals(rs.getObject(3, UUID.class))))).list();
    jdbc.sql("""
            select s.id::text, s.created_by, u.name, s.created_at, s.summary, s.health
            from project_status_reports s join memberships m on m.id = s.created_by join users u on u.id = m.user_id
            where s.project_id = ? order by s.created_at desc limit ?""").params(projectId, n)
        .query((rs, i) -> out.add(new ProjectActivityEntry(rs.getString(1), "update", "update.posted", rs.getObject(2, UUID.class), rs.getString(3),
            rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getString(5), Map.of(), rs.getString(6), me.equals(rs.getObject(2, UUID.class))))).list();
    jdbc.sql("""
            select c.id::text, c.author_id, u.name, c.created_at, c.body, c.edited_at is not null
            from project_comments c join memberships m on m.id = c.author_id join users u on u.id = m.user_id
            where c.project_id = ? order by c.created_at desc limit ?""").params(projectId, n)
        .query((rs, i) -> out.add(new ProjectActivityEntry(rs.getString(1), "comment", "comment.added", rs.getObject(2, UUID.class), rs.getString(3),
            rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getString(5), Map.of("edited", rs.getBoolean(6)), null,
            me.equals(rs.getObject(2, UUID.class))))).list();
    out.sort(Comparator.comparing(ProjectActivityEntry::at).reversed());
    return out.size() > n ? List.copyOf(out.subList(0, n)) : out;
  }

  private Map<String, Object> details(@Nullable String text) {
    if (text == null || text.isBlank()) return Map.of();
    try {
      return json.readValue(text, new TypeReference<Map<String, Object>>() {});
    } catch (RuntimeException e) {
      return Map.of();
    }
  }

  // ---- Comments -------------------------------------------------------------------------------

  /** Comments on the project itself, beside its updates. People who can comment on the project can add one. */
  public ProjectActivityEntry comment(UUID projectId, String body) {
    var me = CurrentUser.require().membershipId();
    access.require(projectId, me, ProjectAccess.COMMENTER, false);
    String text = body == null ? "" : body.strip();
    if (text.isEmpty() || text.length() > 10_000) throw ApiException.badRequest("bad_comment", "Write a comment of up to 10,000 characters.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into project_comments (id, tenant_id, project_id, author_id, body) values (?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), projectId, me, text).update();
    audit.record("work.project_commented", "project", projectId, Map.of("commentId", id.toString()));
    outbox.publish("work.project_changed", Map.of("projectId", projectId));
    return activity(projectId, 200).stream().filter(e -> e.id().equals(id.toString())).findFirst().orElseThrow();
  }

  /** Deletes a comment: its author can, and so can the project's owners. */
  public void deleteComment(UUID projectId, UUID commentId) {
    var me = CurrentUser.require().membershipId();
    String level = access.require(projectId, me, ProjectAccess.VIEWER, false);
    UUID author = jdbc.sql("select author_id from project_comments where id = ? and project_id = ?").params(commentId, projectId)
        .query(UUID.class).optional().orElseThrow(() -> ApiException.notFound("That comment doesn't exist."));
    if (!author.equals(me) && !ProjectAccess.OWNER.equals(level)) throw ApiException.forbidden("Only its author or the project's owners can delete it.");
    jdbc.sql("delete from project_comments where id = ?").param(commentId).update();
    outbox.publish("work.project_changed", Map.of("projectId", projectId));
  }
}
