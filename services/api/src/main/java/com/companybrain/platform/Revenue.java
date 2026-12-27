package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Monthly recurring revenue, churn and trial conversion (ADR 0043). Revenue is seats billed times the price each workspace
 * pays, saved once an hour for today, so a past month keeps the figure it had. New subscriptions and cancellations come
 * from each workspace's own audit log, kind and time only, written when Paystack or Stripe confirms a payment (ADR 0049).
 * A yearly subscription counts at its monthly seat price, so the figure stays monthly.
 */
@Service
class Revenue {
  private static final Logger log = LoggerFactory.getLogger(Revenue.class);

  private final PlatformDb db;
  private final boolean scheduled;

  Revenue(PlatformDb db, @Value("${cb.platform.revenue-history:true}") boolean scheduled) {
    this.db = db;
    this.scheduled = scheduled;
  }

  record PlanRevenue(String plan, int subscriptions, int seats, long mrrCents, int trials) {}

  /** One month. {@code mrrCents} is null for a month before history began; {@code churnRate} when there was nobody to lose. */
  record RevenueMonth(String month, @Nullable Long mrrCents, int newSubscriptions, int cancellations, @Nullable Double churnRate,
      int newWorkspaces, int converted, @Nullable Double conversionRate) {}

  record RevenueView(long mrrCents, int subscriptions, int trials, List<PlanRevenue> plans, List<RevenueMonth> months, @Nullable LocalDate historySince) {}

  @Scheduled(cron = "0 35 * * * *", zone = "UTC")
  void hourly() {
    if (!scheduled) return;
    try {
      snapshot(LocalDate.now(ZoneOffset.UTC));
    } catch (RuntimeException e) {
      log.warn("Revenue snapshot failed", e);
    }
  }

  /** Live figures by plan: subscriptions that are active or past due, and workspaces on trial. */
  List<PlanRevenue> live() {
    return db.jdbc().sql("""
            select t.plan,
                   count(*) filter (where b.status in ('active', 'past_due'))::int,
                   coalesce(sum(b.seats_billed) filter (where b.status in ('active', 'past_due')), 0)::int,
                   coalesce(sum(coalesce(t.seat_price_cents, 0) * coalesce(b.seats_billed, 0)) filter (where b.status in ('active', 'past_due')), 0)::bigint,
                   count(*) filter (where t.plan = 'trial' and t.status = 'active')::int
            from tenants t left join lateral cb_workspace_billing(t.id) b on true
            where t.deletion_requested_at is null
            group by t.plan order by t.plan""")
        .query((rs, n) -> new PlanRevenue(rs.getString(1), rs.getInt(2), rs.getInt(3), rs.getLong(4), rs.getInt(5))).list();
  }

  void snapshot(LocalDate day) {
    var rows = live();
    db.inTx(() -> {
      db.jdbc().sql("delete from platform.revenue_daily where day = ?").param(day).update();
      for (var r : rows) {
        db.jdbc().sql("insert into platform.revenue_daily (day, plan, subscriptions, seats, mrr_cents, trials) values (?, ?, ?, ?, ?, ?)")
            .params(day, r.plan(), r.subscriptions(), r.seats(), r.mrrCents(), r.trials()).update();
      }
    });
  }

  RevenueView view(int months) {
    if (months < 1 || months > 36) throw ApiException.badRequest("bad_months", "Choose 1 to 36 months.");
    snapshot(LocalDate.now(ZoneOffset.UTC));
    var plans = live();
    YearMonth now = YearMonth.now(ZoneOffset.UTC);
    YearMonth first = now.minusMonths(months - 1);
    OffsetDateTime from = first.atDay(1).atStartOfDay().atOffset(ZoneOffset.UTC);

    // revenue and subscriptions at the end of each saved month (the last saved day)
    var mrr = new HashMap<YearMonth, Long>();
    var subsAtEnd = new HashMap<YearMonth, Integer>();
    db.jdbc().sql("""
            select to_char(day, 'YYYY-MM'), sum(mrr_cents)::bigint, sum(subscriptions)::int from platform.revenue_daily
            where day in (select max(day) from platform.revenue_daily group by date_trunc('month', day)) and day >= ?
            group by 1""")
        .param(first.minusMonths(1).atDay(1))
        .query((rs, n) -> {
          var ym = YearMonth.parse(rs.getString(1));
          mrr.put(ym, rs.getLong(2));
          subsAtEnd.put(ym, rs.getInt(3));
          return 0;
        }).list();
    LocalDate since = db.jdbc().sql("select min(day) from platform.revenue_daily").query(LocalDate.class).optional().orElse(null);

    var subscribed = new HashMap<YearMonth, Set<UUID>>();
    var cancelled = new HashMap<YearMonth, Set<UUID>>();
    var everSubscribed = new HashSet<UUID>();
    db.jdbc().sql("select tenant_id, action, occurred_at from cb_billing_events(?)").param(OffsetDateTime.parse("2000-01-01T00:00:00Z"))
        .query((rs, n) -> {
          UUID t = rs.getObject(1, UUID.class);
          var ym = YearMonth.from(rs.getObject(3, OffsetDateTime.class).withOffsetSameInstant(ZoneOffset.UTC));
          if ("billing.subscribed".equals(rs.getString(2))) {
            everSubscribed.add(t);
            if (!ym.isBefore(first)) subscribed.computeIfAbsent(ym, k -> new HashSet<>()).add(t);
          } else if (!ym.isBefore(first)) {
            cancelled.computeIfAbsent(ym, k -> new HashSet<>()).add(t);
          }
          return 0;
        }).list();

    var cohorts = new HashMap<YearMonth, List<UUID>>();
    db.jdbc().sql("select id, created_at from tenants where created_at >= ?").param(from)
        .query((rs, n) -> cohorts.computeIfAbsent(YearMonth.from(rs.getObject(2, OffsetDateTime.class).withOffsetSameInstant(ZoneOffset.UTC)), k -> new ArrayList<>())
            .add(rs.getObject(1, UUID.class)))
        .list();

    var list = new ArrayList<RevenueMonth>();
    for (YearMonth m = first; !m.isAfter(now); m = m.plusMonths(1)) {
      int lost = cancelled.getOrDefault(m, Set.of()).size();
      Integer atStart = subsAtEnd.get(m.minusMonths(1));
      Double churn = atStart == null || atStart == 0 ? null : (double) lost / atStart;
      var cohort = cohorts.getOrDefault(m, List.of());
      int converted = (int) cohort.stream().filter(everSubscribed::contains).count();
      list.add(new RevenueMonth(m.toString(), mrr.get(m), subscribed.getOrDefault(m, Set.of()).size(), lost, churn, cohort.size(), converted,
          cohort.isEmpty() ? null : (double) converted / cohort.size()));
    }
    return new RevenueView(plans.stream().mapToLong(PlanRevenue::mrrCents).sum(), plans.stream().mapToInt(PlanRevenue::subscriptions).sum(),
        plans.stream().mapToInt(PlanRevenue::trials).sum(), plans, list.reversed(), since);
  }
}
