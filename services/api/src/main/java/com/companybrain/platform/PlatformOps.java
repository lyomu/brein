package com.companybrain.platform;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.storage.ObjectStore;
import com.companybrain.tenancy.FeatureFlags;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * What the platform team can do to a workspace beyond creating and suspending it: set plan, seats and licence date, switch
 * features, and schedule deletion with a grace period. Figures are counts only; no workspace content is ever read here.
 */
@Service
public class PlatformOps {
  static final int DELETION_GRACE_DAYS = 14;
  private static final JsonMapper JSON = JsonMapper.builder().build();

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final AuditLog audit;
  private final ObjectStore store;
  private final com.companybrain.tenancy.Licence licence;

  PlatformOps(JdbcClient jdbc, PlatformTransactionManager txManager, AuditLog audit, ObjectStore store, com.companybrain.tenancy.Licence licence) {
    this.licence = licence;
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.audit = audit;
    this.store = store;
  }

  public record Row(UUID id, String slug, String name, String plan, String status, Integer seatLimit, OffsetDateTime licenceExpiresAt, Map<String, Boolean> flags,
      OffsetDateTime deletionRequestedAt, OffsetDateTime deleteAfter, long members, long tasks, long aiCostMicros, long aiCalls, OffsetDateTime lastActive,
      long outboxPending, long outboxDead, long integrationsFailing) {}

  public record Health(String schemaVersion, boolean database, int workspaces, int suspended, long outboxPending, long outboxDead, long integrationsFailing,
      List<String> notes) {}

  public record PlanChange(String plan, Integer seatLimit, OffsetDateTime licenceExpiresAt) {}

  public List<FeatureFlags.Flag> flagList() {
    return FeatureFlags.ALL;
  }

