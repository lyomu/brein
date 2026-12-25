package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Csv;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.AccessStates;
import com.companybrain.tenancy.Entitlements;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Billing across every workspace for the console (ADR 0041, stage 3): late payments and where each has got to, recent credits,
 * and AI cost by workspace, model, agent, feature and month against each plan's allowance, with a CSV download.
 */
@Service
class BillingOverview {
  private final PlatformDb db;
  private final AccessStates access;
  private final Entitlements entitlements;

  BillingOverview(PlatformDb db, AccessStates access, Entitlements entitlements) {
    this.db = db;
    this.access = access;
    this.entitlements = entitlements;
  }

  record LatePayment(UUID workspaceId, String slug, String name, String plan, String status, OffsetDateTime failedAt, int graceDays, @Nullable Integer day,
      String stage) {}

  record RecentCredit(UUID id, UUID workspaceId, String workspaceName, long amountCents, String reason, String createdBy, OffsetDateTime createdAt) {}

  record CostRow(UUID workspaceId, String workspaceName, LocalDate month, String model, String feature, @Nullable UUID agentId, @Nullable String agentName,
      long calls, long costMicros) {}

  record WorkspaceCost(UUID workspaceId, String workspaceName, String plan, long costMicros, @Nullable Long allowanceMicros) {}

  record AiCost(LocalDate from, LocalDate to, long totalMicros, List<WorkspaceCost> workspaces, List<CostRow> rows) {}

  BillingSummary summary() {
    var late = db.jdbc().sql("select id, slug, name, plan, status, payment_failed_at, payment_grace_days from tenants where payment_failed_at is not null order by payment_failed_at")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class), rs.getInt(7)})
        .list().stream().map(r -> {
          var s = access.state((UUID) r[0]);
          return new LatePayment((UUID) r[0], (String) r[1], (String) r[2], (String) r[3], (String) r[4], (OffsetDateTime) r[5], (Integer) r[6], s.day(), s.stage());
        }).toList();
    var credits = db.jdbc().sql("""
            select c.id, c.workspace_id, t.name, c.amount_cents, c.reason, c.created_by, c.created_at
            from platform.credits c join tenants t on t.id = c.workspace_id order by c.created_at desc limit 50""")
        .query((rs, n) -> new RecentCredit(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getLong(4), rs.getString(5),
            rs.getString(6), rs.getObject(7, OffsetDateTime.class)))
        .list();
    var counts = db.jdbc().sql("""
            select count(*) filter (where b.status in ('active', 'past_due')), count(*) filter (where b.status = 'past_due'),
                   coalesce(sum(coalesce(t.seat_price_cents, 0) * coalesce(b.seats_billed, 0)) filter (where b.status in ('active', 'past_due')), 0)::bigint
            from tenants t cross join lateral cb_workspace_billing(t.id) b""")
        .query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2), rs.getLong(3)}).single();
    return new BillingSummary((int) counts[0], (int) counts[1], counts[2], late, credits);
  }

  record BillingSummary(int subscriptions, int pastDue, long monthlyCents, List<LatePayment> late, List<RecentCredit> credits) {}

  AiCost aiCost(@Nullable LocalDate from, @Nullable LocalDate to, @Nullable UUID workspace) {
    LocalDate end = to != null ? to : LocalDate.now(ZoneOffset.UTC);
    LocalDate start = from != null ? from : end.withDayOfMonth(1);
    if (start.isAfter(end)) throw ApiException.badRequest("bad_range", "The start comes after the end.");
    if (start.isBefore(end.minusDays(400))) throw ApiException.badRequest("bad_range", "Choose at most 400 days.");
    var rows = db.jdbc().sql("""
            select c.tenant_id, t.name, c.month, c.model, c.feature, c.agent_id, c.agent_name, c.calls, c.cost_micros
            from cb_ai_cost(?, ?, ?) c join tenants t on t.id = c.tenant_id order by c.cost_micros desc limit 5000""")
        .params(start, end, workspace)
        .query((rs, n) -> new CostRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, LocalDate.class), rs.getString(4), rs.getString(5),
            rs.getObject(6, UUID.class), rs.getString(7), rs.getLong(8), rs.getLong(9)))
        .list();
    var byWorkspace = new java.util.LinkedHashMap<UUID, long[]>();
    var names = new java.util.HashMap<UUID, String>();
    for (var r : rows) {
      byWorkspace.computeIfAbsent(r.workspaceId(), k -> new long[1])[0] += r.costMicros();
      names.put(r.workspaceId(), r.workspaceName());
    }
    var plans = new java.util.HashMap<UUID, String>();
    if (!byWorkspace.isEmpty()) {
      db.jdbc().sql("select id, plan from tenants where id = any(?)").param(byWorkspace.keySet().toArray(UUID[]::new))
          .query((rs, n) -> plans.put(rs.getObject(1, UUID.class), rs.getString(2))).list();
    }
    var workspaces = new ArrayList<WorkspaceCost>();
    byWorkspace.forEach((id, cost) -> workspaces.add(new WorkspaceCost(id, names.get(id), plans.getOrDefault(id, ""), cost[0],
        entitlements.aiAllowanceMicros(id).limit())));
    workspaces.sort((a, b) -> Long.compare(b.costMicros(), a.costMicros()));
    return new AiCost(start, end, rows.stream().mapToLong(CostRow::costMicros).sum(), workspaces, rows);
  }

  String aiCostCsv(@Nullable LocalDate from, @Nullable LocalDate to, @Nullable UUID workspace) {
    var cost = aiCost(from, to, workspace);
    return Csv.of("Workspace,Month,Model,Feature,Agent,Calls,Cost\r\n", cost.rows().stream()
        .map(r -> Csv.line(r.workspaceName(), r.month(), r.model(), r.feature(), r.agentName() == null ? "" : r.agentName(), r.calls(),
            BigDecimal.valueOf(r.costMicros()).divide(BigDecimal.valueOf(1_000_000), 4, RoundingMode.HALF_UP)))
        .toList());
  }
}
