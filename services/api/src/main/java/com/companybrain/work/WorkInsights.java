package com.companybrain.work;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Charts of work for Insights (ADR 0025 update): created vs resolved, cumulative flow, cycle time,
 * overdue by project, velocity and sprint burndowns. Managers count every project; everyone else
 * counts only the projects they can see. It returns counts, plus the names of projects, sprints and
 * people the viewer can already see, never task titles.
 */
@Service
@Transactional(readOnly = true)
public class WorkInsights {
  private static final int MAX_TASKS = 20000;

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final PermissionService permissions;

  WorkInsights(JdbcClient jdbc, ProjectAccess access, PermissionService permissions) {
    this.jdbc = jdbc;
    this.access = access;
    this.permissions = permissions;
  }

  /** What to count: a date range and optional narrowing. */
  public record WorkScope(LocalDate from, LocalDate to, @Nullable UUID projectId, @Nullable UUID teamId, @Nullable UUID personId,
      @Nullable String type, @Nullable Integer priority) {}

  public record WorkDay(LocalDate day, int created, int resolved) {}

  public record FlowDay(LocalDate day, int todo, int inProgress, int done) {}

  public record CountBucket(String key, String label, int count) {}

  public record ProjectCount(UUID projectId, String name, int count) {}

  public record SprintVelocity(UUID sprintId, String name, @Nullable LocalDate endsOn, int committed, int completed) {}

  public record PersonCount(UUID personId, String name, int count) {}

  public record WorkHeadline(int open, int overdue, int created, int resolved, int createdBefore, int resolvedBefore,
      @Nullable Double medianCycleDays) {}

  public record WorkDashboard(WorkHeadline headline, List<WorkDay> createdResolved, List<FlowDay> flow, List<CountBucket> cycleTime,
      List<ProjectCount> overdueByProject, List<SprintVelocity> velocity, List<PersonCount> completedByPerson, boolean weekly) {}

