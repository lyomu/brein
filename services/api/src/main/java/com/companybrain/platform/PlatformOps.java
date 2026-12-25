package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.Entitlements;
import com.companybrain.tenancy.FeatureFlags;
import com.companybrain.tenancy.Licence;
import com.companybrain.tenancy.TenantProvisioning;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * What the platform team can do to a workspace beyond creating it: suspend it, and set its plan, seats and licence date.
 * Features and limits per workspace are in {@link WorkspaceCommercial}. Figures are counts only; no workspace content is ever read here. Deletion is in {@link Deletion}.
 */
@Service
public class PlatformOps {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  private final PlatformDb db;
  private final StaffAudit audit;
  private final TenantProvisioning provisioning;
  private final Licence licence;
  private final Entitlements entitlements;
  private final ServiceChecks services;
  private final JobRuns jobs;
  private final com.companybrain.tenancy.AccessStates access;
  private final String version;

  PlatformOps(PlatformDb db, StaffAudit audit, TenantProvisioning provisioning, Licence licence, Entitlements entitlements, ServiceChecks services, JobRuns jobs,
      com.companybrain.tenancy.AccessStates access, @org.springframework.beans.factory.annotation.Value("${cb.version:dev}") String version) {
    this.access = access;
    this.version = version;
    this.entitlements = entitlements;
    this.services = services;
    this.jobs = jobs;
    this.db = db;
    this.audit = audit;
    this.provisioning = provisioning;
    this.licence = licence;
  }

  public record Row(UUID id, String slug, String name, String plan, String status, Integer seatLimit, OffsetDateTime licenceExpiresAt, Map<String, Boolean> flags,
      OffsetDateTime deletionRequestedAt, OffsetDateTime deleteAfter, long members, long tasks, long aiCostMicros, long aiCalls, OffsetDateTime lastActive,
      long outboxPending, long outboxDead, long integrationsFailing, @Nullable UUID holdId, @Nullable String holdReason) {}

  public record Health(String schemaVersion, boolean database, int workspaces, int suspended, long outboxPending, long outboxDead, long integrationsFailing,
      long filesToRemove, List<String> notes, String version, List<ServiceChecks.ServiceCheck> services, List<JobRuns.JobRunRow> jobs) {}

  public record PlanChange(String plan, Integer seatLimit, OffsetDateTime licenceExpiresAt, String reason) {}

  /** A workspace as this console sees it, straight from the database. */
  record Target(UUID id, String slug, String name, String plan, String status, @Nullable Integer seatLimit, @Nullable OffsetDateTime licenceExpiresAt, String flags,
      @Nullable OffsetDateTime deletionRequestedAt, @Nullable String statusBeforeDeletion) {
    StaffAudit.Workspace forAudit() {
      return new StaffAudit.Workspace(id, slug, name);
    }

    boolean active() {
      return "active".equals(status);
    }
  }

