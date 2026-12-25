package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.Entitlements;
import com.companybrain.tenancy.FeatureFlags;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * What every workspace gets, set by staff without a release (ADR 0041, stage 3): the plan catalogue, feature flags and kill
 * switches. Each change reaches every instance within ten seconds, because {@link Entitlements} keeps rules for five.
 */
@Service
class Catalogue {
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private static final Set<String> FEATURES = FeatureFlags.ALL.stream().map(FeatureFlags.Flag::key).collect(Collectors.toSet());

  private final PlatformDb db;
  private final StaffAudit audit;
  private final Entitlements entitlements;

  Catalogue(PlatformDb db, StaffAudit audit, Entitlements entitlements) {
    this.db = db;
    this.audit = audit;
    this.entitlements = entitlements;
  }

  record PlanRow(String key, String name, String summary, long seatPriceCents, @Nullable Integer seatLimit, @Nullable Integer storageGb,
      @Nullable Long aiAllowanceMicros, Map<String, Boolean> features, boolean selfServe, int position, boolean archived, long workspaces,
      OffsetDateTime updatedAt) {}

  record PlanBody(@Nullable String key, @Nullable String name, @Nullable String summary, @Nullable Long seatPriceCents, @Nullable Integer seatLimit,
      @Nullable Integer storageGb, @Nullable Long aiAllowanceMicros, @Nullable Map<String, Boolean> features, @Nullable Boolean selfServe,
      @Nullable Integer position, @Nullable Boolean archived, @Nullable String reason) {}

  record FlagRow(String key, String description, boolean everyone, List<String> plans, List<UUID> workspaces, int percent, String updatedBy,
      OffsetDateTime updatedAt) {}

  record FlagBody(@Nullable Boolean everyone, @Nullable List<String> plans, @Nullable List<UUID> workspaces, @Nullable Integer percent,
      @Nullable String reason) {}

  record KillSwitch(String target, String reason, String createdBy, OffsetDateTime createdAt) {}

  record KillBody(@Nullable String target, @Nullable String reason) {}

  // ---- Plans ----------------------------------------------------------------------------------------

  List<PlanRow> plans() {
    return db.jdbc().sql("""
            select p.key, p.name, p.summary, p.seat_price_cents, p.seat_limit, p.storage_gb, p.ai_allowance_micros, p.features::text, p.self_serve, p.sort_order,
                   p.archived_at is not null, (select count(*) from tenants t where t.plan = p.key), p.updated_at
            from platform.plans p order by p.sort_order, p.key""")
        .query((rs, n) -> new PlanRow(rs.getString(1), rs.getString(2), rs.getString(3), rs.getLong(4), (Integer) rs.getObject(5), (Integer) rs.getObject(6),
            (Long) rs.getObject(7), features(rs.getString(8)), rs.getBoolean(9), rs.getInt(10), rs.getBoolean(11), rs.getLong(12),
            rs.getObject(13, OffsetDateTime.class)))
        .list();
  }

  PlanRow createPlan(PlanBody b) {
    String reason = StaffAudit.reason(b.reason());
    String key = b.key() == null ? "" : b.key().strip();
    if (!key.matches("[a-z0-9-]{1,30}")) throw ApiException.badRequest("bad_plan", "A plan key is a short lowercase name, such as growth.");
    var v = validate(b, null);
    db.inTx(() -> {
      if (exists(key)) throw ApiException.conflict("plan_exists", "There is already a plan called " + key + ".");
      db.jdbc().sql("""
              insert into platform.plans (key, name, summary, seat_price_cents, seat_limit, storage_gb, ai_allowance_micros, features, self_serve, sort_order)
              values (?, ?, ?, ?, ?, ?, ?, cast(? as jsonb), ?, ?)""")
          .params(key, v.name(), v.summary(), v.seatPriceCents(), v.seatLimit(), v.storageGb(), v.aiAllowanceMicros(), JSON.writeValueAsString(v.features()),
              v.selfServe(), v.position())
          .update();
      audit.record("plan.created", null, key, reason, null, describe(v));
    });
    entitlements.forget();
    return plan(key);
  }

  /** A price change applies to a workspace only when it is next put on the plan: the price it pays is kept on the workspace. */
  PlanRow updatePlan(String key, PlanBody b) {
    String reason = StaffAudit.reason(b.reason());
    var before = plan(key);
    var v = validate(b, before);
    if (v.archived() && "trial".equals(key)) throw ApiException.conflict("plan_needed", "The trial plan can't be archived: cancelled subscriptions move to it.");
    db.inTx(() -> {
      db.jdbc().sql("""
              update platform.plans set name = ?, summary = ?, seat_price_cents = ?, seat_limit = ?, storage_gb = ?, ai_allowance_micros = ?, features = cast(? as jsonb),
                self_serve = ?, sort_order = ?, archived_at = case when ? then coalesce(archived_at, now()) else null end, updated_at = now()
              where key = ?""")
          .params(v.name(), v.summary(), v.seatPriceCents(), v.seatLimit(), v.storageGb(), v.aiAllowanceMicros(), JSON.writeValueAsString(v.features()),
              v.selfServe(), v.position(), v.archived(), key)
          .update();
      audit.record("plan.updated", null, key, reason, describe(before), describe(v));
    });
    entitlements.forget();
    return plan(key);
  }