  public record SprintChoice(UUID id, String name, UUID projectId, String projectName,
      @io.swagger.v3.oas.annotations.media.Schema(allowableValues = {"planned", "active", "completed"}) String status,
      @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {}

  /** One day of a sprint; past days only carry remaining work (the future has none yet). */
  public record BurndownDay(LocalDate day, int scope, @Nullable Integer remaining, @Nullable Double remainingHours,
      @Nullable Integer completed, int added, int removed, double ideal) {}

  public record SprintBurndown(SprintChoice sprint, int scope, int completed, int remaining, double remainingHours,
      boolean hasEstimates, List<BurndownDay> days) {}

  private record Viewer(UUID me, boolean manager, boolean member) {}

  private Viewer viewer() {
    UUID me = CurrentUser.require().membershipId();
    boolean manager = permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
    return new Viewer(me, manager, access.isMember(me));
  }

  /** The task filter (alias t, project alias p) and its parameters. */
  private String where(WorkScope s, Viewer v, Map<String, Object> params) {
    var sql = new StringBuilder(" not p.draft and t.parent_id is null");
    params.put("me", v.me());
    params.put("member", v.member());
    if (!v.manager()) sql.append(" and ").append(ProjectAccess.visibleTo());
    if (s.projectId() != null) {
      sql.append(" and t.project_id = :project");
      params.put("project", s.projectId());
    }
    if (s.personId() != null) {
      sql.append(" and t.assignee_type = 'membership' and t.assignee_id = :person");
      params.put("person", s.personId());
    }
    if (s.teamId() != null) {
      sql.append(" and t.assignee_type = 'membership' and t.assignee_id in (select membership_id from team_members where team_id = :team)");
      params.put("team", s.teamId());
    }
    if (s.type() != null) {
      sql.append(" and t.kind = :kind");
      params.put("kind", s.type());
    }
    if (s.priority() != null) {
      sql.append(" and t.priority = :priority");
      params.put("priority", s.priority());
    }
    return sql.toString();
  }

  private static Instant start(LocalDate d) {
    return d.atStartOfDay(ZoneOffset.UTC).toInstant();
  }

  private static java.time.OffsetDateTime at(LocalDate d) {
    return d.atStartOfDay().atOffset(ZoneOffset.UTC);
  }

  public WorkDashboard dashboard(WorkScope s) {
    var v = viewer();
    if (!v.member()) throw ApiException.forbidden("Insights are for members of the workspace.");
    var params = new HashMap<String, Object>();
    String w = where(s, v, params);
    params.put("from", at(s.from()));
    params.put("end", at(s.to().plusDays(1)));
    long days = ChronoUnit.DAYS.between(s.from(), s.to()) + 1;
    params.put("beforeFrom", at(s.from().minusDays(days)));
    String base = " from tasks t join projects p on p.id = t.project_id where" + w;

    int open = count("select count(*)" + base + " and t.status_kind not in ('completed', 'canceled')", params);
    int overdue = count("select count(*)" + base + " and t.status_kind not in ('completed', 'canceled') and t.due_date < current_date", params);
    int created = count("select count(*)" + base + " and t.created_at >= :from and t.created_at < :end", params);
    int resolved = count("select count(*)" + base + " and t.completed_at >= :from and t.completed_at < :end", params);
    int createdBefore = count("select count(*)" + base + " and t.created_at >= :beforeFrom and t.created_at < :from", params);
    int resolvedBefore = count("select count(*)" + base + " and t.completed_at >= :beforeFrom and t.completed_at < :from", params);

    var made = perDay("select (t.created_at at time zone 'UTC')::date, count(*)" + base + " and t.created_at >= :from and t.created_at < :end group by 1", params);
    var done = perDay("select (t.completed_at at time zone 'UTC')::date, count(*)" + base + " and t.completed_at >= :from and t.completed_at < :end group by 1", params);
    boolean weekly = days > 92;
    var cr = new ArrayList<WorkDay>();
    for (LocalDate d = s.from(); !d.isAfter(s.to()); d = d.plusDays(weekly ? 7 : 1)) {
      int c = 0;
      int r = 0;
      for (int i = 0; i < (weekly ? 7 : 1); i++) {
        LocalDate x = d.plusDays(i);
        if (x.isAfter(s.to())) break;
        c += made.getOrDefault(x, 0);
        r += done.getOrDefault(x, 0);
      }
      cr.add(new WorkDay(d, c, r));
    }

    // Cycle time: created to completed, for work completed in the range.
    var cycles = jdbc.sql("select extract(epoch from t.completed_at - t.created_at) / 86400.0" + base
            + " and t.completed_at >= :from and t.completed_at < :end and t.status_kind = 'completed' limit " + MAX_TASKS)
        .params(params).query(Double.class).list();
    var cycleBuckets = new LinkedHashMap<String, CountBucket>();
    String[][] defs = {{"d1", "Under a day"}, {"d3", "1–3 days"}, {"w1", "3–7 days"}, {"w2", "1–2 weeks"}, {"w4", "2–4 weeks"}, {"more", "Over 4 weeks"}};
    double[] edges = {1, 3, 7, 14, 28, Double.MAX_VALUE};
    int[] counts = new int[defs.length];
    for (double c : cycles) {
      for (int i = 0; i < edges.length; i++) {
        if (c < edges[i]) {
          counts[i]++;
          break;
        }
      }
    }
    for (int i = 0; i < defs.length; i++) cycleBuckets.put(defs[i][0], new CountBucket(defs[i][0], defs[i][1], counts[i]));
    Double median = null;
    if (!cycles.isEmpty()) {
      var sorted = cycles.stream().sorted().toList();
      double m = sorted.size() % 2 == 1 ? sorted.get(sorted.size() / 2) : (sorted.get(sorted.size() / 2 - 1) + sorted.get(sorted.size() / 2)) / 2;
      median = Math.round(m * 10) / 10.0;
    }

    var overdueByProject = jdbc.sql("select p.id, p.name, count(*)::int" + base
            + " and t.status_kind not in ('completed', 'canceled') and t.due_date < current_date group by p.id, p.name order by 3 desc, 2 limit 10")
        .params(params).query((rs, n) -> new ProjectCount(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3))).list();

    var byPerson = !v.manager() ? List.<PersonCount>of() : jdbc.sql("select m.id, u.name, count(*)::int" + base.replaceFirst(" where", " join memberships m on m.id = t.assignee_id join users u on u.id = m.user_id where")
            + " and t.assignee_type = 'membership' and t.completed_at >= :from and t.completed_at < :end group by m.id, u.name order by 3 desc, 2 limit 10")
        .params(params).query((rs, n) -> new PersonCount(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3))).list();

