package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.AccessStates;
import com.companybrain.tenancy.Entitlements;
import com.companybrain.tenancy.FeatureFlags;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * One workspace's commercial side in the console (ADR 0041, stage 3): what it can do and why, its limits against use,
 * overrides with an end date, its subscription, invoices and credits, and where a late payment has got to.
 */
@Service
class WorkspaceCommercial {
  private final PlatformDb db;
  private final StaffAudit audit;
  private final PlatformOps ops;
  private final Entitlements entitlements;
  private final AccessStates access;

  WorkspaceCommercial(PlatformDb db, StaffAudit audit, PlatformOps ops, Entitlements entitlements, AccessStates access) {
    this.db = db;
    this.audit = audit;
    this.ops = ops;
    this.entitlements = entitlements;
    this.access = access;
  }

  record FeatureState(String key, String description, boolean enabled, String source) {}

  /** {@code limit} is null when there is none. {@code source}: override, bought, plan or none. */
  record LimitState(String kind, @Nullable Long limit, long used, String source) {}

  record OverrideRow(UUID id, String kind, @Nullable String feature, @Nullable Boolean enabled, @Nullable Long amount, String reason,
      @Nullable OffsetDateTime endsAt, String createdBy, OffsetDateTime createdAt, @Nullable OffsetDateTime endedAt, boolean active) {}

  record EntitlementsView(String plan, List<FeatureState> features, List<LimitState> limits, List<OverrideRow> overrides) {}

  record FeatureOverrideBody(@Nullable String feature, @Nullable Boolean enabled, @Nullable OffsetDateTime endsAt, @Nullable String reason) {}

  /** kind: seats, storage_gb or ai_allowance_micros. */
  record LimitOverrideBody(@Nullable String kind, @Nullable Long amount, @Nullable OffsetDateTime endsAt, @Nullable String reason) {}

  record WorkspaceSubscription(String status, @Nullable String plan, @Nullable Integer seatsBilled, @Nullable OffsetDateTime currentPeriodEnd, boolean withProvider) {}

  record WorkspaceInvoice(UUID id, String description, long amountCents, String status, OffsetDateTime createdAt) {}

  record WorkspaceCredit(UUID id, long amountCents, String reason, String createdBy, OffsetDateTime createdAt) {}

  record PaymentProgress(String stage, @Nullable Integer day, @Nullable OffsetDateTime failedAt, int graceDays, String accessMode) {}

  record WorkspaceBillingView(@Nullable Long seatPriceCents, @Nullable WorkspaceSubscription subscription, List<WorkspaceInvoice> invoices, List<WorkspaceCredit> credits, long creditCents,
      PaymentProgress payment) {}

  record CreditBody(@Nullable Long amountCents, @Nullable String reason) {}

  record ExtendBody(@Nullable Integer days, @Nullable String reason) {}

  // ---- What it can do -------------------------------------------------------------------------------

  EntitlementsView entitlements(UUID id) {
    var t = ops.require(id);
    var features = FeatureFlags.ALL.stream().map(f -> {
      var d = entitlements.decide(id, f.key());
      return new FeatureState(f.key(), f.description(), d.enabled(), d.source());
    }).toList();
    long people = db.jdbc().sql("select coalesce((select members from cb_tenant_member_counts() where tenant_id = ?), 0)").param(id).query(Long.class).single();
    long storage = db.jdbc().sql("select cb_storage_used(?)").param(id).query(Long.class).single();
    long ai = aiSpentThisMonth(id);
    var seats = entitlements.seats(id);
    var store = entitlements.storageBytes(id);
    var allowance = entitlements.aiAllowanceMicros(id);
    var limits = List.of(new LimitState("seats", seats.limit(), people, seats.source()), new LimitState("storage", store.limit(), storage, store.source()),
        new LimitState("ai", allowance.limit(), ai, allowance.source()));
    return new EntitlementsView(t.plan(), features, limits, overrides(id));
  }

  long aiSpentThisMonth(UUID id) {
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    return db.jdbc().sql("select coalesce(sum(cost_micros), 0)::bigint from cb_ai_cost(?, ?, ?)").params(today.withDayOfMonth(1), today, id)
        .query(Long.class).single();
  }