  PlanRow plan(String key) {
    return plans().stream().filter(p -> p.key().equals(key)).findFirst().orElseThrow(() -> ApiException.notFound("No such plan."));
  }

  boolean exists(String key) {
    return db.jdbc().sql("select count(*) from platform.plans where key = ?").param(key).query(Integer.class).single() > 0;
  }

  private record Valid(String name, String summary, long seatPriceCents, @Nullable Integer seatLimit, @Nullable Integer storageGb,
      @Nullable Long aiAllowanceMicros, Map<String, Boolean> features, boolean selfServe, int position, boolean archived) {}

  private static Valid validate(PlanBody b, @Nullable PlanRow was) {
    String name = b.name() != null ? b.name().strip() : was != null ? was.name() : "";
    if (name.isEmpty() || name.length() > 60) throw ApiException.badRequest("bad_name", "Give the plan a name of up to 60 characters.");
    String summary = b.summary() != null ? b.summary().strip() : was != null ? was.summary() : "";
    if (summary.length() > 300) throw ApiException.badRequest("bad_summary", "Keep the summary under 300 characters.");
    long price = b.seatPriceCents() != null ? b.seatPriceCents() : was != null ? was.seatPriceCents() : 0;
    if (price < 0 || price > 100_000_00) throw ApiException.badRequest("bad_price", "The seat price is between 0 and 100,000.");
    // On an update the limits are taken as sent, so a limit can be removed by sending none.
    Integer seats = b.seatLimit();
    Integer storage = b.storageGb();
    Long ai = b.aiAllowanceMicros();
    if (seats != null && (seats < 1 || seats > 1_000_000)) throw ApiException.badRequest("bad_seats", "Seats are 1 or more.");
    if (storage != null && (storage < 1 || storage > 1_000_000)) throw ApiException.badRequest("bad_storage", "Storage is 1 GB or more.");
    if (ai != null && ai < 0) throw ApiException.badRequest("bad_allowance", "The AI allowance can't be negative.");
    var features = new LinkedHashMap<String, Boolean>();
    var given = b.features() != null ? b.features() : was != null ? was.features() : Map.<String, Boolean>of();
    for (var e : given.entrySet()) {
      if (!FEATURES.contains(e.getKey())) throw ApiException.badRequest("unknown_feature", "Unknown feature: " + e.getKey());
      if (e.getValue() != null) features.put(e.getKey(), e.getValue());
    }
    boolean selfServe = b.selfServe() != null ? b.selfServe() : was != null && was.selfServe();
    int position = b.position() != null ? b.position() : was != null ? was.position() : 50;
    boolean archived = b.archived() != null ? b.archived() : was != null && was.archived();
    return new Valid(name, summary, price, seats, storage, ai, features, selfServe, position, archived);
  }

  private static Map<String, Object> describe(Valid v) {
    return Map.of("name", v.name(), "seatPriceCents", v.seatPriceCents(), "seatLimit", String.valueOf(v.seatLimit()), "storageGb", String.valueOf(v.storageGb()),
        "aiAllowanceMicros", String.valueOf(v.aiAllowanceMicros()), "features", v.features().toString(), "selfServe", v.selfServe(), "archived", v.archived());
  }

  private static Map<String, Object> describe(PlanRow p) {
    return describe(new Valid(p.name(), p.summary(), p.seatPriceCents(), p.seatLimit(), p.storageGb(), p.aiAllowanceMicros(), p.features(), p.selfServe(),
        p.position(), p.archived()));
  }

  private static Map<String, Boolean> features(@Nullable String json) {
    var out = new LinkedHashMap<String, Boolean>();
    if (json != null) JSON.readTree(json).properties().forEach(e -> out.put(e.getKey(), e.getValue().asBoolean(true)));
    return out;
  }

  // ---- Flags ----------------------------------------------------------------------------------------

  List<FlagRow> flags() {
    return db.jdbc().sql("select key, description, everyone, plans, workspaces, percent, updated_by, updated_at from platform.flags order by key")
        .query((rs, n) -> new FlagRow(rs.getString(1), rs.getString(2), rs.getBoolean(3), Arrays.asList((String[]) rs.getArray(4).getArray()),
            Arrays.asList((UUID[]) rs.getArray(5).getArray()), rs.getInt(6), rs.getString(7), rs.getObject(8, OffsetDateTime.class)))
        .list();
  }

