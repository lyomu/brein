package com.companybrain.work;

import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Risks and status reports on a project (ADR 0036). Anyone who can open the project reads them;
 * editing needs edit rights. A report that says "at risk" or "off track" tells the project's owner.
 */
@Service
@Transactional
public class ProjectHealth {
  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final AuditLog audit;
  private final Notifications notifications;
  private final tools.jackson.databind.json.JsonMapper json;

  ProjectHealth(JdbcClient jdbc, ProjectAccess access, AuditLog audit, Notifications notifications, tools.jackson.databind.json.JsonMapper json) {
    this.json = json;
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.notifications = notifications;
  }

  public record Risk(UUID id, UUID projectId, String title, String description, int likelihood, int impact, int score,
      @Schema(allowableValues = {"open", "mitigating", "closed"}) String status, String mitigation, @Nullable UUID ownerId,
      @Nullable String ownerName, Instant updatedAt) {}

  public record StatusReport(UUID id, UUID projectId, @Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health,
      String summary, UUID authorId, String authorName, Instant createdAt, List<MilestoneSnapshot> milestoneProgress) {}

  /** Where a milestone stood when an update was posted, so the next view can show progress since then. */
  public record MilestoneSnapshot(UUID id, String name, int percent) {}

  private List<MilestoneSnapshot> snapshots(@Nullable String text) {
    if (text == null || text.isBlank()) return List.of();
    try {
      return List.of(json.readValue(text, MilestoneSnapshot[].class));
    } catch (RuntimeException e) {
      return List.of();
    }
  }

  private static final String RISK = """
      select r.id, r.project_id, r.title, r.description, r.likelihood, r.impact, r.status, r.mitigation, r.owner_id, u.name, r.updated_at
      from project_risks r left join memberships m on m.id = r.owner_id left join users u on u.id = m.user_id""";

