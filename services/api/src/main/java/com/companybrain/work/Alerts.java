package com.companybrain.work;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Proactive alerts (ADR 0031): fixed rules that look for delivery risk, overload, bottlenecks and
 * decisions waiting too long. Rules are plain queries, so every alert says exactly which numbers
 * it came from. A scan runs for a whole workspace (as the system), but an alert is shown only to
 * people who could already see what it is about: a project's alerts to people who can open the
 * project, a person's overload to that person and to managers, a waiting approval to the approver.
 */
@Service
@Transactional
public class Alerts {
  static final int OVERLOAD_MINUTES = 40 * 60;
  static final int CRITICAL_OVERLOAD_MINUTES = 48 * 60;
  static final int WAITING_DAYS = 3;
  static final int DECISION_DAYS = 14;

  /** An alert as shown. */
  public record Alert(UUID id, @Schema(allowableValues = {"project_overdue", "person_overload", "bottleneck", "approval_waiting", "decision_waiting"}) String kind,
      @Schema(allowableValues = {"info", "warning", "critical"}) String severity, String title, String detail, String subjectType, UUID subjectId,
      @Nullable UUID projectId, OffsetDateTime firstSeen, OffsetDateTime lastSeen) {}

  private record Finding(String kind, String subjectType, UUID subjectId, String audience, @Nullable UUID projectId, @Nullable UUID recipientId,
      String severity, String title, String detail, @Nullable UUID tell) {}

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Notifications notifications;
  private final ProjectAccess access;