  Target require(UUID id) {
    return db.jdbc().sql("""
            select id, slug, name, plan, status, seat_limit, licence_expires_at, feature_flags::text, deletion_requested_at, status_before_deletion
            from tenants where id = ?""").param(id)
        .query((rs, n) -> new Target(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), (Integer) rs.getObject(6),
            rs.getObject(7, OffsetDateTime.class), rs.getString(8), rs.getObject(9, OffsetDateTime.class), rs.getString(10)))
        .optional().orElseThrow(() -> ApiException.notFound("Workspace not found."));
  }

  public List<FeatureFlags.Flag> flagList() {
    return FeatureFlags.ALL;
  }

  public List<Row> overview() {
    return db.jdbc().sql("""
            select t.id, t.slug, t.name, t.plan, t.status, t.seat_limit, t.licence_expires_at, t.feature_flags::text, t.deletion_requested_at,
                   u.members, u.tasks, u.ai_cost_micros, u.ai_calls, u.last_active, u.outbox_pending, u.outbox_dead, u.integrations_failing, h.id, h.reason
            from tenants t join cb_tenant_usage() u on u.tenant_id = t.id
            left join platform.legal_holds h on h.workspace_id = t.id and h.lifted_at is null
            order by t.created_at""")
        .query((rs, n) -> {
          UUID tid = rs.getObject(1, UUID.class);
          var flags = new LinkedHashMap<String, Boolean>();
          for (var f : FeatureFlags.ALL) flags.put(f.key(), entitlements.decide(tid, f.key()).enabled());
          OffsetDateTime requested = rs.getObject(9, OffsetDateTime.class);
          return new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), (Integer) rs.getObject(6),
              rs.getObject(7, OffsetDateTime.class), flags, requested, requested == null ? null : requested.plusDays(Deletion.GRACE_DAYS), rs.getLong(10), rs.getLong(11),
              rs.getLong(12), rs.getLong(13), rs.getObject(14, OffsetDateTime.class), rs.getLong(15), rs.getLong(16), rs.getLong(17),
              rs.getObject(18, UUID.class), rs.getString(19));
        }).list();
  }

  public Health health() {
    var rows = overview();
    var notes = new java.util.ArrayList<String>();
    long pending = rows.stream().mapToLong(Row::outboxPending).sum();
    long dead = rows.stream().mapToLong(Row::outboxDead).sum();
    long failing = rows.stream().mapToLong(Row::integrationsFailing).sum();
    long files = db.jdbc().sql("select count(*) from platform.file_removals").query(Long.class).single();
    if (dead > 0) notes.add(dead + " events gave up after repeated failures.");
    if (pending > 1000) notes.add("More than 1000 events are waiting to be published.");
    if (failing > 0) notes.add(failing + " connected integrations are degraded or failing.");
    if (files > 0) notes.add(files + " files of deleted workspaces are still being removed.");
    var checks = services.all();
    for (var c : checks) if ("down".equals(c.state())) notes.add(c.name() + " isn't answering.");
    var runs = jobs.list();
    long stopped = runs.stream().filter(JobRuns.JobRunRow::stopped).count();
    if (stopped > 0) notes.add(stopped + (stopped == 1 ? " background job has" : " background jobs have") + " stopped running.");
    return new Health(db.jdbc().sql("select cb_schema_version()").query(String.class).single(), true, rows.size(),
        (int) rows.stream().filter(r -> !"active".equals(r.status())).count(), pending, dead, failing, files, notes, version, checks, runs);
  }

  public Licence.LicenceStatus licence() {
    return licence.status();
  }

  /** Suspends or reactivates. The staff record commits only once the change itself has gone through. */
  void setActive(UUID id, boolean active, String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    var t = require(id);
    if (active && t.deletionRequestedAt() != null) {
      throw ApiException.conflict("deletion_scheduled", "This workspace is scheduled for deletion. Cancel the deletion instead.");
    }
    if (t.active() == active) return;
    db.inTx(() -> {
      audit.record(active ? "workspace.reactivated" : "workspace.suspended", t.forAudit(), null, reason, null, null);
      provisioning.setStatus(id, active);
    });
  }

  public void setPlan(UUID id, PlanChange c) {
    String reason = StaffAudit.reason(c.reason());
    String plan = c.plan() == null ? "" : c.plan().strip();
    var chosen = entitlements.plan(plan).orElseThrow(() -> ApiException.badRequest("bad_plan", "Choose a plan from the catalogue."));
    if (c.seatLimit() != null && (c.seatLimit() < 1 || c.seatLimit() > 1_000_000)) throw ApiException.badRequest("bad_seats", "Seats are 1 or more.");
    db.inTx(() -> {
      var t = require(id);
      if (chosen.archived() && !plan.equals(t.plan())) throw ApiException.conflict("plan_archived", "That plan is archived. Choose another one.");
      // Moving onto a plan takes its price today; staying on it keeps the price the workspace already pays.
      db.jdbc().sql("""
              update tenants set seat_price_cents = case when plan = ? and seat_price_cents is not null then seat_price_cents else ? end,
                plan = ?, seat_limit = ?, licence_expires_at = ? where id = ?""")
          .params(plan, chosen.seatPriceCents(), plan, c.seatLimit(), c.licenceExpiresAt(), id).update();
      var after = planDetails(plan, c.seatLimit(), c.licenceExpiresAt());
      audit.record("workspace.plan_changed", t.forAudit(), null, reason, planDetails(t.plan(), t.seatLimit(), t.licenceExpiresAt()), after);
      audit.tellWorkspace(id, "platform.plan_changed", after);
    });
    entitlements.forget();
    access.liftTrial(id);
  }

  private static Map<String, Object> planDetails(String plan, @Nullable Integer seats, @Nullable OffsetDateTime expires) {
    return Map.of("plan", plan, "seatLimit", String.valueOf(seats), "licenceExpiresAt", String.valueOf(expires));
  }

}
