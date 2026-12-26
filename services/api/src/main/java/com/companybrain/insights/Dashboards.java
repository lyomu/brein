package com.companybrain.insights;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.work.Goals;
import com.companybrain.work.WorkInsights;
import com.companybrain.work.WorkInsights.CountBucket;
import java.time.OffsetDateTime;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The Insights dashboards' tabs other than work (ADR 0025 update): service requests, goals, people and
 * money, each over a date range with filters. Requests count what the viewer raised or handles (all of
 * them for managers); goals are open to every member, like the goal tree; people and money are for the
 * people who manage those records. Counts and sums only, plus names the viewer can already see.
 */
@Service
@Transactional(readOnly = true)
public class Dashboards {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Goals goals;
  private final WorkInsights work;

  Dashboards(JdbcClient jdbc, PermissionService permissions, Goals goals, WorkInsights work) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.goals = goals;
    this.work = work;
  }

  /** A date range and the filters every tab understands; each tab uses the ones that apply to it. */
  public record Range(LocalDate from, LocalDate to) {
    long days() {
      return ChronoUnit.DAYS.between(from, to) + 1;
    }

    OffsetDateTime start() {
      return from.atStartOfDay().atOffset(ZoneOffset.UTC);
    }

    OffsetDateTime end() {
      return to.plusDays(1).atStartOfDay().atOffset(ZoneOffset.UTC);
    }

    OffsetDateTime before() {
      return from.minusDays(days()).atStartOfDay().atOffset(ZoneOffset.UTC);
    }

    boolean weekly() {
      return days() > 92;
    }
  }

  /** What the viewer may open: drives which tabs the page shows. */
  public record DashboardAccess(boolean work, boolean requests, boolean goals, boolean people, boolean money, boolean manager) {}

  public record InsightsDay(LocalDate day, int created, int resolved) {}

  public record NamedCount(String key, String name, int count) {}

  public record RequestHeadline(int open, int late, int created, int resolved, int createdBefore, int resolvedBefore,
      @Nullable Double medianHours) {}

  public record RequestDashboard(RequestHeadline headline, List<InsightsDay> createdResolved, List<CountBucket> openByAge,
      List<CountBucket> timeToResolve, List<NamedCount> onTime, List<NamedCount> openByForm, boolean weekly) {}

  public record GoalPoint(LocalDate day, int progress) {}

  public record GoalLine(UUID goalId, String title, int progress, List<GoalPoint> points) {}

  public record GoalHeadline(int goals, int averageProgress, int behind, int staleCheckIns) {}

  public record GoalDashboard(GoalHeadline headline, List<NamedCount> health, List<GoalLine> progress, List<CountBucket> checkInAge,
      List<NamedCount> behind) {}

  public record MonthFigure(String month, long a, long b) {}

  public record PeopleHeadline(int members, int joined, int joinedBefore, int onboarding, int offboarding, int leavePending) {}

  public record PeopleDashboard(PeopleHeadline headline, List<MonthFigure> joinedByMonth, List<MonthFigure> leaveDaysByMonth,
      List<NamedCount> lifecycle) {}

  public record MoneyHeadline(String currency, long budget, long spent, long spentBefore, long pending, int pendingCount) {}

  public record MoneyDashboard(MoneyHeadline headline, List<MonthFigure> spendByMonth, long monthlyPace, List<NamedCount> byCategory,
      List<CountBucket> pendingByAge) {}

  private record Viewer(UUID me, Set<String> perms) {
    boolean manager() {
      return perms.contains(Permissions.ORG_MANAGE);
    }

    boolean money() {
      return manager() || perms.contains(Permissions.FINANCE_MANAGE);
    }

    boolean people() {
      return manager() || perms.contains(Permissions.PEOPLE_RECORDS);
    }
  }

  private Viewer viewer() {
    UUID me = CurrentUser.require().membershipId();
    return new Viewer(me, permissions.tenantPermissions(Principal.membership(me)));
  }

  /** Checks a range: both ends set, in order, at most a year and a day long. */
  public static Range range(@Nullable LocalDate from, @Nullable LocalDate to) {
    LocalDate end = to == null ? LocalDate.now(ZoneOffset.UTC) : to;
    LocalDate start = from == null ? end.minusDays(29) : from;
    if (start.isAfter(end)) throw ApiException.badRequest("bad_range", "The start of the range is after its end.");
    if (ChronoUnit.DAYS.between(start, end) > 366) throw ApiException.badRequest("bad_range", "Choose a range of a year or less.");
    return new Range(start, end);
  }

  public DashboardAccess access() {
    var v = viewer();
    return new DashboardAccess(true, true, true, v.people(), v.money(), v.manager());
  }

  // ---- Requests ------------------------------------------------------------------------------

  public RequestDashboard requests(Range r, @Nullable String category, @Nullable UUID teamId, @Nullable UUID personId) {
    var v = viewer();
    var p = new HashMap<String, Object>();
    p.put("me", v.me());
    p.put("manager", v.manager());
    p.put("from", r.start());
    p.put("end", r.end());
    p.put("before", r.before());
    var w = new StringBuilder(" from requests q join forms f on f.id = q.form_id where (q.requester_id = :me or :manager"
        + " or f.handler_team_id in (select tm.team_id from team_members tm where tm.membership_id = :me))");
    if (category != null) {
      w.append(" and f.category = :category");
      p.put("category", category);
    }
    if (teamId != null) {
      w.append(" and f.handler_team_id = :team");
      p.put("team", teamId);
    }
    if (personId != null) {
      w.append(" and q.assignee_id = :person");
      p.put("person", personId);
    }
    String b = w.toString();
    String open = " and q.status in ('open', 'in_progress')";
    var head = new RequestHeadline(
        count("select count(*)" + b + open, p),
        count("select count(*)" + b + open + " and q.due_at < now()", p),
        count("select count(*)" + b + " and q.created_at >= :from and q.created_at < :end", p),
        count("select count(*)" + b + " and q.resolved_at >= :from and q.resolved_at < :end", p),
        count("select count(*)" + b + " and q.created_at >= :before and q.created_at < :from", p),
        count("select count(*)" + b + " and q.resolved_at >= :before and q.resolved_at < :from", p),
        first(jdbc.sql("select round((percentile_cont(0.5) within group (order by extract(epoch from q.resolved_at - q.created_at) / 3600))::numeric, 1)::float8"
                + b + " and q.resolved_at >= :from and q.resolved_at < :end").params(p).query((rs, n) -> (Double) rs.getObject(1)).list()));
    var made = perDay("select (q.created_at at time zone 'UTC')::date, count(*)" + b + " and q.created_at >= :from and q.created_at < :end group by 1", p);
    var done = perDay("select (q.resolved_at at time zone 'UTC')::date, count(*)" + b + " and q.resolved_at >= :from and q.resolved_at < :end group by 1", p);
    var age = buckets("select extract(epoch from now() - q.created_at) / 3600" + b + open, p, HOUR_BUCKETS);
    var resolve = buckets("select extract(epoch from q.resolved_at - q.created_at) / 3600" + b + " and q.resolved_at >= :from and q.resolved_at < :end", p, HOUR_BUCKETS);
    String inRange = b + " and q.resolved_at >= :from and q.resolved_at < :end";
    var onTime = List.of(
        new NamedCount("on_time", "On time", count("select count(*)" + inRange + " and q.due_at is not null and q.resolved_at <= q.due_at", p)),
        new NamedCount("late", "Late", count("select count(*)" + inRange + " and q.due_at is not null and q.resolved_at > q.due_at", p)),
        new NamedCount("no_target", "No answer time", count("select count(*)" + inRange + " and q.due_at is null", p)));
    var byForm = jdbc.sql("select f.id::text, f.name, count(*)::int" + b + open + " group by f.id, f.name order by 3 desc, 2 limit 10").params(p)
        .query((rs, n) -> new NamedCount(rs.getString(1), rs.getString(2), rs.getInt(3))).list();
    return new RequestDashboard(head, days(r, made, done), age, resolve, onTime, byForm, r.weekly());
  }

  private static final double[] HOUR_EDGES = {4, 24, 72, 168, 336, Double.MAX_VALUE};
  private static final String[][] HOUR_BUCKETS = {{"h4", "Under 4 hours"}, {"d1", "4–24 hours"}, {"d3", "1–3 days"}, {"w1", "3–7 days"},
      {"w2", "1–2 weeks"}, {"more", "Over 2 weeks"}};

  private List<CountBucket> buckets(String sql, Map<String, Object> p, String[][] defs) {
    var values = jdbc.sql(sql + " limit 20000").params(p).query(Double.class).list();
    int[] counts = new int[defs.length];
    for (Double v : values) {
      if (v == null) continue;
      for (int i = 0; i < HOUR_EDGES.length; i++) {
        if (v < HOUR_EDGES[i]) {
          counts[i]++;
          break;
        }
      }
    }
    var out = new ArrayList<CountBucket>();
    for (int i = 0; i < defs.length; i++) out.add(new CountBucket(defs[i][0], defs[i][1], counts[i]));
    return out;
  }

  // ---- Goals ---------------------------------------------------------------------------------

  public GoalDashboard goals(Range r, @Nullable UUID teamId, @Nullable UUID personId) {
    var all = goals.list(false).stream()
        .filter(g -> teamId == null || teamId.equals(g.teamId()))
        .filter(g -> personId == null || personId.equals(g.ownerId()))
        .toList();
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    int onTrack = 0;
    int atRisk = 0;
    int offTrack = 0;
    int none = 0;
    for (var g : all) {
      switch (g.health() == null ? "" : g.health()) {
        case "on_track" -> onTrack++;
        case "at_risk" -> atRisk++;
        case "off_track" -> offTrack++;
        default -> none++;
      }
    }
    var behind = new ArrayList<NamedCount>();
    for (var g : all) {
      if (g.periodStart() == null || g.periodEnd() == null || !g.periodEnd().isAfter(g.periodStart())) continue;
      double span = ChronoUnit.DAYS.between(g.periodStart(), g.periodEnd());
      double elapsed = Math.max(0, Math.min(span, ChronoUnit.DAYS.between(g.periodStart(), today)));
      int expected = (int) Math.round(elapsed / span * 100);
      if (expected - g.progress() >= 15) behind.add(new NamedCount(g.id().toString(), g.title(), expected - g.progress()));
    }
    behind.sort((a, b) -> Integer.compare(b.count(), a.count()));
    int[] age = new int[4];
    for (var g : all) {
      if (g.lastUpdateAt() == null) age[3]++;
      else {
        long d = ChronoUnit.DAYS.between(g.lastUpdateAt().atZone(ZoneOffset.UTC).toLocalDate(), today);
        age[d < 7 ? 0 : d < 30 ? 1 : 2]++;
      }
    }
    var checkInAge = List.of(new CountBucket("w1", "This week", age[0]), new CountBucket("m1", "1–4 weeks ago", age[1]),
        new CountBucket("older", "Over a month ago", age[2]), new CountBucket("never", "Never", age[3]));
    // Progress over time: each check-in's figure for the top-level goals in view (at most eight).
    var tops = all.stream().filter(g -> g.parentId() == null || all.stream().noneMatch(x -> x.id().equals(g.parentId()))).limit(8).toList();
    var lines = new ArrayList<GoalLine>();
    for (var g : tops) {
      var points = jdbc.sql("""
              select distinct on ((created_at at time zone 'UTC')::date) (created_at at time zone 'UTC')::date, progress
              from goal_updates where goal_id = ? and created_at < ? order by (created_at at time zone 'UTC')::date, created_at desc""")
          .params(g.id(), r.end())
          .query((rs, n) -> new GoalPoint(rs.getObject(1, LocalDate.class), rs.getInt(2))).list();
      lines.add(new GoalLine(g.id(), g.title(), g.progress(), points));
    }
    int avg = all.isEmpty() ? 0 : (int) Math.round(all.stream().mapToInt(Goals.GoalSummary::progress).average().orElse(0));
    return new GoalDashboard(new GoalHeadline(all.size(), avg, behind.size(), age[2] + age[3]),
        List.of(new NamedCount("on_track", "On track", onTrack), new NamedCount("at_risk", "At risk", atRisk),
            new NamedCount("off_track", "Off track", offTrack), new NamedCount("none", "No check-in", none)),
        lines, checkInAge, behind.stream().limit(10).toList());
  }

  // ---- People --------------------------------------------------------------------------------

  public PeopleDashboard people(Range r, @Nullable UUID teamId) {
    var v = viewer();
    if (!v.people()) throw ApiException.forbidden("People numbers are for the people who manage people's records.");
    var p = new HashMap<String, Object>(Map.of("from", r.start(), "end", r.end(), "before", r.before()));
    String team = "";
    if (teamId != null) {
      team = " and m.id in (select membership_id from team_members where team_id = :team)";
      p.put("team", teamId);
    }
    String members = " from memberships m where m.kind = 'member'" + team;
    var head = new PeopleHeadline(
        count("select count(*)" + members + " and m.status = 'active'", p),
        count("select count(*)" + members + " and m.created_at >= :from and m.created_at < :end", p),
        count("select count(*)" + members + " and m.created_at >= :before and m.created_at < :from", p),
        count("select count(*) from lifecycle_processes l join memberships m on m.id = l.person_id where l.status = 'open' and l.kind = 'onboarding'" + team, p),
        count("select count(*) from lifecycle_processes l join memberships m on m.id = l.person_id where l.status = 'open' and l.kind = 'offboarding'" + team, p),
        count("select count(*) from leave_requests l join memberships m on m.id = l.person_id where l.status = 'pending'" + team, p));
    var joined = months(r, "select to_char(m.created_at at time zone 'UTC', 'YYYY-MM'), count(*), 0" + members
        + " and m.created_at >= :from and m.created_at < :end group by 1", p);
    var leave = months(r, """
        select to_char(l.from_date, 'YYYY-MM'), coalesce(sum(l.days) filter (where l.status = 'approved'), 0), coalesce(sum(l.days) filter (where l.status = 'pending'), 0)
        from leave_requests l join memberships m on m.id = l.person_id
        where l.from_date >= cast(:from as timestamptz)::date and l.from_date < cast(:end as timestamptz)::date""" + team + " group by 1", p);
    var lifecycle = List.of(
        new NamedCount("onboarding", "Onboarding started", count("select count(*) from lifecycle_processes l join memberships m on m.id = l.person_id where l.kind = 'onboarding' and l.created_at >= :from and l.created_at < :end" + team, p)),
        new NamedCount("offboarding", "Offboarding started", count("select count(*) from lifecycle_processes l join memberships m on m.id = l.person_id where l.kind = 'offboarding' and l.created_at >= :from and l.created_at < :end" + team, p)));
    return new PeopleDashboard(head, joined, leave, lifecycle);
  }

  // ---- Money ---------------------------------------------------------------------------------

  public MoneyDashboard money(Range r, @Nullable String category) {
    var v = viewer();
    if (!v.money()) throw ApiException.forbidden("Money numbers are for the people who manage finance.");
    var p = new HashMap<String, Object>(Map.of("from", r.start(), "end", r.end(), "before", r.before(), "year", r.to().getYear()));
    String cat = "";
    if (category != null) {
      cat = " and e.category = :category";
      p.put("category", category);
    }
    String currency = jdbc.sql("select home_currency from finance_settings").query(String.class).optional().orElse("USD");
    long budget = sum("select coalesce(sum(amount_cents), 0) from budgets where year = :year", p);
    String spentIn = " from expense_requests e where e.status in ('approved', 'paid')" + cat;
    var head = new MoneyHeadline(currency, budget,
        sum("select coalesce(sum(e.home_amount_cents), 0)" + spentIn + " and e.created_at >= :from and e.created_at < :end", p),
        sum("select coalesce(sum(e.home_amount_cents), 0)" + spentIn + " and e.created_at >= :before and e.created_at < :from", p),
        sum("select coalesce(sum(e.home_amount_cents), 0) from expense_requests e where e.status = 'pending'" + cat, p),
        count("select count(*) from expense_requests e where e.status = 'pending'" + cat, p));
    var byMonth = months(r, """
        select to_char(e.created_at at time zone 'UTC', 'YYYY-MM'),
               coalesce(sum(e.home_amount_cents) filter (where e.status in ('approved', 'paid')), 0),
               coalesce(sum(e.home_amount_cents) filter (where e.status = 'pending'), 0)
        from expense_requests e where e.created_at >= :from and e.created_at < :end""" + cat + " group by 1", p);
    var byCategory = jdbc.sql("select e.category, e.category, (sum(e.home_amount_cents) / 100)::int" + spentIn
            + " and e.created_at >= :from and e.created_at < :end group by e.category order by 3 desc limit 10").params(p)
        .query((rs, n) -> new NamedCount(rs.getString(1), rs.getString(2), rs.getInt(3))).list();
    int[] age = new int[4];
    jdbc.sql("select extract(epoch from now() - e.created_at) / 86400 from expense_requests e where e.status = 'pending'" + cat).params(p)
        .query(Double.class).list().forEach(d -> age[d < 2 ? 0 : d < 7 ? 1 : d < 14 ? 2 : 3]++);
    var pendingAge = List.of(new CountBucket("d2", "Under 2 days", age[0]), new CountBucket("w1", "2–7 days", age[1]),
        new CountBucket("w2", "1–2 weeks", age[2]), new CountBucket("more", "Over 2 weeks", age[3]));
    return new MoneyDashboard(head, byMonth, budget / 12, byCategory, pendingAge);
  }

  // ---- Helpers -------------------------------------------------------------------------------

  private static @Nullable Double first(List<Double> rows) {
    return rows.isEmpty() ? null : rows.get(0);
  }

  private int count(String sql, Map<String, Object> p) {
    return jdbc.sql(sql).params(p).query(Integer.class).single();
  }

  private long sum(String sql, Map<String, Object> p) {
    return jdbc.sql(sql).params(p).query(Long.class).single();
  }

  private Map<LocalDate, Integer> perDay(String sql, Map<String, Object> p) {
    var out = new HashMap<LocalDate, Integer>();
    jdbc.sql(sql).params(p).query((rs, n) -> out.put(rs.getObject(1, LocalDate.class), rs.getInt(2))).list();
    return out;
  }

  /** Per-day counts folded into days, or weeks when the range is longer than about three months. */
  private static List<InsightsDay> days(Range r, Map<LocalDate, Integer> made, Map<LocalDate, Integer> done) {
    var out = new ArrayList<InsightsDay>();
    int step = r.weekly() ? 7 : 1;
    for (LocalDate d = r.from(); !d.isAfter(r.to()); d = d.plusDays(step)) {
      int c = 0;
      int x = 0;
      for (int i = 0; i < step && !d.plusDays(i).isAfter(r.to()); i++) {
        c += made.getOrDefault(d.plusDays(i), 0);
        x += done.getOrDefault(d.plusDays(i), 0);
      }
      out.add(new InsightsDay(d, c, x));
    }
    return out;
  }

  /** Every month the range touches, in order, with the two figures the query returned (zero when it had none). */
  private List<MonthFigure> months(Range r, String sql, Map<String, Object> p) {
    var found = new HashMap<String, long[]>();
    jdbc.sql(sql).params(p).query((rs, n) -> found.put(rs.getString(1), new long[] {rs.getLong(2), rs.getLong(3)})).list();
    var out = new ArrayList<MonthFigure>();
    for (LocalDate m = r.from().withDayOfMonth(1); !m.isAfter(r.to()); m = m.plusMonths(1)) {
      String key = m.toString().substring(0, 7);
      long[] v = found.getOrDefault(key, new long[] {0, 0});
      out.add(new MonthFigure(key, v[0], v[1]));
    }
    return out;
  }
}