  Alerts(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Notifications notifications, ProjectAccess access) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.notifications = notifications;
    this.access = access;
  }

  private boolean manager(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  /** Open alerts the signed-in person may see, most serious first. */
  @Transactional(readOnly = true)
  public List<Alert> mine() {
    var me = CurrentUser.require();
    boolean member = access.isMember(me.membershipId());
    if (!member) return List.of();
    return jdbc.sql("""
            select a.id, a.kind, a.severity, a.title, a.detail, a.subject_type, a.subject_id, a.project_id, a.first_seen, a.last_seen
            from alerts a left join projects p on p.id = a.project_id
            where a.status = 'open' and (
                   (a.audience = 'project' and\s""" + ProjectAccess.visibleTo() + """
                   )
                or (a.audience = 'person' and (a.recipient_id = :me or :manager))
                or (a.audience = 'recipient' and a.recipient_id = :me))
            order by case a.severity when 'critical' then 0 when 'warning' then 1 else 2 end, a.last_seen desc limit 100""")
        .params(Map.of("me", me.membershipId(), "member", true, "manager", manager(me.membershipId())))
        .query((rs, n) -> new Alert(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
            rs.getObject(7, UUID.class), rs.getObject(8, UUID.class), rs.getObject(9, OffsetDateTime.class), rs.getObject(10, OffsetDateTime.class))).list();
  }

  /** Hides an alert the person can see. It stays hidden until the problem clears and comes back. */
  public void dismiss(UUID id) {
    var me = CurrentUser.require();
    if (mine().stream().noneMatch(a -> a.id().equals(id))) throw ApiException.notFound("There is no such alert.");
    jdbc.sql("update alerts set status = 'dismissed', dismissed_by = ?, dismissed_at = now() where id = ? and status = 'open'").params(me.membershipId(), id).update();
    audit.record("alert.dismissed", "alert", id, Map.of());
  }

  /** Runs the scan now. For managers; the daily worker does the same for every workspace. */
  public int scanNow() {
    if (!manager(CurrentUser.require().membershipId())) throw ApiException.forbidden("Only people who manage the workspace can run a scan.");
    return scan();
  }

  /** Finds problems, opens new alerts, refreshes standing ones, and resolves ones that cleared. Returns the number of alerts now live. */
  public int scan() {
    var findings = new ArrayList<Finding>();
    findings.addAll(projectsBehind());
    findings.addAll(overloaded());
    findings.addAll(bottlenecks());
    findings.addAll(waitingApprovals());
    findings.addAll(waitingDecisions());

    var seen = new HashSet<String>();
    for (var f : findings) {
      seen.add(f.kind() + ":" + f.subjectId());
      int updated = jdbc.sql("""
           update alerts set severity = ?, title = ?, detail = ?, last_seen = now()
           where kind = ? and subject_id = ? and status in ('open', 'dismissed')""").params(f.severity(), f.title(), f.detail(), f.kind(), f.subjectId()).update();
      if (updated > 0) continue;
      jdbc.sql("""
           insert into alerts (id, tenant_id, kind, subject_type, subject_id, audience, project_id, recipient_id, severity, title, detail)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
          .params(UUID.randomUUID(), TenantContext.require(), f.kind(), f.subjectType(), f.subjectId(), f.audience(), f.projectId(), f.recipientId(), f.severity(),
              f.title(), f.detail()).update();
      if (f.tell() != null) notifications.notify(f.tell(), NotificationType.ALERT_RAISED, f.title(), f.detail(), "/insights/risks", null);
    }
    var live = jdbc.sql("select id, kind, subject_id from alerts where status in ('open', 'dismissed')")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class)}).list();
    for (var row : live) {
      if (!seen.contains(row[1] + ":" + row[2])) jdbc.sql("update alerts set status = 'resolved', resolved_at = now() where id = ?").param(row[0]).update();
    }
    return findings.size();
  }

  // ---- Rules -------------------------------------------------------------------------------

  /** A project where a quarter or more of the open work is overdue (and at least three tasks): warning; half or more: critical. */
  private List<Finding> projectsBehind() {
    return jdbc.sql("""
            select p.id, p.name, p.owner_id, count(*) filter (where t.due_date < current_date) as overdue, count(*) as open
            from projects p join tasks t on t.project_id = p.id
            where p.archived_at is null and p.status = 'active' and t.status_kind not in ('completed', 'canceled')
            group by p.id, p.name, p.owner_id
            having count(*) filter (where t.due_date < current_date) >= 3 and count(*) filter (where t.due_date < current_date) * 4 >= count(*)""")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          int overdue = rs.getInt(4);
          int open = rs.getInt(5);
          String sev = overdue * 2 >= open ? "critical" : "warning";
          return new Finding("project_overdue", "project", id, "project", id, null, sev, rs.getString(2) + " is falling behind",
              overdue + " of its " + open + " open tasks are overdue.", rs.getObject(3, UUID.class));
        }).list();
  }

  /** A person with more than 40 hours of estimated work due in one of this week and the next two (48 or more: critical). */
  private List<Finding> overloaded() {
    return jdbc.sql("""
            select t.assignee_id, u.name, date_trunc('week', t.due_date)::date as week, sum(t.estimate_minutes) as minutes
            from tasks t join projects p on p.id = t.project_id
            join memberships m on m.id = t.assignee_id and m.status = 'active' join users u on u.id = m.user_id
            where t.assignee_type = 'membership' and t.status_kind not in ('completed', 'canceled') and p.archived_at is null
              and t.estimate_minutes is not null and t.due_date >= date_trunc('week', current_date) and t.due_date < date_trunc('week', current_date) + interval '21 days'
            group by t.assignee_id, u.name, date_trunc('week', t.due_date)
            having sum(t.estimate_minutes) > ?
            order by sum(t.estimate_minutes) desc""").param(OVERLOAD_MINUTES)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, java.time.LocalDate.class), rs.getInt(4)}).list().stream()
        .collect(java.util.stream.Collectors.toMap(r -> (UUID) r[0], r -> r, (a, b) -> a, java.util.LinkedHashMap::new)).values().stream()
        .map(r -> {
          int minutes = (int) r[3];
          return new Finding("person_overload", "membership", (UUID) r[0], "person", null, (UUID) r[0], minutes >= CRITICAL_OVERLOAD_MINUTES ? "critical" : "warning",
              r[1] + " has more work than a week allows", String.format("%.0f hours of estimated work are due in the week of %s (a full week is 40).", minutes / 60.0, r[2]),
              (UUID) r[0]);
        }).toList();
  }

  /** An open task that is late or has nobody on it, and is holding up two or more others. */
  private List<Finding> bottlenecks() {
    return jdbc.sql("""
            select t.id, t.project_id, p.key || '-' || t.number, t.title, count(*), p.owner_id
            from tasks t join projects p on p.id = t.project_id
            join task_dependencies d on d.blocker_id = t.id
            join tasks b on b.id = d.blocked_id and b.status_kind not in ('completed', 'canceled')
            where t.status_kind not in ('completed', 'canceled') and p.archived_at is null and (t.due_date < current_date or t.assignee_id is null)
            group by t.id, t.project_id, p.key, t.number, t.title, p.owner_id
            having count(*) >= 2""")
        .query((rs, n) -> new Finding("bottleneck", "task", rs.getObject(1, UUID.class), "project", rs.getObject(2, UUID.class), null, "warning",
            rs.getString(3) + " is holding up " + rs.getInt(5) + " tasks", "\"" + rs.getString(4) + "\" is late or has no owner, and " + rs.getInt(5) + " open tasks wait on it.",
            rs.getObject(6, UUID.class))).list();
  }

  /** A workflow or agent approval that has waited more than three days for its approver. */
  private List<Finding> waitingApprovals() {
    var out = new ArrayList<Finding>();
    out.addAll(jdbc.sql("select id, approver_id, title from automation_approvals where status = 'pending' and created_at < now() - make_interval(days => ?)").param(WAITING_DAYS)
        .query((rs, n) -> new Finding("approval_waiting", "approval", rs.getObject(1, UUID.class), "recipient", null, rs.getObject(2, UUID.class), "warning",
            "An approval is waiting for you", "\"" + rs.getString(3) + "\" has waited more than " + WAITING_DAYS + " days.", rs.getObject(2, UUID.class))).list());
    out.addAll(jdbc.sql("""
            select p.id, r.acting_id, p.summary from agent_approvals p join agent_runs r on r.id = p.run_id
            where p.status = 'pending' and p.expires_at > now() and p.created_at < now() - make_interval(days => ?)""").param(WAITING_DAYS)
        .query((rs, n) -> new Finding("approval_waiting", "agent_approval", rs.getObject(1, UUID.class), "recipient", null, rs.getObject(2, UUID.class), "warning",
            "An agent's proposal is waiting for you", rs.getString(3) + " has waited more than " + WAITING_DAYS + " days.", rs.getObject(2, UUID.class))).list());
    return out;
  }

  /** A decision still marked "proposed" after two weeks. */
  private List<Finding> waitingDecisions() {
    return jdbc.sql("select id, decided_by, title from decisions where status = 'proposed' and created_at < now() - make_interval(days => ?)").param(DECISION_DAYS)
        .query((rs, n) -> new Finding("decision_waiting", "decision", rs.getObject(1, UUID.class), "person", null, rs.getObject(2, UUID.class), "info",
            "A decision has been open for weeks", "\"" + rs.getString(3) + "\" is still proposed after " + DECISION_DAYS + " days.", rs.getObject(2, UUID.class))).list();
  }
}
