package com.companybrain.insights;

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
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Custom and scheduled reports (ADR 0034). A report is built from a fixed catalogue (a dataset, one
 * grouping, one measure, an optional date range), never from free SQL, so a report can only reach what
 * the catalogue offers. The permission for the dataset is checked every time a report runs, including
 * when a schedule runs for someone whose role has since changed. Exports escape spreadsheet formulas.
 */
@Service
@Transactional
public class Reports {
  private record Dataset(String label, String from, Map<String, String> groups, List<String> measures, @Nullable String dateColumn, String permission) {}

  private static final Map<String, Dataset> CATALOGUE = new LinkedHashMap<>();

  static {
    CATALOGUE.put("tasks", new Dataset("Tasks", "tasks t",
        Map.of("status", "t.status", "kind", "t.kind", "priority", "t.priority::text", "month", "to_char(t.created_at, 'YYYY-MM')", "project", "(select p.name from projects p where p.id = t.project_id)"),
        List.of("count"), "t.created_at", Permissions.ORG_MANAGE));
    CATALOGUE.put("requests", new Dataset("Service requests", "requests r",
        Map.of("status", "r.status", "month", "to_char(r.created_at, 'YYYY-MM')", "form", "(select f.name from forms f where f.id = r.form_id)"),
        List.of("count", "avg_hours"), "r.created_at", Permissions.ORG_MANAGE));
    CATALOGUE.put("expenses", new Dataset("Expenses", "expense_requests e",
        Map.of("status", "e.status", "category", "e.category", "month", "to_char(e.created_at, 'YYYY-MM')"),
        List.of("count", "sum_cents"), "e.created_at", Permissions.FINANCE_MANAGE));
    CATALOGUE.put("purchase_orders", new Dataset("Purchase orders", "purchase_orders p",
        Map.of("status", "p.status", "vendor", "(select v.name from vendors v where v.id = p.vendor_id)", "month", "to_char(p.created_at, 'YYYY-MM')"),
        List.of("count", "sum_cents"), "p.created_at", Permissions.FINANCE_MANAGE));
    CATALOGUE.put("opportunities", new Dataset("Opportunities", "crm_opportunities o",
        Map.of("stage", "o.stage", "customer", "(select c.name from crm_customers c where c.id = o.customer_id)", "month", "to_char(o.expected_close, 'YYYY-MM')"),
        List.of("count", "sum_cents"), null, Permissions.CRM_MANAGE));
  }

  private static final Map<String, String> MEASURE_SQL = Map.of("count", "count(*)::numeric", "sum_cents", "coalesce(sum({amount}), 0)::numeric",
      "avg_hours", "coalesce(round(avg(extract(epoch from r.resolved_at - r.created_at) / 3600)::numeric, 1), 0)");
  private static final Map<String, String> AMOUNT = Map.of("expenses", "e.amount_cents", "purchase_orders", "p.amount_cents", "opportunities", "o.amount_cents");

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Notifications notifications;
  private final AuditLog audit;

