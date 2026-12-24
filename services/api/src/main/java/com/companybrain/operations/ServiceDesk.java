package com.companybrain.operations;

import com.companybrain.audit.AuditLog;
import com.companybrain.automation.Automation;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Forms people fill in (HR, IT, leave, procurement) and the requests they create. Whoever handles a
 * form (its team, or the organisation's managers when it has none) works the queue. A request has an
 * SLA deadline; when the queue is opened, overdue requests are escalated once and their handler is told (ADR 0023).
 */
@Service
@Transactional
public class ServiceDesk {
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private final JdbcClient jdbc;
  private final Staff staff;
  private final Notifications notifications;
  private final Automation automation;
  private final AuditLog audit;

  ServiceDesk(JdbcClient jdbc, Staff staff, Notifications notifications, Automation automation, AuditLog audit) {
    this.audit = audit;
    this.jdbc = jdbc;
    this.staff = staff;
    this.notifications = notifications;
    this.automation = automation;
  }

  public record FormField(String key, String label, @Schema(allowableValues = {"text", "number", "date", "select"}) String type, boolean required, List<String> options) {}

  public record Form(UUID id, String name, @Schema(allowableValues = {"hr", "it", "leave", "procurement", "other"}) String category, String description,
      List<FormField> fields, @Nullable Integer slaHours, @Nullable UUID handlerTeamId, boolean published) {}

  public record Request(UUID id, UUID formId, String formName, String title, UUID requesterId, String requesterName, Map<String, String> data,
      @Schema(allowableValues = {"open", "in_progress", "resolved", "closed"}) String status, @Nullable UUID assigneeId, @Nullable String assigneeName,
      @Nullable Instant dueAt, boolean overdue, boolean escalated, Instant createdAt, boolean canHandle,
      @Schema(allowableValues = {"low", "normal", "high", "urgent"}) String priority, @Nullable Instant resolvedAt) {}

  public record ReportLine(String name, int count) {}

  /** withinDeadline and averageHours are empty when nothing that counts was finished. */
  public record RequestReport(int days, int opened, int finished, int openNow, int overdueNow, @Nullable Integer averageHours, @Nullable Integer withinDeadlinePercent,
      List<ReportLine> byForm, List<ReportLine> byPriority, List<ReportLine> byAssignee) {}

  public record Comment(UUID id, String authorName, String body, Instant createdAt) {}

  // ---- Forms -------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Form> forms() {
    var me = CurrentUser.require().membershipId();
    if (!staff.isMember(me)) return List.of();
    boolean all = staff.manages(me);
    return jdbc.sql("select id, name, category, description, fields, sla_hours, handler_team_id, published from forms where published or ? order by lower(name)").param(all)
        .query((rs, n) -> form(rs)).list();
  }

  private Form form(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Form(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
        JSON.readValue(rs.getString(5), new TypeReference<List<FormField>>() { }), rs.getObject(6, Integer.class), rs.getObject(7, UUID.class), rs.getBoolean(8));
  }

  private Form findForm(UUID id) {
    return jdbc.sql("select id, name, category, description, fields, sla_hours, handler_team_id, published from forms where id = ?").param(id)
        .query((rs, n) -> form(rs)).optional().orElseThrow(() -> ApiException.notFound("That form doesn't exist."));
  }

  public Form saveForm(@Nullable UUID id, String name, String category, @Nullable String description, List<FormField> fields, @Nullable Integer slaHours,
      @Nullable UUID handlerTeamId, boolean published) {
    var me = CurrentUser.require().membershipId();
    if (!staff.manages(me)) throw ApiException.forbidden("Only people who manage the organisation can change forms.");
    if (name == null || name.isBlank() || name.strip().length() > 120) throw ApiException.badRequest("bad_name", "Name the form in under 120 characters.");
    if (!List.of("hr", "it", "leave", "procurement", "other").contains(category)) throw ApiException.badRequest("bad_category", "Choose HR, IT, leave, procurement or other.");
    if (slaHours != null && (slaHours < 1 || slaHours > 8760)) throw ApiException.badRequest("bad_sla", "An SLA is 1 hour up to a year.");
    var keys = new java.util.HashSet<String>();
    for (var f : fields == null ? List.<FormField>of() : fields) {
      if (f.key() == null || !f.key().matches("[a-z][a-z0-9_]{0,30}") || !keys.add(f.key())) throw ApiException.badRequest("bad_field", "Each field needs a unique lower-case key.");
      if (!List.of("text", "number", "date", "select").contains(f.type())) throw ApiException.badRequest("bad_field", "A field is text, number, date or select.");
      if ("select".equals(f.type()) && (f.options() == null || f.options().isEmpty())) throw ApiException.badRequest("bad_field", "A select field needs options.");
    }
    String json = JSON.writeValueAsString(fields == null ? List.of() : fields);
    UUID formId = id == null ? UUID.randomUUID() : id;
    if (id == null) {
      jdbc.sql("insert into forms (id, tenant_id, name, category, description, fields, sla_hours, handler_team_id, published, created_by) values (?, ?, ?, ?, ?, cast(? as jsonb), ?, ?, ?, ?)")
          .params(formId, TenantContext.require(), name.strip(), category, description == null ? "" : description.strip(), json, slaHours, handlerTeamId, published, me).update();
    } else {
      findForm(id);
      jdbc.sql("update forms set name = ?, category = ?, description = ?, fields = cast(? as jsonb), sla_hours = ?, handler_team_id = ?, published = ? where id = ?")
          .params(name.strip(), category, description == null ? "" : description.strip(), json, slaHours, handlerTeamId, published, id).update();
    }
    return findForm(formId);
  }

  // ---- Requests ----------------------------------------------------------------------------

  private boolean handles(UUID me, Form f) {
    if (f.handlerTeamId() != null) return staff.teamMembers(f.handlerTeamId()).contains(me) || staff.manages(me);
    return staff.manages(me);
  }

  private static final List<String> PRIORITIES = List.of("low", "normal", "high", "urgent");

  private static String priority(String p) {
    if (!PRIORITIES.contains(p)) throw ApiException.badRequest("bad_priority", "Choose low, normal, high or urgent.");
    return p;
  }

  public Request submit(UUID formId, Map<String, String> data, @Nullable String wanted) {
    String priority = priority(wanted == null ? "normal" : wanted);
    var me = CurrentUser.require();
    if (!staff.isMember(me.membershipId())) throw ApiException.forbidden("Requests are for members of the workspace.");
    var f = findForm(formId);
    if (!f.published()) throw ApiException.notFound("That form doesn't exist.");
    var clean = new HashMap<String, String>();
    for (var field : f.fields()) {
      String v = data == null ? null : data.get(field.key());
      v = v == null ? "" : v.strip();
      if (v.isEmpty()) {
        if (field.required()) throw ApiException.badRequest("missing_field", field.label() + " is required.");
        continue;
      }
      if (v.length() > 2000) throw ApiException.badRequest("bad_value", field.label() + " is too long.");
      try {
        switch (field.type()) {
          case "number" -> Double.parseDouble(v);
          case "date" -> java.time.LocalDate.parse(v);
          case "select" -> {
            if (!field.options().contains(v)) throw ApiException.badRequest("bad_option", "Choose one of the options for " + field.label() + ".");
          }
          default -> { }
        }
      } catch (NumberFormatException | java.time.format.DateTimeParseException e) {
        throw ApiException.badRequest("bad_value", field.label() + " isn't a valid " + field.type() + ".");
      }
      clean.put(field.key(), v);
    }
    String first = f.fields().stream().filter(x -> "text".equals(x.type())).map(x -> clean.get(x.key())).filter(java.util.Objects::nonNull).findFirst().orElse(null);
    String title = (f.name() + (first == null ? "" : ": " + first));
    if (title.length() > 200) title = title.substring(0, 200);
    UUID id = UUID.randomUUID();
    var due = f.slaHours() == null ? null : OffsetDateTime.now(ZoneOffset.UTC).plusHours(f.slaHours());
    jdbc.sql("insert into requests (id, tenant_id, form_id, title, requester_id, data, due_at, priority) values (?, ?, ?, ?, ?, cast(? as jsonb), ?, ?)")
        .params(id, TenantContext.require(), formId, title, me.membershipId(), JSON.writeValueAsString(clean), due, priority).update();
    var handlers = f.handlerTeamId() == null ? List.<UUID>of() : staff.teamMembers(f.handlerTeamId());
    notifications.notify(handlers, NotificationType.REQUEST_ASSIGNED, me.name() + " sent a request: " + title, null, "/operations/requests/" + id, me.membershipId());
    var payload = new HashMap<String, Object>();
    payload.put("requestId", id.toString());
    payload.put("formId", formId.toString());
    payload.put("formName", f.name());
    payload.put("category", f.category());
    payload.put("requesterId", me.membershipId().toString());
    payload.put("title", title);
    payload.put("priority", priority);
    automation.fire("request.created", payload);
    return get(id);
  }

  private static final String SELECT = """
      select r.id, r.form_id, f.name, r.title, r.requester_id, ru.name, r.data, r.status, r.assignee_id, au.name, r.due_at, r.escalated_at, r.created_at, r.priority, r.resolved_at
      from requests r join forms f on f.id = r.form_id join memberships rm on rm.id = r.requester_id join users ru on ru.id = rm.user_id
      left join memberships am on am.id = r.assignee_id left join users au on au.id = am.user_id""";

  private Request request(java.sql.ResultSet rs, UUID me) throws java.sql.SQLException {
    var due = rs.getObject(11, OffsetDateTime.class);
    String status = rs.getString(8);
    boolean open = "open".equals(status) || "in_progress".equals(status);
    var form = findForm(rs.getObject(2, UUID.class));
    return new Request(rs.getObject(1, UUID.class), form.id(), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6),
        JSON.readValue(rs.getString(7), new TypeReference<Map<String, String>>() { }), status, rs.getObject(9, UUID.class), rs.getString(10),
        due == null ? null : due.toInstant(), open && due != null && due.isBefore(OffsetDateTime.now()), rs.getObject(12) != null, rs.getObject(13, OffsetDateTime.class).toInstant(), handles(me, form),
        rs.getString(14), rs.getObject(15, OffsetDateTime.class) == null ? null : rs.getObject(15, OffsetDateTime.class).toInstant());
  }

  @Transactional(readOnly = true)
  public List<Request> mine() {
    var me = CurrentUser.require().membershipId();
    return jdbc.sql(SELECT + " where r.requester_id = ? order by r.created_at desc limit 200").param(me).query((rs, n) -> request(rs, me)).list();
  }

  /** Requests for the forms this person handles. Overdue ones are escalated once as a side effect. */
  public List<Request> queue() {
    var me = CurrentUser.require().membershipId();
    escalateOverdue();
    return jdbc.sql(SELECT + " order by (r.status in ('resolved','closed')), array_position(array['urgent', 'high', 'normal', 'low'], r.priority), r.due_at nulls last, r.created_at limit 300")
        .query((rs, n) -> request(rs, me)).list().stream().filter(Request::canHandle).toList();
  }

  void escalateOverdue() {
    var late = jdbc.sql("select r.id, r.form_id, r.title, r.assignee_id from requests r where r.status in ('open', 'in_progress') and r.due_at < now() and r.escalated_at is null")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class)}).list();
    for (var l : late) {
      jdbc.sql("update requests set escalated_at = now() where id = ?").param(l[0]).update();
      var form = findForm((UUID) l[1]);
      var who = new ArrayList<UUID>();
      if (l[3] != null) who.add((UUID) l[3]);
      if (form.handlerTeamId() != null) who.addAll(staff.teamMembers(form.handlerTeamId()));
      notifications.notify(who, NotificationType.REQUEST_ASSIGNED, "Past its deadline: " + l[2], null, "/operations/requests/" + l[0], null);
    }
  }

  @Transactional(readOnly = true)
  public Request get(UUID id) {
    var me = CurrentUser.require().membershipId();
    var r = jdbc.sql(SELECT + " where r.id = ?").param(id).query((rs, n) -> request(rs, me)).optional().orElseThrow(() -> ApiException.notFound("That request doesn't exist."));
    if (!r.requesterId().equals(me) && !r.canHandle()) throw ApiException.notFound("That request doesn't exist.");
    return r;
  }

  public Request update(UUID id, @Nullable String status, @Nullable UUID assigneeId, @Nullable String priority, boolean unassign) {
    var me = CurrentUser.require();
    var r = get(id);
    if (!r.canHandle()) throw ApiException.forbidden("Only the people who handle this form can work its requests.");
    if (status != null) {
      if (!List.of("open", "in_progress", "resolved", "closed").contains(status)) throw ApiException.badRequest("bad_status", "A request is open, in progress, resolved or closed.");
      jdbc.sql("update requests set status = ?, resolved_at = case when ? in ('resolved','closed') then coalesce(resolved_at, now()) end where id = ?").params(status, status, id).update();
      audit.record("request." + status, "request", id, java.util.Map.of("title", r.title()));
      notifications.notify(r.requesterId(), NotificationType.REQUEST_UPDATED, "Your request is now " + status.replace('_', ' ') + ": " + r.title(), null, "/operations/requests/" + id, me.membershipId());
    }
    if (priority != null) jdbc.sql("update requests set priority = ? where id = ?").params(priority(priority), id).update();
    if (unassign) jdbc.sql("update requests set assignee_id = null where id = ?").param(id).update();
    else if (assigneeId != null) {
      if (!staff.activeMember(assigneeId)) throw ApiException.badRequest("bad_assignee", "Choose someone in this workspace.");
      jdbc.sql("update requests set assignee_id = ? where id = ?").params(assigneeId, id).update();
      notifications.notify(assigneeId, NotificationType.REQUEST_ASSIGNED, "Assigned to you: " + r.title(), null, "/operations/requests/" + id, me.membershipId());
    }
    return get(id);
  }

  @Transactional(readOnly = true)
  public List<Comment> comments(UUID id) {
    get(id);
    return jdbc.sql("select c.id, u.name, c.body, c.created_at from request_comments c join memberships m on m.id = c.author_id join users u on u.id = m.user_id where c.request_id = ? order by c.created_at")
        .param(id).query((rs, n) -> new Comment(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class).toInstant())).list();
  }

  public List<Comment> comment(UUID id, String body) {
    var me = CurrentUser.require();
    var r = get(id);
    String text = body == null ? "" : body.strip();
    if (text.isEmpty() || text.length() > 4000) throw ApiException.badRequest("bad_body", "Write a comment under 4,000 characters.");
    jdbc.sql("insert into request_comments (id, tenant_id, request_id, author_id, body) values (?, ?, ?, ?, ?)").params(UUID.randomUUID(), TenantContext.require(), id, me.membershipId(), text).update();
    UUID other = me.membershipId().equals(r.requesterId()) ? r.assigneeId() : r.requesterId();
    if (other != null) notifications.notify(other, NotificationType.REQUEST_UPDATED, me.name() + " commented on " + r.title(), text, "/operations/requests/" + id, me.membershipId());
    return comments(id);
  }

  /** How the service desk is doing over the last so many days, for the organisation's managers. */
  @Transactional(readOnly = true)
  public RequestReport report(int days) {
    if (!staff.manages(CurrentUser.require().membershipId())) throw ApiException.forbidden("Only people who manage the organisation can see this report.");
    if (days < 1 || days > 366) throw ApiException.badRequest("bad_days", "Choose from 1 to 366 days.");
    var since = OffsetDateTime.now(ZoneOffset.UTC).minusDays(days);
    return jdbc.sql("""
            select count(*) filter (where created_at >= :since), count(*) filter (where resolved_at >= :since),
                   count(*) filter (where status in ('open', 'in_progress')), count(*) filter (where status in ('open', 'in_progress') and due_at < now()),
                   round(avg(extract(epoch from resolved_at - created_at) / 3600) filter (where resolved_at >= :since))::int,
                   round(100.0 * count(*) filter (where resolved_at >= :since and resolved_at <= due_at) / nullif(count(*) filter (where resolved_at >= :since and due_at is not null), 0))::int
            from requests""").param("since", since)
        .query((rs, n) -> new RequestReport(days, rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getObject(5, Integer.class), rs.getObject(6, Integer.class),
            lines("select f.name, count(*) from requests r join forms f on f.id = r.form_id where r.created_at >= :since group by f.id, f.name order by 2 desc, 1", since),
            lines("select r.priority, count(*) from requests r where r.created_at >= :since group by r.priority order by array_position(array['urgent', 'high', 'normal', 'low'], r.priority)", since),
            lines("select coalesce(u.name, 'Nobody'), count(*) from requests r left join memberships m on m.id = r.assignee_id left join users u on u.id = m.user_id where r.created_at >= :since group by m.id, u.name order by 2 desc, 1", since))).single();
  }

  private List<ReportLine> lines(String sql, OffsetDateTime since) {
    return jdbc.sql(sql).param("since", since).query((rs, n) -> new ReportLine(rs.getString(1), rs.getInt(2))).list();
  }
}