  /** A flag overrides the plans for its feature. A workspace stays in the same group as the percentage grows. */
  FlagRow putFlag(String key, FlagBody b) {
    String reason = StaffAudit.reason(b.reason());
    if (!FEATURES.contains(key)) throw ApiException.badRequest("unknown_feature", "Unknown feature: " + key);
    int percent = b.percent() == null ? 0 : b.percent();
    if (percent < 0 || percent > 100) throw ApiException.badRequest("bad_percent", "The percentage is between 0 and 100.");
    var plans = b.plans() == null ? List.<String>of() : b.plans().stream().map(String::strip).distinct().toList();
    for (String p : plans) if (!exists(p)) throw ApiException.badRequest("bad_plan", "No such plan: " + p);
    var workspaces = b.workspaces() == null ? List.<UUID>of() : b.workspaces().stream().distinct().toList();
    if (workspaces.size() > 1000) throw ApiException.badRequest("too_many", "Choose at most 1,000 workspaces. Use a plan or a percentage for more.");
    boolean everyone = Boolean.TRUE.equals(b.everyone());
    String description = FeatureFlags.ALL.stream().filter(f -> f.key().equals(key)).findFirst().map(FeatureFlags.Flag::description).orElse("");
    String by = audit.me().name();
    db.inTx(() -> {
      var before = flags().stream().filter(f -> f.key().equals(key)).findFirst().map(Catalogue::describe).orElse(null);
      db.jdbc().sql("""
              insert into platform.flags (key, description, everyone, plans, workspaces, percent, updated_by) values (?, ?, ?, ?, ?, ?, ?)
              on conflict (key) do update set everyone = excluded.everyone, plans = excluded.plans, workspaces = excluded.workspaces, percent = excluded.percent,
                updated_by = excluded.updated_by, updated_at = now()""")
          .params(key, description, everyone, plans.toArray(String[]::new), workspaces.toArray(UUID[]::new), percent, by)
          .update();
      audit.record("flag.updated", null, key, reason, before, Map.of("everyone", everyone, "plans", String.join(",", plans), "workspaces", workspaces.size(),
          "percent", percent));
    });
    entitlements.forget();
    return flags().stream().filter(f -> f.key().equals(key)).findFirst().orElseThrow();
  }

  /** Removing a flag hands its feature back to the plans. */
  void deleteFlag(String key, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    db.inTx(() -> {
      var before = flags().stream().filter(f -> f.key().equals(key)).findFirst().orElseThrow(() -> ApiException.notFound("No such flag."));
      db.jdbc().sql("delete from platform.flags where key = ?").param(key).update();
      audit.record("flag.removed", null, key, reason, describe(before), null);
    });
    entitlements.forget();
  }

  private static Map<String, Object> describe(FlagRow f) {
    return Map.of("everyone", f.everyone(), "plans", String.join(",", f.plans()), "workspaces", f.workspaces().size(), "percent", f.percent());
  }

  // ---- Kill switches --------------------------------------------------------------------------------

  List<KillSwitch> killSwitches() {
    return db.jdbc().sql("select target, reason, created_by, created_at from platform.kill_switches order by created_at desc")
        .query((rs, n) -> new KillSwitch(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class))).list();
  }

  /** Off everywhere, for every workspace, until removed: "feature:studio" or "model:anthropic:claude-x". */
  KillSwitch kill(KillBody b) {
    String reason = StaffAudit.reason(b.reason());
    String target = b.target() == null ? "" : b.target().strip();
    boolean feature = target.startsWith("feature:") && FEATURES.contains(target.substring(8));
    boolean model = target.matches("model:[a-z0-9-]{1,40}:[A-Za-z0-9._:/-]{1,120}");
    if (!feature && !model) {
      throw ApiException.badRequest("bad_target", "Name a feature (feature:studio) or a model (model:provider:model).");
    }
    db.inTx(() -> {
      int n = db.jdbc().sql("insert into platform.kill_switches (target, reason, created_by) values (?, ?, ?) on conflict (target) do nothing")
          .params(target, reason, audit.me().name()).update();
      if (n == 0) throw ApiException.conflict("already_off", "That is already switched off everywhere.");
      audit.record("kill_switch.on", null, target, reason, null, Map.of("target", target));
    });
    entitlements.forget();
    return killSwitches().stream().filter(k -> k.target().equals(target)).findFirst().orElseThrow();
  }

  void unkill(KillBody b) {
    String reason = StaffAudit.reason(b.reason());
    String target = b.target() == null ? "" : b.target().strip();
    db.inTx(() -> {
      int n = db.jdbc().sql("delete from platform.kill_switches where target = ?").param(target).update();
      if (n == 0) throw ApiException.notFound("That isn't switched off.");
      audit.record("kill_switch.off", null, target, reason, Map.of("target", target), null);
    });
    entitlements.forget();
  }
}
