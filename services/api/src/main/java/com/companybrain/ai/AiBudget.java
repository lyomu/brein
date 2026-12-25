package com.companybrain.ai;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * A workspace's monthly AI budget (ADR 0026). It warns managers once at the alert percentage and
 * once at 100%; with "hard stop" on, calls stop at 100% instead of only warning. Spend counts only
 * models that have a configured price: a call with no price counts as a call, not as money.
 */
@Service
public class AiBudget {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Notifications notifications;
  private final AuditLog audit;
  private final com.companybrain.tenancy.Entitlements entitlements;

  AiBudget(JdbcClient jdbc, PermissionService permissions, Notifications notifications, AuditLog audit, com.companybrain.tenancy.Entitlements entitlements) {
    this.entitlements = entitlements;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.notifications = notifications;
    this.audit = audit;
  }

  public record Status(@Nullable Long limitMicros, int alertPercent, boolean hardStop, long spentMicros, int percent, boolean blocked) {}

  private static LocalDate monthStart() {
    return LocalDate.now(ZoneOffset.UTC).withDayOfMonth(1);
  }

  private long spent() {
    return jdbc.sql("select coalesce(sum(cost_micros), 0) from ai_usage where status = 'ok' and created_at >= ?::date")
        .param(monthStart().toString()).query(Long.class).single();
  }

  @Transactional(readOnly = true)
  public Status status() {
    var row = jdbc.sql("select monthly_limit_micros, alert_percent, hard_stop from ai_budgets where tenant_id = ?").param(TenantContext.require())
        .query((rs, n) -> new Object[] {rs.getObject(1, Long.class), rs.getInt(2), rs.getBoolean(3)}).optional();
    long spent = spent();
    if (row.isEmpty() || row.get()[0] == null) return new Status(null, 80, false, spent, 0, false);
    long limit = (Long) row.get()[0];
    int percent = (int) Math.min(1000, spent * 100 / limit);
    boolean hard = (Boolean) row.get()[2];
    return new Status(limit, (Integer) row.get()[1], hard, spent, percent, hard && spent >= limit);
  }

  @Transactional
  public Status set(@Nullable Long limitMicros, int alertPercent, boolean hardStop, UUID by) {
    if (limitMicros != null && limitMicros <= 0) throw ApiException.badRequest("bad_budget", "A budget must be more than zero.");
    if (alertPercent < 1 || alertPercent > 99) throw ApiException.badRequest("bad_alert", "Alert between 1% and 99%.");
    jdbc.sql("""
            insert into ai_budgets (tenant_id, monthly_limit_micros, alert_percent, hard_stop, alerted_percent, alerted_month, updated_by)
            values (?, ?, ?, ?, 0, null, ?)
            on conflict (tenant_id) do update set monthly_limit_micros = excluded.monthly_limit_micros, alert_percent = excluded.alert_percent,
              hard_stop = excluded.hard_stop, alerted_percent = 0, alerted_month = null, updated_by = excluded.updated_by, updated_at = now()""")
        .params(TenantContext.require(), limitMicros, alertPercent, hardStop, by).update();
    audit.record("ai.budget_set", "tenant", TenantContext.require(), Map.of("hardStop", hardStop, "alertPercent", alertPercent));
    return status();
  }

  /** True when the month's spend has reached the plan's AI allowance (or an override of it). Separate from the workspace's own budget. */
  @Transactional(readOnly = true)
  boolean allowanceReached() {
    Long allowance = entitlements.aiAllowanceMicros(TenantContext.require()).limit();
    return allowance != null && spent() >= allowance;
  }

  /** True when calls are stopped for the month. */
  @Transactional(readOnly = true)
  boolean blocked() {
    return status().blocked();
  }

  /** Called after a call is recorded: sends each alert once per month. Never throws. */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  void afterCall() {
    var s = status();
    if (s.limitMicros() == null) return;
    LocalDate month = monthStart();
    var seen = jdbc.sql("select alerted_percent, alerted_month from ai_budgets where tenant_id = ?").param(TenantContext.require())
        .query((rs, n) -> new Object[] {rs.getInt(1), rs.getObject(2, LocalDate.class)}).single();
    int already = month.equals(seen[1]) ? (Integer) seen[0] : 0;
    int level = s.percent() >= 100 ? 100 : s.percent() >= s.alertPercent() ? s.alertPercent() : 0;
    if (level == 0 || level <= already) return;
    jdbc.sql("update ai_budgets set alerted_percent = ?, alerted_month = ? where tenant_id = ?").params(level, month, TenantContext.require()).update();
    List<UUID> managers = jdbc.sql("select id from memberships where status = 'active'").query(UUID.class).list().stream()
        .filter(m -> permissions.tenantPermissions(Principal.membership(m)).contains(Permissions.AGENTS_MANAGE)).toList();
    String what = level >= 100
        ? "The workspace has used its monthly AI budget" + (s.hardStop() ? ", so AI is paused until next month or until the budget is raised." : ".")
        : "The workspace has used " + s.percent() + "% of its monthly AI budget.";
    notifications.notify(managers, NotificationType.AI_BUDGET, "AI budget", what, "/admin/ai-usage", null);
  }
}