  List<OverrideRow> overrides(UUID id) {
    return db.jdbc().sql("""
            select id, kind, feature, enabled, amount, reason, ends_at, created_by, created_at, ended_at,
                   ended_at is null and (ends_at is null or ends_at > now())
            from platform.overrides where workspace_id = ? order by created_at desc limit 100""").param(id)
        .query((rs, n) -> new OverrideRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), (Boolean) rs.getObject(4), (Long) rs.getObject(5),
            rs.getString(6), rs.getObject(7, OffsetDateTime.class), rs.getString(8), rs.getObject(9, OffsetDateTime.class), rs.getObject(10, OffsetDateTime.class),
            rs.getBoolean(11)))
        .list();
  }

  OverrideRow overrideFeature(UUID id, FeatureOverrideBody b) {
    String reason = StaffAudit.reason(b.reason());
    String feature = b.feature() == null ? "" : b.feature().strip();
    if (FeatureFlags.ALL.stream().noneMatch(f -> f.key().equals(feature))) throw ApiException.badRequest("unknown_feature", "Unknown feature: " + feature);
    if (b.enabled() == null) throw ApiException.badRequest("enabled_required", "Say whether the feature is on or off.");
    checkEnd(b.endsAt());
    return addOverride(id, "feature", feature, b.enabled(), null, b.endsAt(), reason);
  }

  OverrideRow overrideLimit(UUID id, LimitOverrideBody b) {
    String reason = StaffAudit.reason(b.reason());
    String kind = b.kind() == null ? "" : b.kind().strip();
    if (!List.of("seats", "storage_gb", "ai_allowance_micros").contains(kind)) {
      throw ApiException.badRequest("bad_kind", "Choose seats, storage_gb or ai_allowance_micros.");
    }
    if (b.amount() == null || b.amount() < 0 || ("seats".equals(kind) && b.amount() < 1)) throw ApiException.badRequest("bad_amount", "Give a limit of 1 or more.");
    checkEnd(b.endsAt());
    return addOverride(id, kind, null, null, b.amount(), b.endsAt(), reason);
  }

  private static void checkEnd(@Nullable OffsetDateTime endsAt) {
    if (endsAt != null && !endsAt.isAfter(OffsetDateTime.now())) throw ApiException.badRequest("bad_end", "The end date has to be in the future.");
    if (endsAt != null && endsAt.isAfter(OffsetDateTime.now().plusYears(3))) throw ApiException.badRequest("bad_end", "End it within three years.");
  }

  private OverrideRow addOverride(UUID id, String kind, @Nullable String feature, @Nullable Boolean enabled, @Nullable Long amount,
      @Nullable OffsetDateTime endsAt, String reason) {
    UUID oid = UUID.randomUUID();
    var after = new java.util.LinkedHashMap<String, Object>();
    after.put("kind", kind);
    if (feature != null) after.put("feature", feature + (Boolean.TRUE.equals(enabled) ? " on" : " off"));
    if (amount != null) after.put("amount", amount);
    after.put("endsAt", String.valueOf(endsAt));
    db.inTx(() -> {
      var t = ops.require(id);
      db.jdbc().sql("""
              insert into platform.overrides (id, workspace_id, kind, feature, enabled, amount, reason, ends_at, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?)""")
          .params(oid, id, kind, feature, enabled, amount, reason, endsAt, audit.me().name()).update();
      audit.record("workspace.override_added", t.forAudit(), oid.toString(), reason, null, after);
      audit.tellWorkspace(id, "platform.override_added", after);
    });
    entitlements.forget();
    return overrides(id).stream().filter(o -> o.id().equals(oid)).findFirst().orElseThrow();
  }

  /** Ends an override now. {@code kind} keeps feature and limit overrides behind their own permissions. */
  void endOverride(UUID id, UUID oid, boolean feature, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    db.inTx(() -> {
      var t = ops.require(id);
      var o = overrides(id).stream().filter(x -> x.id().equals(oid)).findFirst().orElseThrow(() -> ApiException.notFound("No such override."));
      if ("feature".equals(o.kind()) != feature) throw ApiException.notFound("No such override.");
      if (!o.active()) throw ApiException.conflict("already_ended", "That override has already ended.");
      db.jdbc().sql("update platform.overrides set ended_at = now() where id = ? and workspace_id = ?").params(oid, id).update();
      audit.record("workspace.override_ended", t.forAudit(), oid.toString(), reason, Map.of("kind", o.kind()), null);
      audit.tellWorkspace(id, "platform.override_ended", Map.of("kind", o.kind()));
    });
    entitlements.forget();
  }

  // ---- Billing --------------------------------------------------------------------------------------

  WorkspaceBillingView billing(UUID id) {
    ops.require(id);
    Long price = db.jdbc().sql("select seat_price_cents from tenants where id = ?").param(id).query((rs, n) -> java.util.Optional.ofNullable(rs.getObject(1, Long.class))).single().orElse(null);
    var sub = db.jdbc().sql("select status, plan, seats_billed, current_period_end, provider_subscription from cb_workspace_billing(?)").param(id)
        .query((rs, n) -> new WorkspaceSubscription(rs.getString(1), rs.getString(2), (Integer) rs.getObject(3), rs.getObject(4, OffsetDateTime.class), rs.getBoolean(5)))
        .optional().orElse(null);
    var invoices = db.jdbc().sql("select id, description, amount_cents, status, created_at from cb_workspace_invoices(?)").param(id)
        .query((rs, n) -> new WorkspaceInvoice(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class))).list();
    var credits = credits(id);
    var p = access.state(id);
    return new WorkspaceBillingView(price, sub, invoices, credits, credits.stream().mapToLong(WorkspaceCredit::amountCents).sum(),
        new PaymentProgress(p.stage(), p.day(), p.failedAt(), p.graceDays(), p.accessMode()));
  }

  private List<WorkspaceCredit> credits(UUID id) {
    return db.jdbc().sql("select id, amount_cents, reason, created_by, created_at from platform.credits where workspace_id = ? order by created_at desc").param(id)
        .query((rs, n) -> new WorkspaceCredit(rs.getObject(1, UUID.class), rs.getLong(2), rs.getString(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class))).list();
  }

  /** A goodwill credit, for the next invoices. It needs a reason, and can't be changed or removed once given. */
  WorkspaceCredit credit(UUID id, CreditBody b) {
    String reason = StaffAudit.reason(b.reason());
    if (b.amountCents() == null || b.amountCents() < 1 || b.amountCents() > 10_000_000L) {
      throw ApiException.badRequest("bad_amount", "A credit is between 0.01 and 100,000.");
    }
    UUID cid = UUID.randomUUID();
    db.inTx(() -> {
      var t = ops.require(id);
      db.jdbc().sql("insert into platform.credits (id, workspace_id, amount_cents, reason, created_by) values (?, ?, ?, ?, ?)")
          .params(cid, id, b.amountCents(), reason, audit.me().name()).update();
      audit.record("workspace.credit_added", t.forAudit(), cid.toString(), reason, null, Map.of("amountCents", b.amountCents()));
    });
    return credits(id).stream().filter(c -> c.id().equals(cid)).findFirst().orElseThrow();
  }

  /** Pushes every late-payment step back by some days. It can lift read-only or a payment suspension at once. */
  PaymentProgress extend(UUID id, ExtendBody b) {
    String reason = StaffAudit.reason(b.reason());
    if (b.days() == null || b.days() < 1 || b.days() > 60) throw ApiException.badRequest("bad_days", "Extend by 1 to 60 days.");
    var before = access.state(id);
    if (before.failedAt() == null) throw ApiException.conflict("not_late", "No payment is late for this workspace.");
    db.inTx(() -> {
      var t = ops.require(id);
      int n = db.jdbc().sql("update tenants set payment_grace_days = payment_grace_days + ? where id = ? and payment_grace_days + ? <= 365")
          .params(b.days(), id, b.days()).update();
      if (n == 0) throw ApiException.conflict("too_long", "A late payment can be extended by a year at most.");
      audit.record("workspace.payment_extended", t.forAudit(), null, reason, Map.of("day", String.valueOf(before.day())), Map.of("days", b.days()));
    });
    access.apply(id);
    var p = access.state(id);
    return new PaymentProgress(p.stage(), p.day(), p.failedAt(), p.graceDays(), p.accessMode());
  }
}
