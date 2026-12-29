package com.companybrain.work;

import com.companybrain.calendar.Availability;
import com.companybrain.calendar.OutOfOffice;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Estimates, manual time entries, the timeline with its critical path, and weekly workload set
 * against calendar busy time (ADR 0021). Everything follows the project's access rules, and a
 * person's workload counts only the tasks the asker can open.
 */
@Service
@Transactional
public class Effort {
  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final Availability availability;
  private final ObjectProvider<OutOfOffice> leave;

  Effort(JdbcClient jdbc, ProjectAccess access, Availability availability, ObjectProvider<OutOfOffice> leave) {
    this.jdbc = jdbc;
    this.access = access;
    this.availability = availability;
    this.leave = leave;
  }

  /** The workspace's working week (ADR 0033 update): which days, and the hours of each, kept in each person's own time zone. */
  record WorkWeek(Set<DayOfWeek> days, LocalTime start, LocalTime end, ZoneId workspaceZone) {
    static final WorkWeek DEFAULT = new WorkWeek(
        Set.of(DayOfWeek.MONDAY, DayOfWeek.TUESDAY, DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY), LocalTime.of(9, 0), LocalTime.of(17, 0),
        ZoneOffset.UTC);

    int dayMinutes() {
      return (int) Duration.between(start, end).toMinutes();
    }

    /** Working minutes in the seven days from this one. */
    int capacity(LocalDate from) {
      int n = 0;
      for (int d = 0; d < 7; d++) if (days.contains(from.plusDays(d).getDayOfWeek())) n++;
      return n * dayMinutes();
    }
  }

  private WorkWeek workWeek() {
    return jdbc.sql("select working_days, day_start, day_end, time_zone from tenant_settings").query((rs, n) -> {
      var days = new HashSet<DayOfWeek>();
      for (Object d : (Object[]) rs.getArray(1).getArray()) days.add(DayOfWeek.of(((Number) d).intValue()));
      return new WorkWeek(days, rs.getObject(2, LocalTime.class), rs.getObject(3, LocalTime.class), zone(rs.getString(4), ZoneOffset.UTC));
    }).optional().orElse(WorkWeek.DEFAULT);
  }

  private static ZoneId zone(@Nullable String id, ZoneId fallback) {
    try {
      return id == null || id.isBlank() ? fallback : ZoneId.of(id);
    } catch (java.time.DateTimeException e) {
      return fallback;
    }
  }