  Reports(JdbcClient jdbc, PermissionService permissions, Notifications notifications, AuditLog audit) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.notifications = notifications;
    this.audit = audit;
  }

  public record DatasetInfo(String key, String label, List<String> groups, List<String> measures, boolean hasDates) {}

  public record Report(UUID id, String name, String dataset, String groupBy, String measure, @Nullable LocalDate fromDate, @Nullable LocalDate toDate, UUID ownerId, boolean mine,
      boolean shared, @Nullable @Schema(allowableValues = {"daily", "weekly", "monthly"}) String schedule, @Nullable OffsetDateTime nextRunAt) {}

  public record ReportRow(String label, double value) {}

  public record Result(String name, String groupBy, String measure, List<ReportRow> rows) {}

  private boolean can(UUID membership, String permission) {
    return permissions.tenantPermissions(Principal.membership(membership)).contains(permission);
  }

  private UUID me() {
    var u = CurrentUser.require();
    if (!u.isTenantUser()) throw ApiException.forbidden("You don't have access to this.");
    return u.membershipId();
  }

  @Transactional(readOnly = true)
  public List<DatasetInfo> catalogue() {
    UUID me = me();
    var out = new ArrayList<DatasetInfo>();
    CATALOGUE.forEach((k, d) -> {
      if (can(me, d.permission())) out.add(new DatasetInfo(k, d.label(), d.groups().keySet().stream().sorted().toList(), d.measures(), d.dateColumn() != null));
    });
    return out;
  }

  @Transactional(readOnly = true)
  public List<Report> reports() {
    UUID me = me();
    return jdbc.sql("""
            select r.id, r.name, r.dataset, r.group_by, r.measure, r.from_date, r.to_date, r.owner_id, r.shared, s.frequency, s.next_run_at
            from saved_reports r left join report_schedules s on s.report_id = r.id and s.created_by = ?
            where r.owner_id = ? or r.shared order by lower(r.name)""").params(me, me)
        .query((rs, n) -> new Report(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, LocalDate.class), rs.getObject(7, LocalDate.class),
            rs.getObject(8, UUID.class), me.equals(rs.getObject(8, UUID.class)), rs.getBoolean(9), rs.getString(10), rs.getObject(11, OffsetDateTime.class)))
        .list().stream().filter(r -> can(me, CATALOGUE.get(r.dataset()).permission())).toList();
  }

  public Report create(String name, String dataset, String groupBy, @Nullable String measure, @Nullable LocalDate from, @Nullable LocalDate to, boolean shared) {
    UUID me = me();
    var d = CATALOGUE.get(dataset);
    if (d == null) throw ApiException.badRequest("bad_dataset", "Choose a dataset from the list.");
    if (!can(me, d.permission())) throw ApiException.forbidden("You don't have access to this.");
    String m = measure == null || measure.isBlank() ? "count" : measure;
    if (name == null || name.isBlank() || name.strip().length() > 120) throw ApiException.badRequest("bad_name", "Give the report a name.");
    if (!d.groups().containsKey(groupBy)) throw ApiException.badRequest("bad_group", "That dataset can't be grouped that way.");
    if (!d.measures().contains(m)) throw ApiException.badRequest("bad_measure", "That dataset can't be measured that way.");
    if (from != null && to != null && to.isBefore(from)) throw ApiException.badRequest("bad_dates", "The end date is before the start date.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into saved_reports (id, tenant_id, name, dataset, group_by, measure, from_date, to_date, owner_id, shared) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), name.strip(), dataset, groupBy, m, from, to, me, shared).update();
    audit.record("report.created", "report", id, Map.of("dataset", dataset));
    return get(id);
  }

  public void delete(UUID id) {
    UUID me = me();
    if (jdbc.sql("delete from saved_reports where id = ? and owner_id = ?").params(id, me).update() == 0) throw ApiException.notFound("That report doesn't exist.");
    audit.record("report.deleted", "report", id, Map.of());
  }

  private Report get(UUID id) {
    return reports().stream().filter(r -> r.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That report doesn't exist."));
  }

  /** Runs a report for the signed-in person. */
  @Transactional(readOnly = true)
  public Result run(UUID id) {
    UUID me = me();
    return execute(get(id), me);
  }

  /** The permission for the dataset is checked here, for whoever the report runs for. */
  private Result execute(Report r, UUID asMember) {
    var d = CATALOGUE.get(r.dataset());
    if (!can(asMember, d.permission())) throw ApiException.forbidden("You don't have access to this.");
    String measureSql = MEASURE_SQL.get(r.measure()).replace("{amount}", AMOUNT.getOrDefault(r.dataset(), "0"));
    StringBuilder sql = new StringBuilder("select coalesce(").append(d.groups().get(r.groupBy())).append("::text, 'none'), ").append(measureSql).append(" from ").append(d.from());
    var params = new ArrayList<Object>();
    var where = new ArrayList<String>();
    if (d.dateColumn() != null && r.fromDate() != null) {
      where.add(d.dateColumn() + " >= cast(? as date)");
      params.add(r.fromDate());
    }
    if (d.dateColumn() != null && r.toDate() != null) {
      where.add(d.dateColumn() + " < cast(? as date) + 1");
      params.add(r.toDate());
    }
    if (!where.isEmpty()) sql.append(" where ").append(String.join(" and ", where));
    sql.append(" group by 1 order by 1 limit 500");
    var rows = jdbc.sql(sql.toString()).params(params).query((rs, n) -> new ReportRow(rs.getString(1), rs.getDouble(2))).list();
    return new Result(r.name(), r.groupBy(), r.measure(), rows);
  }

  /** CSV with spreadsheet-formula escaping: a cell that starts with = + - @ gets a leading quote mark. */
  public String csv(UUID id) {
    UUID me = me();
    var result = execute(get(id), me);
    var sb = new StringBuilder(cell(result.groupBy())).append(',').append(cell(result.measure())).append("\r\n");
    for (var row : result.rows()) sb.append(cell(row.label())).append(',').append(row.value() == Math.rint(row.value()) ? String.valueOf((long) row.value()) : String.valueOf(row.value())).append("\r\n");
    audit.record("report.exported", "report", id, Map.of());
    return sb.toString();
  }

  static String cell(String v) {
    String s = v == null ? "" : v;
    if (!s.isEmpty() && "=+-@\t\r".indexOf(s.charAt(0)) >= 0) s = "'" + s;
    return '"' + s.replace("\"", "\"\"") + '"';
  }

  // ---- Schedules ---------------------------------------------------------------------------------------

  public Report schedule(UUID id, @Nullable String frequency) {
    UUID me = me();
    get(id);
    if (frequency == null || frequency.isBlank() || frequency.equals("off")) {
      jdbc.sql("delete from report_schedules where report_id = ? and created_by = ?").params(id, me).update();
      return get(id);
    }
    if (!List.of("daily", "weekly", "monthly").contains(frequency)) throw ApiException.badRequest("bad_frequency", "Choose daily, weekly or monthly.");
    OffsetDateTime next = next(frequency, OffsetDateTime.now(ZoneOffset.UTC));
    jdbc.sql("""
        insert into report_schedules (id, tenant_id, report_id, frequency, next_run_at, created_by) values (?, ?, ?, ?, ?, ?)
        on conflict (tenant_id, report_id, created_by) do update set frequency = excluded.frequency, next_run_at = excluded.next_run_at""")
        .params(UUID.randomUUID(), TenantContext.require(), id, frequency, next, me).update();
    return get(id);
  }

  static OffsetDateTime next(String frequency, OffsetDateTime from) {
    return switch (frequency) {
      case "daily" -> from.plusDays(1);
      case "weekly" -> from.plusWeeks(1);
      default -> from.plusMonths(1);
    };
  }

  /** Runs every due schedule in the current workspace and tells each owner. Returns how many ran. */
  public int runDue() {
    var due = jdbc.sql("select s.id, s.created_by, s.frequency, r.id from report_schedules s join saved_reports r on r.id = s.report_id where s.next_run_at <= now()")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class)}).list();
    int ran = 0;
    for (var d : due) {
      UUID scheduleId = (UUID) d[0];
      UUID owner = (UUID) d[1];
      String frequency = (String) d[2];
      UUID reportId = (UUID) d[3];
      var raw = jdbc.sql("select name, dataset, group_by, measure, from_date, to_date, owner_id, shared from saved_reports where id = ?").param(reportId)
          .query((rs, n) -> new Report(reportId, rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, LocalDate.class), rs.getObject(6, LocalDate.class),
              rs.getObject(7, UUID.class), false, rs.getBoolean(8), null, null)).single();
      if (!can(owner, CATALOGUE.get(raw.dataset()).permission())) {
        jdbc.sql("delete from report_schedules where id = ?").param(scheduleId).update(); // their access ended: the schedule ends with it
        continue;
      }
      var result = execute(raw, owner);
      var top = result.rows().stream().limit(5).map(r -> r.label() + " " + (r.value() == Math.rint(r.value()) ? String.valueOf((long) r.value()) : String.valueOf(r.value()))).toList();
      notifications.notify(owner, NotificationType.REPORT_READY, "Your report is ready: " + raw.name(), top.isEmpty() ? "No data in this period." : String.join(", ", top), "/insights/reports", null);
      jdbc.sql("update report_schedules set last_run_at = now(), next_run_at = ? where id = ?").params(next(frequency, OffsetDateTime.now(ZoneOffset.UTC)), scheduleId).update();
      ran++;
    }
    return ran;
  }
}