  public List<Row> overview() {
    return jdbc.sql("""
            select t.id, t.slug, t.name, t.plan, t.status, t.seat_limit, t.licence_expires_at, t.feature_flags::text, t.deletion_requested_at,
                   u.members, u.tasks, u.ai_cost_micros, u.ai_calls, u.last_active, u.outbox_pending, u.outbox_dead, u.integrations_failing
            from tenants t join cb_tenant_usage() u on u.tenant_id = t.id order by t.created_at""")
        .query((rs, n) -> {
          var flags = new LinkedHashMap<String, Boolean>();
          JSON.readTree(rs.getString(8)).properties().forEach(e -> flags.put(e.getKey(), e.getValue().asBoolean(true)));
          OffsetDateTime requested = rs.getObject(9, OffsetDateTime.class);
          return new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), (Integer) rs.getObject(6),
              rs.getObject(7, OffsetDateTime.class), flags, requested, requested == null ? null : requested.plusDays(DELETION_GRACE_DAYS), rs.getLong(10), rs.getLong(11),
              rs.getLong(12), rs.getLong(13), rs.getObject(14, OffsetDateTime.class), rs.getLong(15), rs.getLong(16), rs.getLong(17));
        }).list();
  }

  public Health health() {
    var rows = overview();
    var notes = new java.util.ArrayList<String>();
    long pending = rows.stream().mapToLong(Row::outboxPending).sum();
    long dead = rows.stream().mapToLong(Row::outboxDead).sum();
    long failing = rows.stream().mapToLong(Row::integrationsFailing).sum();
    if (dead > 0) notes.add(dead + " events gave up after repeated failures.");
    if (pending > 1000) notes.add("More than 1000 events are waiting to be published.");
    if (failing > 0) notes.add(failing + " connected integrations are degraded or failing.");
    boolean db = jdbc.sql("select 1").query(Integer.class).single() == 1;
    return new Health(jdbc.sql("select cb_schema_version()").query(String.class).single(), db, rows.size(), (int) rows.stream().filter(r -> !"active".equals(r.status())).count(),
        pending, dead, failing, notes);
  }

  private void record(UUID tenantId, String action, Map<String, Object> details) {
    var me = CurrentUser.require();
    TenantContext.callAs(tenantId, () -> tx.execute(s -> {
      audit.recordAs("platform", me.id(), me.name(), action, "workspace", tenantId, details);
      return null;
    }));
  }

  public com.companybrain.tenancy.Licence.LicenceStatus licence() {
    return licence.status();
  }

  public void setPlan(UUID id, PlanChange c) {
    String plan = c.plan() == null ? "" : c.plan().strip();
    if (!plan.matches("[a-z0-9-]{1,30}")) throw ApiException.badRequest("bad_plan", "A plan is a short lowercase name, such as trial, growth or enterprise.");
    if (c.seatLimit() != null && (c.seatLimit() < 1 || c.seatLimit() > 1_000_000)) throw ApiException.badRequest("bad_seats", "Seats are 1 or more.");
    int n = jdbc.sql("update tenants set plan = ?, seat_limit = ?, licence_expires_at = ? where id = ?").params(plan, c.seatLimit(), c.licenceExpiresAt(), id).update();
    if (n == 0) throw ApiException.notFound("Workspace not found.");
    var d = new HashMap<String, Object>();
    d.put("plan", plan); d.put("seatLimit", String.valueOf(c.seatLimit())); d.put("licenceExpiresAt", String.valueOf(c.licenceExpiresAt()));
    record(id, "platform.plan_changed", d);
  }

  public void setFlags(UUID id, Map<String, Boolean> flags) {
    var known = FeatureFlags.ALL.stream().map(FeatureFlags.Flag::key).toList();
    var clean = new LinkedHashMap<String, Boolean>();
    for (var e : flags.entrySet()) {
      if (!known.contains(e.getKey())) throw ApiException.badRequest("unknown_flag", "Unknown feature: " + e.getKey());
      if (Boolean.FALSE.equals(e.getValue())) clean.put(e.getKey(), false); // only the switched-off ones are stored; everything else is on
    }
    int n = jdbc.sql("update tenants set feature_flags = cast(? as jsonb) where id = ?").params(JSON.writeValueAsString(clean), id).update();
    if (n == 0) throw ApiException.notFound("Workspace not found.");
    record(id, "platform.features_changed", Map.of("off", String.join(",", clean.keySet())));
  }

  public void requestDeletion(UUID id) {
    int n = jdbc.sql("update tenants set deletion_requested_at = coalesce(deletion_requested_at, now()), status = 'suspended', suspended_at = coalesce(suspended_at, now()) where id = ?").param(id).update();
    if (n == 0) throw ApiException.notFound("Workspace not found.");
    record(id, "platform.deletion_requested", Map.of("graceDays", DELETION_GRACE_DAYS));
  }

  public void cancelDeletion(UUID id) {
    jdbc.sql("update tenants set deletion_requested_at = null where id = ?").param(id).update();
    record(id, "platform.deletion_cancelled", Map.of());
  }

  /** Deletes a workspace for good, only after the grace period and only when the caller types its address. */
  public void deleteNow(UUID id, String confirmSlug) {
    var row = jdbc.sql("select slug, deletion_requested_at from tenants where id = ?").param(id)
        .query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, OffsetDateTime.class)}).optional().orElseThrow(() -> ApiException.notFound("Workspace not found."));
    if (!row[0].equals(confirmSlug)) throw ApiException.badRequest("confirm_mismatch", "Type the workspace's address to confirm.");
    var requested = (OffsetDateTime) row[1];
    if (requested == null) throw ApiException.conflict("not_scheduled", "Schedule the deletion first.");
    if (requested.plusDays(DELETION_GRACE_DAYS).isAfter(OffsetDateTime.now())) {
      throw ApiException.conflict("grace_period", "The grace period ends " + requested.plusDays(DELETION_GRACE_DAYS).toLocalDate() + ".");
    }
    if (store.enabled()) {
      var keys = TenantContext.callAs(id, () -> tx.execute(s -> jdbc.sql("select storage_key from chat_files where storage_key is not null union all select storage_key from record_files where storage_key is not null").query(String.class).list()));
      for (String k : keys) store.delete(k);
    }
    jdbc.sql("select cb_delete_tenant(?)").param(id).query(Object.class).optional();
  }
}
