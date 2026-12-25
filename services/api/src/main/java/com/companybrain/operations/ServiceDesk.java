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
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Forms people fill in (HR, IT, leave, procurement) and the requests they create. Whoever handles a
 * form (its team, or the organisation's managers when it has none) works the queue. A request has a
 * resolution deadline from its form's SLA and a first-response deadline (a quarter of the SLA, at least an
 * hour). While it waits for the requester the clock stops. A worker warns handlers when most of the time
 * is gone and escalates once when the deadline passes (ADR 0023). Handlers can leave internal notes the
 * requester never sees.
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
      @Schema(allowableValues = {"open", "in_progress", "waiting", "resolved", "closed"}) String status, @Nullable UUID assigneeId, @Nullable String assigneeName,
      @Nullable Instant dueAt, boolean overdue, boolean escalated, Instant createdAt, boolean canHandle,
      @Schema(allowableValues = {"low", "normal", "high", "urgent"}) String priority, @Nullable Instant resolvedAt,
      @Schema(allowableValues = {"hr", "it", "leave", "procurement", "other"}) String formCategory,
      @Nullable Instant firstResponseDueAt, @Nullable Instant firstRespondedAt, @Nullable Instant waitingSince, boolean warned) {}

  /** How many requests the person handles are in each of the queue's views. */
  public record DeskQueueCounts(int mine, int unassigned, int open, int overdue, int done) {}

  public record ReportLine(String name, int count) {}

  /** withinDeadline and averageHours are empty when nothing that counts was finished. */
  public record RequestReport(int days, int opened, int finished, int openNow, int overdueNow, @Nullable Integer averageHours, @Nullable Integer withinDeadlinePercent,
      List<ReportLine> byForm, List<ReportLine> byPriority, List<ReportLine> byAssignee) {}

  public record Comment(UUID id, String authorName, String body, Instant createdAt, boolean internal, UUID authorId) {}

  /**
   * One entry on a request's timeline. A reply or note has an author and a body; an event has a kind
   * and, for status, assignee and priority, the new value in detail.
   */
  public record DeskTimelineEntry(UUID id, @Schema(allowableValues = {"reply", "note", "event"}) String type,
      @Schema(allowableValues = {"created", "status", "assignee", "priority", "escalated", "warned"}) @Nullable String kind,
      @Nullable UUID authorId, @Nullable String authorName, String body, Instant at) {}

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

  // ---- Who is looking ----------------------------------------------------------------------

  /** The person asking, whether they manage the organisation, and their teams: enough to say which forms they handle. */
  private record Viewer(UUID me, boolean manager, Set<UUID> teams) {
    boolean handles(@Nullable UUID handlerTeamId) {
      return manager || (handlerTeamId != null && teams.contains(handlerTeamId));
    }
  }

  private Viewer viewer() {
    UUID me = CurrentUser.require().membershipId();
    return new Viewer(me, staff.manages(me), staff.teamsOf(me));
  }

  /** The SQL test for "a request on a form this person handles", with :me and :manager bound. */
  private static final String HANDLED = " (:manager or f.handler_team_id in (select tm.team_id from team_members tm where tm.membership_id = :me)) ";

  // ---- Requests ----------------------------------------------------------------------------

  private static final List<String> PRIORITIES = List.of("low", "normal", "high", "urgent");
  private static final List<String> STATUSES = List.of("open", "in_progress", "waiting", "resolved", "closed");

  private static String priority(String p) {
    if (!PRIORITIES.contains(p)) throw ApiException.badRequest("bad_priority", "Choose low, normal, high or urgent.");
    return p;
  }

  /** The first reply is due in a quarter of the SLA, but never in under an hour. */
  static int firstResponseHours(int slaHours) {
    return Math.max(1, Math.round(slaHours / 4f));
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
    var now = OffsetDateTime.now(ZoneOffset.UTC);
    var due = f.slaHours() == null ? null : now.plusHours(f.slaHours());
    var firstDue = f.slaHours() == null ? null : now.plusHours(firstResponseHours(f.slaHours()));
    jdbc.sql("insert into requests (id, tenant_id, form_id, title, requester_id, data, due_at, first_response_due_at, priority) values (?, ?, ?, ?, ?, cast(? as jsonb), ?, ?, ?)")
        .params(id, TenantContext.require(), formId, title, me.membershipId(), JSON.writeValueAsString(clean), due, firstDue, priority).update();
    event(id, "created", "", me.membershipId());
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
      select r.id, r.form_id, f.name, r.title, r.requester_id, ru.name, r.data, r.status, r.assignee_id, au.name, r.due_at, r.escalated_at, r.created_at, r.priority, r.resolved_at,
             f.handler_team_id, f.category, r.first_response_due_at, r.first_responded_at, r.waiting_since, r.warned_at
      from requests r join forms f on f.id = r.form_id join memberships rm on rm.id = r.requester_id join users ru on ru.id = rm.user_id
      left join memberships am on am.id = r.assignee_id left join users au on au.id = am.user_id\s""";

  private static Instant instant(java.sql.ResultSet rs, int col) throws java.sql.SQLException {
    var t = rs.getObject(col, OffsetDateTime.class);
    return t == null ? null : t.toInstant();
  }

  private Request request(java.sql.ResultSet rs, Viewer v) throws java.sql.SQLException {
    var due = rs.getObject(11, OffsetDateTime.class);
    String status = rs.getString(8);
    boolean running = "open".equals(status) || "in_progress".equals(status);
    return new Request(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6),
        JSON.readValue(rs.getString(7), new TypeReference<Map<String, String>>() { }), status, rs.getObject(9, UUID.class), rs.getString(10),
        due == null ? null : due.toInstant(), running && due != null && due.isBefore(OffsetDateTime.now()), rs.getObject(12) != null, instant(rs, 13),
        v.handles(rs.getObject(16, UUID.class)), rs.getString(14), instant(rs, 15), rs.getString(17), instant(rs, 18), instant(rs, 19), instant(rs, 20), rs.getObject(21) != null);
  }

  @Transactional(readOnly = true)
  public List<Request> mine() {
    var v = viewer();
    return jdbc.sql(SELECT + " where r.requester_id = ? order by r.created_at desc limit 200").param(v.me()).query((rs, n) -> request(rs, v)).list();
  }

  /** The views of the queue. "all" is everything the person handles, finished requests last. */
  static final List<String> VIEWS = List.of("all", "mine", "unassigned", "open", "overdue", "done");

  private static final String RUNNING = " r.status in ('open', 'in_progress') ";
  private static final String UNFINISHED = " r.status in ('open', 'in_progress', 'waiting') ";

  private static String viewWhere(String view) {
    return switch (view) {
      case "mine" -> " and r.assignee_id = :me and" + UNFINISHED;
      case "unassigned" -> " and r.assignee_id is null and" + UNFINISHED;
      case "open" -> " and" + UNFINISHED;
      case "overdue" -> " and" + RUNNING + "and r.due_at < now()";
      case "done" -> " and r.status in ('resolved', 'closed')";
      default -> "";
    };
  }

  /**
   * Requests on the forms this person handles, in one of the views, optionally narrowed by a search over
   * the title and requester, a form, a priority or an assignee. Escalation is the worker's job, not this read's.
   */
  @Transactional(readOnly = true)
  public List<Request> queue(@Nullable String view, @Nullable String q, @Nullable UUID formId, @Nullable String wantedPriority, @Nullable UUID assigneeId) {
    var v = viewer();
    String chosen = view == null || view.isBlank() ? "all" : view;
    if (!VIEWS.contains(chosen)) throw ApiException.badRequest("bad_view", "Choose all, mine, unassigned, open, overdue or done.");
    var sql = new StringBuilder(SELECT).append(" where").append(HANDLED).append(viewWhere(chosen));
    var params = new HashMap<String, Object>();
    params.put("me", v.me());
    params.put("manager", v.manager());
    if (q != null && !q.isBlank()) {
      sql.append(" and (r.title ilike :q or ru.name ilike :q)");
      params.put("q", "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
    }
    if (formId != null) {
      sql.append(" and r.form_id = :form");
      params.put("form", formId);
    }
    if (wantedPriority != null && !wantedPriority.isBlank()) {
      sql.append(" and r.priority = :priority");
      params.put("priority", priority(wantedPriority));
    }
    if (assigneeId != null) {
      sql.append(" and r.assignee_id = :assignee");
      params.put("assignee", assigneeId);
    }
    sql.append(" order by (r.status in ('resolved','closed')), (r.status = 'waiting'), array_position(array['urgent', 'high', 'normal', 'low'], r.priority), r.due_at nulls last, r.created_at limit 300");
    return jdbc.sql(sql.toString()).params(params).query((rs, n) -> request(rs, v)).list();
  }

  @Transactional(readOnly = true)
  public DeskQueueCounts queueCounts() {
    var v = viewer();
    String sql = "select count(*) filter (where r.assignee_id = :me and" + UNFINISHED + "),"
        + " count(*) filter (where r.assignee_id is null and" + UNFINISHED + "),"
        + " count(*) filter (where" + UNFINISHED + "),"
        + " count(*) filter (where" + RUNNING + "and r.due_at < now()),"
        + " count(*) filter (where r.status in ('resolved', 'closed'))"
        + " from requests r join forms f on f.id = r.form_id where" + HANDLED;
    return jdbc.sql(sql)
        .param("me", v.me()).param("manager", v.manager())
        .query((rs, n) -> new DeskQueueCounts(rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getInt(5))).single();
  }

  /** The people to tell about a request no one has picked up, or everyone on its form's team as well as its assignee. */
  private List<UUID> handlersOf(@Nullable UUID handlerTeamId, @Nullable UUID assigneeId) {
    var who = new LinkedHashSet<UUID>();
    if (assigneeId != null) who.add(assigneeId);
    if (handlerTeamId != null) who.addAll(staff.teamMembers(handlerTeamId));
    return List.copyOf(who);
  }

  /**
   * Escalates, once, every running request whose deadline has passed, and tells its assignee and form team.
   * Called by {@link ServiceDeskWorker} for each workspace. Returns how many were escalated.
   */
  int escalateOverdue() {
    var late = jdbc.sql("""
            update requests r set escalated_at = now() from forms f
            where f.id = r.form_id and r.status in ('open', 'in_progress') and r.due_at < now() and r.escalated_at is null
            returning r.id, r.title, r.assignee_id, f.handler_team_id""")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getObject(4, UUID.class)}).list();
    for (var l : late) {
      event((UUID) l[0], "escalated", "", null);
      notifications.notify(handlersOf((UUID) l[3], (UUID) l[2]), NotificationType.REQUEST_ASSIGNED, "Past its deadline: " + l[1], null, "/operations/requests/" + l[0], null);
    }
    return late.size();
  }

  /** Warns, once, about running requests that have used four fifths of their time and are not yet late. Returns how many. */
  int warnNearlyDue() {
    var close = jdbc.sql("""
            update requests r set warned_at = now() from forms f
            where f.id = r.form_id and r.status in ('open', 'in_progress') and r.warned_at is null and r.escalated_at is null
              and r.due_at >= now() and now() >= r.due_at - (r.due_at - r.created_at) / 5
            returning r.id, r.title, r.assignee_id, f.handler_team_id, r.due_at""")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getObject(4, UUID.class)}).list();
    for (var c : close) {
      event((UUID) c[0], "warned", "", null);
      notifications.notify(handlersOf((UUID) c[3], (UUID) c[2]), NotificationType.REQUEST_ASSIGNED, "Nearly due: " + c[1], null, "/operations/requests/" + c[0], null);
    }
    return close.size();
  }

  @Transactional(readOnly = true)
  public Request get(UUID id) {
    var v = viewer();
    var r = jdbc.sql(SELECT + " where r.id = ?").param(id).query((rs, n) -> request(rs, v)).optional().orElseThrow(() -> ApiException.notFound("That request doesn't exist."));
    if (!r.requesterId().equals(v.me()) && !r.canHandle()) throw ApiException.notFound("That request doesn't exist.");
    return r;
  }

  private void event(UUID requestId, String kind, String detail, @Nullable UUID actor) {
    jdbc.sql("insert into request_events (id, tenant_id, request_id, kind, detail, actor_id) values (?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), requestId, kind, detail.length() > 300 ? detail.substring(0, 300) : detail, actor).update();
  }

  /** Moves a request to a status. Leaving "waiting" adds the time spent waiting to its deadlines, so waiting never counts against the SLA. */
  private void setStatus(UUID id, String from, String status) {
    if (from.equals(status)) return;
    if ("waiting".equals(from)) {
      jdbc.sql("""
          update requests set due_at = due_at + (now() - waiting_since),
                 first_response_due_at = case when first_responded_at is null then first_response_due_at + (now() - waiting_since) else first_response_due_at end,
                 waiting_since = null where id = ? and waiting_since is not null""").param(id).update();
    }
    jdbc.sql("""
        update requests set status = ?, resolved_at = case when ? in ('resolved','closed') then coalesce(resolved_at, now()) end,
               waiting_since = case when ? = 'waiting' then now() else waiting_since end where id = ?""").params(status, status, status, id).update();
  }

  public Request update(UUID id, @Nullable String status, @Nullable UUID assigneeId, @Nullable String priority, boolean unassign) {
    var me = CurrentUser.require();
    var r = get(id);
    if (!r.canHandle()) throw ApiException.forbidden("Only the people who handle this form can work its requests.");
    if (status != null && !status.equals(r.status())) {
      if (!STATUSES.contains(status)) throw ApiException.badRequest("bad_status", "A request is open, in progress, waiting, resolved or closed.");
      setStatus(id, r.status(), status);
      event(id, "status", status, me.membershipId());
      audit.record("request." + status, "request", id, java.util.Map.of("title", r.title()));
      String said = "waiting".equals(status) ? "waiting for you" : status.replace('_', ' ');
      notifications.notify(r.requesterId(), NotificationType.REQUEST_UPDATED, "Your request is now " + said + ": " + r.title(), null, "/operations/requests/" + id, me.membershipId());
    }
    if (priority != null && !priority.equals(r.priority())) {
      jdbc.sql("update requests set priority = ? where id = ?").params(priority(priority), id).update();
      event(id, "priority", priority, me.membershipId());
    }
    if (unassign) {
      if (r.assigneeId() != null) {
        jdbc.sql("update requests set assignee_id = null where id = ?").param(id).update();
        event(id, "assignee", "", me.membershipId());
      }
    } else if (assigneeId != null && !assigneeId.equals(r.assigneeId())) {
      if (!staff.activeMember(assigneeId)) throw ApiException.badRequest("bad_assignee", "Choose someone in this workspace.");
      jdbc.sql("update requests set assignee_id = ? where id = ?").params(assigneeId, id).update();
      event(id, "assignee", staff.name(assigneeId), me.membershipId());
      if (!assigneeId.equals(me.membershipId())) {
        notifications.notify(assigneeId, NotificationType.REQUEST_ASSIGNED, "Assigned to you: " + r.title(), null, "/operations/requests/" + id, me.membershipId());
      }
    }
    return get(id);
  }

  private static final String COMMENTS = """
      select c.id, u.name, c.body, c.created_at, c.internal, c.author_id from request_comments c join memberships m on m.id = c.author_id join users u on u.id = m.user_id
      where c.request_id = ? and (? or not c.internal) order by c.created_at, c.id""";

  /** The conversation on a request. Internal notes only reach the people who handle it. */
  @Transactional(readOnly = true)
  public List<Comment> comments(UUID id) {
    var r = get(id);
    return jdbc.sql(COMMENTS).params(id, r.canHandle())
        .query((rs, n) -> new Comment(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getBoolean(5), rs.getObject(6, UUID.class)))
        .list();
  }

  /** Replies, internal notes (for handlers only) and what happened to the request, oldest first. */
  @Transactional(readOnly = true)
  public List<DeskTimelineEntry> timeline(UUID id) {
    var out = new ArrayList<DeskTimelineEntry>();
    for (var c : comments(id)) out.add(new DeskTimelineEntry(c.id(), c.internal() ? "note" : "reply", null, c.authorId(), c.authorName(), c.body(), c.createdAt()));
    out.addAll(jdbc.sql("""
            select e.id, e.kind, e.actor_id, u.name, e.detail, e.created_at from request_events e
            left join memberships m on m.id = e.actor_id left join users u on u.id = m.user_id where e.request_id = ?""").param(id)
        .query((rs, n) -> new DeskTimelineEntry(rs.getObject(1, UUID.class), "event", rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class).toInstant())).list());
    out.sort(Comparator.comparing(DeskTimelineEntry::at).thenComparing(e -> "event".equals(e.type()) ? 0 : 1));
    return out;
  }

  /**
   * Adds a reply, or for a handler an internal note. A handler's first reply to someone else's request
   * meets the first-response deadline. A reply from the requester while the request waits on them puts it
   * back in progress.
   */
  public List<Comment> comment(UUID id, String body, boolean internal) {
    var me = CurrentUser.require();
    var r = get(id);
    String text = body == null ? "" : body.strip();
    if (text.isEmpty() || text.length() > 4000) throw ApiException.badRequest("bad_body", "Write a comment under 4,000 characters.");
    if (internal && !r.canHandle()) throw ApiException.forbidden("Only the people who handle this request can leave internal notes.");
    jdbc.sql("insert into request_comments (id, tenant_id, request_id, author_id, body, internal) values (?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), id, me.membershipId(), text, internal).update();
    boolean fromRequester = me.membershipId().equals(r.requesterId());
    if (internal) {
      if (r.assigneeId() != null && !r.assigneeId().equals(me.membershipId())) {
        notifications.notify(r.assigneeId(), NotificationType.REQUEST_ASSIGNED, me.name() + " left a note on " + r.title(), text, "/operations/requests/" + id, me.membershipId());
      }
      return comments(id);
    }
    if (!fromRequester && r.canHandle()) {
      jdbc.sql("update requests set first_responded_at = now() where id = ? and first_responded_at is null").param(id).update();
    }
    if (fromRequester && "waiting".equals(r.status())) {
      setStatus(id, "waiting", "in_progress");
      event(id, "status", "in_progress", me.membershipId());
    }
    if (fromRequester) {
      List<UUID> who = r.assigneeId() != null ? List.of(r.assigneeId()) : handlersOf(findForm(r.formId()).handlerTeamId(), null);
      notifications.notify(who.stream().filter(x -> !x.equals(me.membershipId())).toList(), NotificationType.REQUEST_UPDATED, me.name() + " replied on " + r.title(), text,
          "/operations/requests/" + id, me.membershipId());
    } else {
      notifications.notify(r.requesterId(), NotificationType.REQUEST_UPDATED, me.name() + " replied on " + r.title(), text, "/operations/requests/" + id, me.membershipId());
    }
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
                   count(*) filter (where status in ('open', 'in_progress', 'waiting')), count(*) filter (where status in ('open', 'in_progress') and due_at < now()),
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