  private static Risk risk(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    int l = rs.getInt(5), i = rs.getInt(6);
    return new Risk(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), l, i, l * i, rs.getString(7),
        rs.getString(8), rs.getObject(9, UUID.class), rs.getString(10), rs.getTimestamp(11).toInstant());
  }

  public List<Risk> risks(UUID projectId) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql(RISK + " where r.project_id = :p order by (r.status = 'closed'), r.likelihood * r.impact desc, r.created_at")
        .param("p", projectId).query(ProjectHealth::risk).list();
  }

  public Risk addRisk(UUID projectId, String title, @Nullable String description, int likelihood, int impact, @Nullable String mitigation,
      @Nullable UUID ownerId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    String t = title == null ? "" : title.strip();
    if (t.isEmpty() || t.length() > 200) throw ApiException.badRequest("invalid_title", "Give the risk a title of up to 200 characters.");
    scale(likelihood, impact);
    UUID id = UUID.randomUUID();
    jdbc.sql("""
         insert into project_risks (id, tenant_id, project_id, title, description, likelihood, impact, mitigation, owner_id, created_by)
         values (:id, cb_current_tenant(), :p, :t, :d, :l, :i, :m, :o, :me)""")
        .param("id", id).param("p", projectId).param("t", t).param("d", description == null ? "" : description.strip()).param("l", likelihood)
        .param("i", impact).param("m", mitigation == null ? "" : mitigation.strip()).param("o", ownerId).param("me", me.membershipId()).update();
    audit.record("risk.created", "project", projectId, Map.of("riskId", id.toString(), "title", t, "likelihood", likelihood, "impact", impact));
    return one(id);
  }

  private static void scale(int likelihood, int impact) {
    if (likelihood < 1 || likelihood > 3 || impact < 1 || impact > 3)
      throw ApiException.badRequest("invalid_scale", "Likelihood and impact are from 1 (low) to 3 (high).");
  }

  private Risk one(UUID id) {
    return jdbc.sql(RISK + " where r.id = :id").param("id", id).query(ProjectHealth::risk).optional()
        .orElseThrow(() -> ApiException.notFound("That risk doesn't exist."));
  }

  public Risk updateRisk(UUID riskId, @Nullable String title, @Nullable String description, @Nullable Integer likelihood,
      @Nullable Integer impact, @Nullable String status, @Nullable String mitigation, @Nullable UUID ownerId) {
    var me = CurrentUser.require();
    var current = one(riskId);
    access.require(current.projectId(), me.membershipId(), ProjectAccess.EDITOR, false);
    scale(likelihood == null ? current.likelihood() : likelihood, impact == null ? current.impact() : impact);
    if (status != null && !List.of("open", "mitigating", "closed").contains(status))
      throw ApiException.badRequest("invalid_status", "A risk is open, mitigating or closed.");
    jdbc.sql("""
         update project_risks set title = coalesce(:t, title), description = coalesce(:d, description), likelihood = coalesce(:l, likelihood),
           impact = coalesce(:i, impact), status = coalesce(:s, status), mitigation = coalesce(:m, mitigation),
           owner_id = coalesce(:o, owner_id), updated_at = now() where id = :id""")
        .param("id", riskId).param("t", title == null ? null : title.strip()).param("d", description).param("l", likelihood)
        .param("i", impact).param("s", status).param("m", mitigation).param("o", ownerId).update();
    var after = one(riskId);
    var changes = changes(current, after);
    if (!changes.isEmpty())
      audit.record("risk.updated", "project", current.projectId(), Map.of("riskId", riskId.toString(), "title", after.title(), "changes", changes));
    return after;
  }

  public void deleteRisk(UUID riskId) {
    var me = CurrentUser.require();
    var current = one(riskId);
    access.require(current.projectId(), me.membershipId(), ProjectAccess.EDITOR, false);
    jdbc.sql("delete from project_risks where id = :id").param("id", riskId).update();
    audit.record("risk.deleted", "project", current.projectId(), Map.of("riskId", riskId.toString(), "title", current.title()));
  }

  /** What an edit changed, field by field, as it reads to people: the owner by name, long text only as "changed". */
  private static List<Map<String, Object>> changes(Risk before, Risk after) {
    var out = new ArrayList<Map<String, Object>>();
    add(out, "title", before.title(), after.title());
    add(out, "likelihood", before.likelihood(), after.likelihood());
    add(out, "impact", before.impact(), after.impact());
    add(out, "status", before.status(), after.status());
    add(out, "owner", before.ownerName(), after.ownerName());
    if (!before.description().equals(after.description())) out.add(Map.of("field", "description"));
    if (!before.mitigation().equals(after.mitigation())) out.add(Map.of("field", "mitigation"));
    return out;
  }

  private static void add(List<Map<String, Object>> out, String field, @Nullable Object from, @Nullable Object to) {
    if (java.util.Objects.equals(from, to)) return;
    var change = new LinkedHashMap<String, Object>();
    change.put("field", field);
    change.put("from", from);
    change.put("to", to);
    out.add(change);
  }

  /** One change to a risk, newest first: created, edited (with what changed) or deleted. */
  public record RiskEvent(String id, @Schema(allowableValues = {"risk.created", "risk.updated", "risk.deleted"}) String action,
      String actorName, Instant at, Map<String, Object> details) {}

  /** A risk's history, from the audit log. Anyone who can open the project reads it. */
  @Transactional(readOnly = true)
  public List<RiskEvent> history(UUID riskId) {
    var me = CurrentUser.require();
    var current = one(riskId);
    access.require(current.projectId(), me.membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("""
            select id::text, action, coalesce(actor_name, 'Someone'), occurred_at, details::text from audit_log
            where target_type = 'project' and target_id = :p and action in ('risk.created', 'risk.updated', 'risk.deleted')
              and details->>'riskId' = :r order by occurred_at desc limit 200""")
        .param("p", current.projectId().toString()).param("r", riskId.toString())
        .query((rs, n) -> new RiskEvent(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class).toInstant(),
            details(rs.getString(5)))).list();
  }

  private Map<String, Object> details(@Nullable String text) {
    if (text == null || text.isBlank()) return Map.of();
    try {
      return json.readValue(text, new tools.jackson.core.type.TypeReference<Map<String, Object>>() {});
    } catch (RuntimeException e) {
      return Map.of();
    }
  }

  // ---- Status reports -------------------------------------------------------------------------

  public List<StatusReport> reports(UUID projectId) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("""
         select s.id, s.project_id, s.health, s.summary, s.created_by, u.name, s.created_at, s.milestone_progress::text
         from project_status_reports s join memberships m on m.id = s.created_by join users u on u.id = m.user_id
         where s.project_id = :p order by s.created_at desc limit 50""")
        .param("p", projectId).query((rs, n) -> new StatusReport(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
            rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6), rs.getTimestamp(7).toInstant(), snapshots(rs.getString(8)))).list();
  }

  public StatusReport report(UUID projectId, String health, String summary) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    if (!List.of("on_track", "at_risk", "off_track").contains(health))
      throw ApiException.badRequest("invalid_health", "Health is on track, at risk or off track.");
    String text = summary == null ? "" : summary.strip();
    if (text.isEmpty() || text.length() > 5000) throw ApiException.badRequest("invalid_summary", "Write a summary of up to 5000 characters.");
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into project_status_reports (id, tenant_id, project_id, health, summary, created_by, milestone_progress)
            values (:id, cb_current_tenant(), :p, :h, :s, :me, coalesce((
              select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'percent',
                       case when x.n = 0 then 0 else round(100.0 * x.d / x.n)::int end) order by m.position)
              from milestones m
              cross join lateral (select count(*) n, count(*) filter (where t.status_kind = 'completed') d
                                  from tasks t where t.milestone_id = m.id and t.status_kind <> 'canceled') x
              where m.project_id = :p), '[]'::jsonb))""")
        .param("id", id).param("p", projectId).param("h", health).param("s", text).param("me", me.membershipId()).update();
    audit.record("status_report.created", "project", projectId, Map.of("health", health));
    if (!"on_track".equals(health)) {
      var row = jdbc.sql("select owner_id, name from projects where id = :p").param("p", projectId)
          .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).single();
      UUID owner = (UUID) row[0];
      if (!owner.equals(me.membershipId())) {
        notifications.notify(owner, NotificationType.PROJECT_HEALTH, row[1] + " is " + health.replace('_', ' '), text,
            "/work/projects/" + projectId, me.membershipId());
      }
    }
    return reports(projectId).stream().filter(r -> r.id().equals(id)).findFirst().orElseThrow();
  }
}
