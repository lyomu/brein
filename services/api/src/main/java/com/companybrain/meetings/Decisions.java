package com.companybrain.meetings;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.calendar.Events;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.work.Tasks;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The decision register: what was decided, by whom, when, why, and the work that followed.
 * A decision made in a meeting is as visible as that meeting; one made outside a meeting is
 * visible to every member. Tasks that followed show only to people who can open them.
 */
@Service
@Transactional
public class Decisions {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Events events;
  private final Tasks tasks;
  private final AuditLog audit;

  Decisions(JdbcClient jdbc, PermissionService permissions, Events events, Tasks tasks, AuditLog audit) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.events = events;
    this.tasks = tasks;
    this.audit = audit;
  }

  public record FollowedBy(UUID taskId, String key, String title, String status) {}

  public record Decision(UUID id, String title, String rationale, @Schema(allowableValues = {"proposed", "decided", "superseded"}) String status,
      UUID decidedById, String decidedByName, LocalDate decidedOn, @Nullable UUID meetingId, @Nullable String meetingTitle, @Nullable UUID supersedes,
      List<FollowedBy> followedBy, int hiddenTaskCount, boolean canEdit) {}

  private record Row(UUID id, String title, String rationale, String status, UUID by, String byName, LocalDate on, UUID meeting, UUID eventId,
      UUID supersedes) {}

  private static final String SELECT = """
      select d.id, d.title, d.rationale, d.status, d.decided_by, u.name, d.decided_on, d.meeting_id, mt.event_id, d.supersedes
      from decisions d join memberships m on m.id = d.decided_by join users u on u.id = m.user_id
      left join meetings mt on mt.id = d.meeting_id""";

  private static Row row(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6),
        rs.getObject(7, LocalDate.class), rs.getObject(8, UUID.class), rs.getObject(9, UUID.class), rs.getObject(10, UUID.class));
  }

  private boolean isMember(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.MEMBERS_VIEW);
  }

  /** Visible when the person is a member and, for a meeting decision, can see the meeting's event. */
  private boolean visible(Row r, UUID me) {
    if (!isMember(me)) return false;
    if (r.eventId() == null) return true;
    return events.find(r.eventId()).isPresent();
  }

  @Transactional(readOnly = true)
  public List<Decision> list(@Nullable String query, @Nullable UUID meetingId) {
    var me = CurrentUser.require();
    var rows = jdbc.sql(SELECT + " where (cast(:meeting as uuid) is null or d.meeting_id = cast(:meeting as uuid))"
            + " and (cast(:q as text) is null or d.title ilike cast(:q as text) or d.rationale ilike cast(:q as text)) order by d.decided_on desc, d.created_at desc limit 200")
        .param("meeting", meetingId).param("q", query == null || query.isBlank() ? null : "%" + query.strip() + "%").query((rs, n) -> row(rs)).list();
    return rows.stream().filter(r -> visible(r, me.membershipId())).map(r -> build(r, me.membershipId())).toList();
  }

  @Transactional(readOnly = true)
  public Decision get(UUID id) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!visible(r, me.membershipId())) throw ApiException.notFound("That decision doesn't exist.");
    return build(r, me.membershipId());
  }

  private Row load(UUID id) {
    return jdbc.sql(SELECT + " where d.id = ?").param(id).query((rs, n) -> row(rs)).optional().orElseThrow(() -> ApiException.notFound("That decision doesn't exist."));
  }

  private Decision build(Row r, UUID me) {
    var followed = new ArrayList<FollowedBy>();
    int hidden = 0;
    for (UUID t : jdbc.sql("select task_id from decision_tasks where decision_id = ?").param(r.id()).query(UUID.class).list()) {
      var task = tasks.find(t);
      if (task.isPresent()) followed.add(new FollowedBy(t, task.get().key(), task.get().title(), task.get().statusName()));
      else hidden++;
    }
    String meetingTitle = r.eventId() == null ? null : events.find(r.eventId()).map(Events.EventDetail::title).orElse(null);
    return new Decision(r.id(), r.title(), r.rationale(), r.status(), r.by(), r.byName(), r.on(), r.meeting(), meetingTitle, r.supersedes(), followed, hidden,
        r.by().equals(me) || permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE));
  }

  public Decision create(String title, @Nullable String rationale, @Nullable String status, @Nullable LocalDate decidedOn, @Nullable UUID meetingId,
      @Nullable UUID supersedes, @Nullable List<UUID> taskIds) {
    var me = CurrentUser.require();
    if (!isMember(me.membershipId())) throw ApiException.forbidden("The decision register is for members of the workspace.");
    if (meetingId != null) {
      UUID eventId = jdbc.sql("select event_id from meetings where id = ?").param(meetingId).query(UUID.class).optional()
          .orElseThrow(() -> ApiException.notFound("That meeting doesn't exist."));
      events.get(eventId);
    }
    if (supersedes != null) get(supersedes);
    String state = status == null ? "decided" : status;
    if (!List.of("proposed", "decided", "superseded").contains(state)) throw ApiException.badRequest("bad_status", "A decision is proposed, decided or superseded.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into decisions (id, tenant_id, title, rationale, status, decided_by, decided_on, meeting_id, supersedes) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), clean(title), rationale == null ? "" : rationale.strip(), state, me.membershipId(),
            decidedOn == null ? LocalDate.now() : decidedOn, meetingId, supersedes).update();
    if (supersedes != null) jdbc.sql("update decisions set status = 'superseded', updated_at = now() where id = ?").param(supersedes).update();
    if (taskIds != null) for (UUID t : taskIds) linkTask(id, t);
    audit.record("decision.recorded", "decision", id, Map.of("title", title));
    return get(id);
  }

  public Decision update(UUID id, @Nullable String title, @Nullable String rationale, @Nullable String status) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!visible(r, me.membershipId())) throw ApiException.notFound("That decision doesn't exist.");
    if (!get(id).canEdit()) throw ApiException.forbidden("Only whoever recorded the decision can change it.");
    if (title != null) jdbc.sql("update decisions set title = ?, updated_at = now() where id = ?").params(clean(title), id).update();
    if (rationale != null) jdbc.sql("update decisions set rationale = ?, updated_at = now() where id = ?").params(rationale.strip(), id).update();
    if (status != null) {
      if (!List.of("proposed", "decided", "superseded").contains(status)) throw ApiException.badRequest("bad_status", "A decision is proposed, decided or superseded.");
      jdbc.sql("update decisions set status = ?, updated_at = now() where id = ?").params(status, id).update();
    }
    audit.record("decision.changed", "decision", id, Map.of());
    return get(id);
  }

  public Decision addTask(UUID id, UUID taskId) {
    get(id);
    linkTask(id, taskId);
    return get(id);
  }

  public Decision removeTask(UUID id, UUID taskId) {
    get(id);
    jdbc.sql("delete from decision_tasks where decision_id = ? and task_id = ?").params(id, taskId).update();
    return get(id);
  }

  private void linkTask(UUID decisionId, UUID taskId) {
    tasks.get(taskId); // the asker must be able to open the task
    jdbc.sql("insert into decision_tasks (tenant_id, decision_id, task_id) values (?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), decisionId, taskId).update();
  }

  private static String clean(@Nullable String s) {
    String t = s == null ? "" : s.strip();
    if (t.isEmpty() || t.length() > 300) throw ApiException.badRequest("bad_title", "State the decision in under 300 characters.");
    return t;
  }
}