    return new WorkDashboard(new WorkHeadline(open, overdue, created, resolved, createdBefore, resolvedBefore, median), cr,
        flow(s, base, params, weekly), List.copyOf(cycleBuckets.values()), overdueByProject,
        s.projectId() == null ? List.of() : velocity(s.projectId(), v), byPerson, weekly);
  }

  /**
   * Cumulative flow, rebuilt from the task history: on each day, how many tasks were waiting, in
   * progress or done. A task's status on a day is the last status it was moved to by then, or the one
   * it was created with; done means completed by the end of that day. Cancelled work is left out.
   */
  private List<FlowDay> flow(WorkScope s, String base, Map<String, Object> params, boolean weekly) {
    record T(UUID id, UUID project, Instant created, @Nullable Instant completed, String status, String kind) {}
    var tasks = jdbc.sql("select t.id, t.project_id, t.created_at, t.completed_at, t.status, t.status_kind" + base
            + " and t.created_at < :end and (t.completed_at is null or t.completed_at >= :from) and t.status_kind <> 'canceled' limit " + MAX_TASKS)
        .params(params).query((rs, n) -> new T(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getTimestamp(3).toInstant(),
            rs.getTimestamp(4) == null ? null : rs.getTimestamp(4).toInstant(), rs.getString(5), rs.getString(6))).list();
    if (tasks.isEmpty()) return emptyFlow(s, weekly);
    record E(UUID task, Instant at, @Nullable String from, @Nullable String to) {}
    var events = new HashMap<UUID, List<E>>();
    jdbc.sql("select e.task_id, e.created_at, e.old_value, e.new_value from task_events e join tasks t on t.id = e.task_id join projects p on p.id = t.project_id where"
            + base.substring(base.indexOf(" where") + 6) + " and e.field = 'status' and e.created_at < :end order by e.created_at")
        .params(params).query((rs, n) -> new E(rs.getObject(1, UUID.class), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4)))
        .list().forEach(e -> events.computeIfAbsent(e.task(), k -> new ArrayList<>()).add(e));
    var kinds = new HashMap<UUID, Map<String, String>>();
    jdbc.sql("select p.id, ws.key, ws.kind from projects p join workflow_statuses ws on ws.workflow_id = p.workflow_id")
        .query((rs, n) -> kinds.computeIfAbsent(rs.getObject(1, UUID.class), k -> new HashMap<>()).put(rs.getString(2), rs.getString(3))).list();
    var out = new ArrayList<FlowDay>();
    for (LocalDate d = s.from(); !d.isAfter(s.to()); d = d.plusDays(weekly ? 7 : 1)) {
      LocalDate last = weekly ? (d.plusDays(6).isAfter(s.to()) ? s.to() : d.plusDays(6)) : d;
      Instant end = start(last.plusDays(1));
      int todo = 0;
      int doing = 0;
      int finished = 0;
      for (var t : tasks) {
        if (!t.created().isBefore(end)) continue;
        if (t.completed() != null && t.completed().isBefore(end)) {
          finished++;
          continue;
        }
        var es = events.getOrDefault(t.id(), List.of());
        String status = es.isEmpty() ? t.status() : es.get(0).from() == null ? t.status() : es.get(0).from();
        for (var e : es) {
          if (!e.at().isBefore(end)) break;
          if (e.to() != null) status = e.to();
        }
        String kind = kinds.getOrDefault(t.project(), Map.of()).getOrDefault(status, t.kind());
        switch (kind) {
          case "started" -> doing++;
          case "canceled" -> { }
          case "completed" -> finished++;
          default -> todo++;
        }
      }
      out.add(new FlowDay(d, todo, doing, finished));
    }
    return out;
  }

  private static List<FlowDay> emptyFlow(WorkScope s, boolean weekly) {
    var out = new ArrayList<FlowDay>();
    for (LocalDate d = s.from(); !d.isAfter(s.to()); d = d.plusDays(weekly ? 7 : 1)) out.add(new FlowDay(d, 0, 0, 0));
    return out;
  }

  /** The project's last eight started sprints: what was in each when it began, and what got completed. */
  private List<SprintVelocity> velocity(UUID projectId, Viewer v) {
    if (!v.manager() && access.of(projectId, v.me()).isEmpty()) return List.of();
    var sprints = jdbc.sql("select id, name, starts_on, ends_on, created_at from sprints where project_id = ? and status <> 'planned' order by coalesce(starts_on, created_at::date) desc limit 8")
        .param(projectId).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, LocalDate.class), rs.getObject(4, LocalDate.class),
            rs.getTimestamp(5).toInstant()}).list();
    var out = new ArrayList<SprintVelocity>();
    for (var row : sprints) {
      UUID id = (UUID) row[0];
      LocalDate startsOn = (LocalDate) row[2];
      Instant begin = startsOn == null ? (Instant) row[4] : start(startsOn.plusDays(1));
      int committed = count("""
          select count(*) from (select distinct on (task_id) task_id, added from sprint_changes
                                where sprint_id = :s and created_at < :at order by task_id, created_at desc) x
          where added and exists (select 1 from tasks t where t.id = x.task_id)""", Map.of("s", id, "at", java.time.OffsetDateTime.ofInstant(begin, ZoneOffset.UTC)));
      int completed = count("select count(*) from tasks where sprint_id = :s and status_kind = 'completed'", Map.of("s", id));
      out.add(new SprintVelocity(id, (String) row[1], (LocalDate) row[3], committed, completed));
    }
    return out.reversed();
  }

  /** Sprints the viewer can chart, active first, then the most recent. */
  public List<SprintChoice> sprints(@Nullable UUID projectId) {
    var v = viewer();
    if (!v.member()) return List.of();
    var params = new HashMap<String, Object>(Map.of("me", v.me(), "member", v.member()));
    String sql = """
        select s.id, s.name, p.id, p.name, s.status, s.starts_on, s.ends_on from sprints s join projects p on p.id = s.project_id
        where not p.draft and p.archived_at is null""" + (v.manager() ? "" : " and " + ProjectAccess.visibleTo());
    if (projectId != null) {
      sql += " and p.id = :project";
      params.put("project", projectId);
    }
    sql += " order by (s.status = 'active') desc, (s.status = 'completed') desc, coalesce(s.starts_on, s.created_at::date) desc limit 60";
    return jdbc.sql(sql).params(params).query((rs, n) -> new SprintChoice(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class),
        rs.getString(4), rs.getString(5), rs.getObject(6, LocalDate.class), rs.getObject(7, LocalDate.class))).list();
  }

  /**
   * A sprint's burndown, rebuilt from when tasks joined and left it: for each day from its start to its
   * end, the scope, what was still open at the end of the day (tasks and estimated hours), and what was
   * added or taken out. The ideal line runs from the starting scope down to nothing on the last day.
   */
  public SprintBurndown burndown(UUID sprintId) {
    var v = viewer();
    var sprint = jdbc.sql("""
            select s.id, s.name, p.id, p.name, s.status, s.starts_on, s.ends_on, s.created_at from sprints s join projects p on p.id = s.project_id
            where s.id = ? and not p.draft""").param(sprintId)
        .query((rs, n) -> new Object[] {new SprintChoice(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
            rs.getString(5), rs.getObject(6, LocalDate.class), rs.getObject(7, LocalDate.class)), rs.getTimestamp(8).toInstant()})
        .optional().orElseThrow(() -> ApiException.notFound("That sprint doesn't exist."));
    var choice = (SprintChoice) sprint[0];
    if (!v.member() || (!v.manager() && access.of(choice.projectId(), v.me()).isEmpty())) throw ApiException.notFound("That sprint doesn't exist.");
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    LocalDate from = choice.startsOn() != null ? choice.startsOn() : ((Instant) sprint[1]).atZone(ZoneOffset.UTC).toLocalDate();
    LocalDate to = choice.endsOn() != null && !choice.endsOn().isBefore(from) ? choice.endsOn() : from.plusDays(13);
    if (ChronoUnit.DAYS.between(from, to) > 120) to = from.plusDays(120);

    record C(UUID task, Instant at, boolean added) {}
    var recorded = jdbc.sql("select task_id, created_at, added from sprint_changes where sprint_id = ? order by created_at, added")
        .param(sprintId).query((rs, n) -> new C(rs.getObject(1, UUID.class), rs.getTimestamp(2).toInstant(), rs.getBoolean(3))).list();
    record T(@Nullable Instant completed, boolean canceled, int minutes) {}
    var tasks = new HashMap<UUID, T>();
    var ids = new HashSet<UUID>();
    recorded.forEach(c -> ids.add(c.task()));
    if (!ids.isEmpty()) {
      jdbc.sql("select id, completed_at, status_kind = 'canceled', coalesce(estimate_minutes, 0) from tasks where id in (:ids)").param("ids", ids)
          .query((rs, n) -> tasks.put(rs.getObject(1, UUID.class), new T(rs.getTimestamp(2) == null ? null : rs.getTimestamp(2).toInstant(), rs.getBoolean(3), rs.getInt(4))))
          .list();
    }
    boolean hasEstimates = tasks.values().stream().anyMatch(t -> t.minutes() > 0);
    // A task in the trash is out of the sprint's history too; it comes back if restored.
    var changes = recorded.stream().filter(c -> tasks.containsKey(c.task())).toList();

    var in = new HashSet<UUID>();
    int ci = 0;
    // Everything recorded before the first day ends counts as the starting scope.
    var days = new ArrayList<BurndownDay>();
    int startScope = -1;
    long span = Math.max(1, ChronoUnit.DAYS.between(from, to));
    for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
      Instant end = start(d.plusDays(1));
      int added = 0;
      int removed = 0;
      while (ci < changes.size() && changes.get(ci).at().isBefore(end)) {
        var c = changes.get(ci++);
        if (c.added()) {
          if (in.add(c.task()) && !d.equals(from)) added++;
        } else if (in.remove(c.task()) && !d.equals(from)) removed++;
      }
      int scope = 0;
      int remaining = 0;
      int completed = 0;
      double hours = 0;
      for (UUID id : in) {
        var t = tasks.get(id);
        if (t == null || t.canceled()) continue;
        scope++;
        if (t.completed() != null && t.completed().isBefore(end)) completed++;
        else {
          remaining++;
          hours += t.minutes() / 60.0;
        }
      }
      if (startScope < 0) startScope = scope;
      double ideal = Math.max(0, startScope - startScope * (double) ChronoUnit.DAYS.between(from, d) / span);
      boolean past = !d.isAfter(today);
      days.add(new BurndownDay(d, scope, past ? remaining : null, past ? Math.round(hours * 10) / 10.0 : null, past ? completed : null,
          added, removed, Math.round(ideal * 10) / 10.0));
    }
    var lastKnown = days.stream().filter(x -> x.remaining() != null).reduce((a, b) -> b).orElse(null);
    int scopeNow = lastKnown == null ? (days.isEmpty() ? 0 : days.get(0).scope()) : lastKnown.scope();
    return new SprintBurndown(choice, scopeNow, lastKnown == null || lastKnown.completed() == null ? 0 : lastKnown.completed(),
        lastKnown == null || lastKnown.remaining() == null ? scopeNow : lastKnown.remaining(),
        lastKnown == null || lastKnown.remainingHours() == null ? 0 : lastKnown.remainingHours(), hasEstimates, days);
  }

  private int count(String sql, Map<String, ?> params) {
    return jdbc.sql(sql).params(params).query(Integer.class).single();
  }

  private Map<LocalDate, Integer> perDay(String sql, Map<String, Object> params) {
    var out = new HashMap<LocalDate, Integer>();
    jdbc.sql(sql).params(params).query((rs, n) -> out.put(rs.getObject(1, LocalDate.class), rs.getInt(2))).list();
    return out;
  }

}