  /** A person's time zone: their own, else their location's, else the workspace's. */
  private ZoneId zoneOf(UUID membershipId, ZoneId workspace) {
    var row = jdbc.sql("""
            select u.time_zone, l.timezone from memberships m join users u on u.id = m.user_id
            left join employee_profiles ep on ep.membership_id = m.id left join locations l on l.id = ep.location_id
            where m.id = ?""").param(membershipId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional().orElse(new String[2]);
    return zone(row[0], zone(row[1], workspace));
  }

  public record TimeEntry(UUID id, UUID membershipId, String personName, int minutes, LocalDate workedOn, String note) {}

  public record TaskEffort(@Nullable LocalDate startDate, @Nullable LocalDate dueDate, @Nullable Integer estimateMinutes, int loggedMinutes,
      List<TimeEntry> entries) {}

  public record TimelineTask(UUID id, String key, String title, @Nullable UUID parentId, @Nullable LocalDate startDate, @Nullable LocalDate dueDate,
      String statusKind, @Nullable Integer estimateMinutes, @Nullable String assigneeName, boolean critical) {}

  public record TimelineEdge(UUID blockerId, UUID blockedId) {}

  public record Timeline(List<TimelineTask> tasks, List<TimelineEdge> edges, int criticalDays) {}

  /**
   * One person's week. {@code capacityMinutes} is the workspace's working week; {@code leaveMinutes} the part of it
   * on approved leave; {@code busyMinutes} meetings in the rest; {@code availableMinutes} what is left for tasks.
   */
  public record PersonLoad(UUID membershipId, String name, int estimatedMinutes, int unestimatedTasks, int loggedMinutes, int busyMinutes,
      int leaveMinutes, int capacityMinutes, int availableMinutes, boolean overloaded) {}

  public record WeekLoad(LocalDate weekStart, List<PersonLoad> people) {}

  private UUID projectOf(UUID taskId) {
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }

  // ---- Estimates and time ------------------------------------------------------------------

  @Transactional(readOnly = true)
  public TaskEffort effort(UUID taskId) {
    var me = CurrentUser.require();
    access.require(projectOf(taskId), me.membershipId(), ProjectAccess.VIEWER, true);
    var row = jdbc.sql("select start_date, due_date, estimate_minutes from tasks where id = ?").param(taskId)
        .query((rs, n) -> new Object[] {rs.getObject(1, LocalDate.class), rs.getObject(2, LocalDate.class), rs.getObject(3, Integer.class)}).single();
    var entries = jdbc.sql("""
            select e.id, e.membership_id, u.name, e.minutes, e.worked_on, e.note
            from time_entries e join memberships m on m.id = e.membership_id join users u on u.id = m.user_id
            where e.task_id = ? order by e.worked_on desc, e.created_at desc""").param(taskId)
        .query((rs, n) -> new TimeEntry(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getInt(4),
            rs.getObject(5, LocalDate.class), rs.getString(6))).list();
    return new TaskEffort((LocalDate) row[0], (LocalDate) row[1], (Integer) row[2], entries.stream().mapToInt(TimeEntry::minutes).sum(), entries);
  }

  public TaskEffort schedule(UUID taskId, @Nullable LocalDate startDate, boolean clearStart, @Nullable Integer estimateMinutes, boolean clearEstimate) {
    var me = CurrentUser.require();
    access.require(projectOf(taskId), me.membershipId(), ProjectAccess.EDITOR, false);
    if (estimateMinutes != null && (estimateMinutes < 1 || estimateMinutes > 100_000)) {
      throw ApiException.badRequest("bad_estimate", "An estimate is 1 minute up to 100,000 minutes.");
    }
    var due = jdbc.sql("select due_date from tasks where id = ?").param(taskId).query(LocalDate.class).optional().orElse(null);
    if (startDate != null && due != null && startDate.isAfter(due)) throw ApiException.badRequest("bad_dates", "The start can't be after the due date.");
    if (clearStart) jdbc.sql("update tasks set start_date = null where id = ?").param(taskId).update();
    else if (startDate != null) jdbc.sql("update tasks set start_date = ? where id = ?").params(startDate, taskId).update();
    if (clearEstimate) jdbc.sql("update tasks set estimate_minutes = null where id = ?").param(taskId).update();
    else if (estimateMinutes != null) jdbc.sql("update tasks set estimate_minutes = ? where id = ?").params(estimateMinutes, taskId).update();
    jdbc.sql("update tasks set updated_at = now() where id = ?").param(taskId).update();
    return effort(taskId);
  }

  public TaskEffort logTime(UUID taskId, int minutes, @Nullable LocalDate workedOn, @Nullable String note) {
    var me = CurrentUser.require();
    access.require(projectOf(taskId), me.membershipId(), ProjectAccess.EDITOR, false);
    if (minutes < 1 || minutes > 1440) throw ApiException.badRequest("bad_minutes", "Log between 1 minute and 24 hours at a time.");
    LocalDate day = workedOn == null ? LocalDate.now(ZoneOffset.UTC) : workedOn;
    if (day.isAfter(LocalDate.now(ZoneOffset.UTC).plusDays(1))) throw ApiException.badRequest("bad_day", "You can't log time in the future.");
    String text = note == null ? "" : note.strip();
    if (text.length() > 500) throw ApiException.badRequest("bad_note", "Keep the note under 500 characters.");
    jdbc.sql("insert into time_entries (id, tenant_id, task_id, membership_id, minutes, worked_on, note) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), taskId, me.membershipId(), minutes, day, text).update();
    return effort(taskId);
  }

  public void deleteTime(UUID entryId) {
    var me = CurrentUser.require();
    var owner = jdbc.sql("select membership_id, task_id from time_entries where id = ?").param(entryId)
        .query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).optional()
        .orElseThrow(() -> ApiException.notFound("That time entry doesn't exist."));
    var level = access.require(projectOf(owner[1]), me.membershipId(), ProjectAccess.VIEWER, true);
    boolean projectOwner = ProjectAccess.OWNER.equals(level);
    if (!owner[0].equals(me.membershipId()) && !projectOwner) throw ApiException.forbidden("You can remove your own time entries.");
    jdbc.sql("delete from time_entries where id = ?").param(entryId).update();
  }

  // ---- Timeline and critical path ----------------------------------------------------------

  @Transactional(readOnly = true)
  public Timeline timeline(UUID projectId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.VIEWER, true);
    record T(UUID id, String key, String title, UUID parent, LocalDate start, LocalDate due, String kind, Integer estimate, String assignee) {}
    var tasks = jdbc.sql("""
            select t.id, p.key || '-' || t.number, t.title, t.parent_id, t.start_date, t.due_date, t.status_kind, t.estimate_minutes,
                   coalesce(u.name, ag.name)
            from tasks t join projects p on p.id = t.project_id
            left join memberships am on t.assignee_type = 'membership' and am.id = t.assignee_id left join users u on u.id = am.user_id
            left join agents ag on t.assignee_type = 'agent' and ag.id = t.assignee_id
            where t.project_id = ? order by t.position, t.number""").param(projectId)
        .query((rs, n) -> new T(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class),
            rs.getObject(5, LocalDate.class), rs.getObject(6, LocalDate.class), rs.getString(7), rs.getObject(8, Integer.class), rs.getString(9))).list();
    var ids = new HashSet<UUID>();
    tasks.forEach(t -> ids.add(t.id()));
    var edges = jdbc.sql("select d.blocker_id, d.blocked_id from task_dependencies d join tasks b on b.id = d.blocked_id join tasks a on a.id = d.blocker_id where b.project_id = ?")
        .param(projectId).query((rs, n) -> new TimelineEdge(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class))).list().stream()
        .filter(e -> ids.contains(e.blockerId())).toList();
    var open = new HashMap<UUID, Integer>();
    for (var t : tasks) {
      if ("completed".equals(t.kind()) || "canceled".equals(t.kind())) continue;
      open.put(t.id(), durationDays(t.start(), t.due(), t.estimate()));
    }
    var critical = criticalPath(open, edges.stream().filter(e -> open.containsKey(e.blockerId()) && open.containsKey(e.blockedId())).toList());
    var out = tasks.stream().map(t -> new TimelineTask(t.id(), t.key(), t.title(), t.parent(), t.start(), t.due(), t.kind(), t.estimate(), t.assignee(),
        critical.nodes().contains(t.id()))).toList();
    return new Timeline(out, edges, critical.days());
  }

  static int durationDays(@Nullable LocalDate start, @Nullable LocalDate due, @Nullable Integer estimateMinutes) {
    if (start != null && due != null) return (int) Math.max(1, Duration.between(start.atStartOfDay(), due.atStartOfDay()).toDays() + 1);
    if (estimateMinutes != null) return Math.max(1, (int) Math.ceil(estimateMinutes / 480.0));
    return 1;
  }

  record Critical(Set<UUID> nodes, int days) {}

  /** The chains of open tasks whose total length is the longest; only tasks with at least one link can be on it. */
  static Critical criticalPath(Map<UUID, Integer> duration, List<TimelineEdge> edges) {
    var succ = new HashMap<UUID, List<UUID>>();
    var pred = new HashMap<UUID, List<UUID>>();
    for (var e : edges) {
      succ.computeIfAbsent(e.blockerId(), k -> new ArrayList<>()).add(e.blockedId());
      pred.computeIfAbsent(e.blockedId(), k -> new ArrayList<>()).add(e.blockerId());
    }
    var down = new HashMap<UUID, Integer>();
    var up = new HashMap<UUID, Integer>();
    for (UUID n : succ.keySet()) walk(n, succ, duration, down, new HashSet<>());
    for (UUID n : pred.keySet()) walk(n, pred, duration, up, new HashSet<>());
    int best = 0;
    var linked = new HashSet<UUID>(succ.keySet());
    linked.addAll(pred.keySet());
    var through = new LinkedHashMap<UUID, Integer>();
    for (UUID n : linked) {
      int d = walk(n, succ, duration, down, new HashSet<>());
      int u = walk(n, pred, duration, up, new HashSet<>());
      int len = d + u - duration.get(n);
      through.put(n, len);
      best = Math.max(best, len);
    }
    var nodes = new HashSet<UUID>();
    for (var e : through.entrySet()) if (e.getValue() == best && best > 0) nodes.add(e.getKey());
    return new Critical(nodes, best);
  }

  private static int walk(UUID n, Map<UUID, List<UUID>> next, Map<UUID, Integer> duration, Map<UUID, Integer> memo, Set<UUID> path) {
    Integer known = memo.get(n);
    if (known != null) return known;
    if (!path.add(n)) return 0; // a loop (the API refuses them): stop rather than spin
    int tail = 0;
    for (UUID m : next.getOrDefault(n, List.of())) tail = Math.max(tail, walk(m, next, duration, memo, path));
    path.remove(n);
    int total = duration.getOrDefault(n, 1) + tail;
    memo.put(n, total);
    return total;
  }

  // ---- Workload ----------------------------------------------------------------------------

  /** Weekly load for people with open tasks due in each of the next {@code weeks} weeks, against their calendar busy time. */
  @Transactional(readOnly = true)
  public List<WeekLoad> workload(LocalDate from, int weeks) {
    var me = CurrentUser.require();
    if (!access.isMember(me.membershipId())) return List.of();
    if (weeks < 1 || weeks > 8) throw ApiException.badRequest("bad_weeks", "Ask for 1 to 8 weeks.");
    LocalDate monday = from.with(DayOfWeek.MONDAY);
    WorkWeek week = workWeek();
    var out = new ArrayList<WeekLoad>();
    for (int w = 0; w < weeks; w++) {
      LocalDate start = monday.plusWeeks(w);
      LocalDate end = start.plusDays(7);
      record Load(UUID id, String name, long estimated, long unestimated) {}
      var loads = jdbc.sql("""
              select t.assignee_id, u.name, coalesce(sum(t.estimate_minutes), 0), count(*) filter (where t.estimate_minutes is null)
              from tasks t join projects p on p.id = t.project_id
              join memberships m on m.id = t.assignee_id join users u on u.id = m.user_id
              where t.assignee_type = 'membership' and t.status_kind not in ('completed', 'canceled') and p.archived_at is null
                and t.due_date >= :start and t.due_date < :end and\s""" + ProjectAccess.visibleTo() + """
               group by t.assignee_id, u.name order by lower(u.name)""")
          .params(Map.of("start", start, "end", end, "me", me.membershipId(), "member", true))
          .query((rs, n) -> new Load(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getLong(4))).list();
      var people = new ArrayList<PersonLoad>();
      if (!loads.isEmpty()) {
        var ids = loads.stream().map(Load::id).toList();
        var zones = new HashMap<UUID, ZoneId>();
        for (UUID id : ids) zones.put(id, zoneOf(id, week.workspaceZone()));
        // A day either side, so every time zone's week is covered; each person's busy time is then cut to their own week.
        Instant s = start.minusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC);
        Instant e = end.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC);
        var busy = new HashMap<UUID, Integer>();
        for (var p : availability.busy(ids, s, e, null)) busy.put(p.membershipId(), workHoursBusy(p.busy(), week, zones.get(p.membershipId()), start));
        var away = new HashMap<UUID, Integer>();
        var source = leave.getIfAvailable();
        if (source != null) {
          for (var a : source.approvedBetween(ids, start, end.minusDays(1))) away.merge(a.membershipId(), leaveMinutes(a, week, start), Integer::sum);
        }
        int capacity = week.capacity(start);
        for (var l : loads) {
          int logged = jdbc.sql("""
              select coalesce(sum(e.minutes), 0) from time_entries e join tasks t on t.id = e.task_id
              where e.membership_id = ? and e.worked_on >= ? and e.worked_on < ?""")
              .params(l.id(), start, end).query(Integer.class).single();
          // Approved leave shows on the calendar as busy, so it is inside the busy time; it is reported on its own.
          int taken = busy.getOrDefault(l.id(), 0);
          int onLeave = Math.min(capacity, away.getOrDefault(l.id(), 0));
          int meetings = Math.max(0, taken - onLeave);
          int available = Math.max(0, capacity - Math.max(taken, onLeave));
          people.add(new PersonLoad(l.id(), l.name(), (int) l.estimated(), (int) l.unestimated(), logged, meetings, onLeave, capacity, available,
              l.estimated() > available));
        }
      }
      out.add(new WeekLoad(start, people));
    }
    return out;
  }

  /** Working minutes of a leave span that fall in the seven days from {@code from}. */
  static int leaveMinutes(OutOfOffice.Away a, WorkWeek week, LocalDate from) {
    int n = 0;
    for (int d = 0; d < 7; d++) {
      LocalDate day = from.plusDays(d);
      if (!day.isBefore(a.from()) && !day.isAfter(a.to()) && week.days().contains(day.getDayOfWeek())) n++;
    }
    return n * week.dayMinutes();
  }

  /** Minutes of busy time inside working hours on working days, in the person's own time zone, in the seven days from {@code from}. */
  static int workHoursBusy(List<Availability.Block> blocks, WorkWeek week, ZoneId zone, LocalDate from) {
    long minutes = 0;
    for (int d = 0; d < 7; d++) {
      LocalDate day = from.plusDays(d);
      if (!week.days().contains(day.getDayOfWeek())) continue;
      Instant dayStart = day.atTime(week.start()).atZone(zone).toInstant();
      Instant dayEnd = day.atTime(week.end()).atZone(zone).toInstant();
      for (var b : blocks) {
        Instant s = b.startsAt().isAfter(dayStart) ? b.startsAt() : dayStart;
        Instant e = b.endsAt().isBefore(dayEnd) ? b.endsAt() : dayEnd;
        if (e.isAfter(s)) minutes += Duration.between(s, e).toMinutes();
      }
    }
    return (int) minutes;
  }

  private static OffsetDateTime at(Instant i) {
    return OffsetDateTime.ofInstant(i, ZoneOffset.UTC);
  }
}
