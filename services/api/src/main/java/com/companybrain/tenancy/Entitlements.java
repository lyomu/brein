package com.companybrain.tenancy;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * The one place that answers "can this workspace do this, and how much of it?" (ADR 0041, stage 3). A feature is decided by,
 * in order: a kill switch, the workspace's override, a feature flag, then its plan; with none of them it is on. A limit comes
 * from an override, then what was bought (the workspace's seat limit), then the plan; with none it is unlimited.
 *
 * <p>Rules are cached for five seconds on each instance, so a change reaches every instance within ten seconds without a
 * release or a restart.
 */
@Service
public class Entitlements {
  static final Duration FRESH_FOR = Duration.ofSeconds(5);
  private static final JsonMapper JSON = JsonMapper.builder().build();

  public record Plan(String key, String name, String summary, long seatPriceCents, @Nullable Integer seatLimit, @Nullable Integer storageGb,
      @Nullable Long aiAllowanceMicros, Map<String, Boolean> features, boolean selfServe, boolean archived, int position) {}

  record Flag(String key, Set<String> plans, Set<UUID> workspaces, boolean everyone, int percent) {}

  record Rules(Map<String, Plan> plans, Map<String, Flag> flags, Set<String> kills) {}

  record Override(String kind, @Nullable String feature, @Nullable Boolean enabled, @Nullable Long amount, @Nullable OffsetDateTime endsAt) {}

  private record Workspace(String plan, @Nullable Integer seatLimit, List<Override> overrides) {}

  /** Whether a feature is on, and what decided it: kill, override, flag, plan or default. */
  public record FeatureDecision(String feature, boolean enabled, String source) {}

  /** A limit and what set it: override, bought, plan, or none when there is no limit. */
  public record Limit(String kind, @Nullable Long limit, String source) {}

  private final JdbcClient jdbc;
  private final Cache<String, Rules> rules = Caffeine.newBuilder().expireAfterWrite(FRESH_FOR).maximumSize(1).build();
  private final Cache<UUID, Workspace> workspaces = Caffeine.newBuilder().expireAfterWrite(FRESH_FOR).maximumSize(10_000).build();

  Entitlements(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  // ---- Features -----------------------------------------------------------------------------------

  /** For the workspace of this request or job. */
  public boolean enabled(String feature) {
    return decide(TenantContext.require(), feature).enabled();
  }

  public FeatureDecision decide(UUID tenantId, String feature) {
    var r = rules();
    if (r.kills().contains("feature:" + feature)) return new FeatureDecision(feature, false, "kill");
    var w = workspace(tenantId);
    for (var o : w.overrides().reversed()) {
      if ("feature".equals(o.kind()) && feature.equals(o.feature())) return new FeatureDecision(feature, Boolean.TRUE.equals(o.enabled()), "override");
    }
    var flag = r.flags().get(feature);
    if (flag != null) {
      boolean on = flag.everyone() || flag.plans().contains(w.plan()) || flag.workspaces().contains(tenantId) || bucket(feature, tenantId) < flag.percent();
      return new FeatureDecision(feature, on, "flag");
    }
    var plan = r.plans().get(w.plan());
    if (plan != null && plan.features().containsKey(feature)) return new FeatureDecision(feature, plan.features().get(feature), "plan");
    return new FeatureDecision(feature, true, "default");
  }

  /**
   * Where a workspace falls, 0 to 99, for a flag rolled out to a percentage. It depends only on the flag and the workspace,
   * so raising the percentage only ever adds workspaces.
   */
  static int bucket(String flag, UUID tenantId) {
    try {
      byte[] h = MessageDigest.getInstance("SHA-256").digest((flag + ":" + tenantId).getBytes(StandardCharsets.UTF_8));
      int n = ((h[0] & 0xff) << 24) | ((h[1] & 0xff) << 16) | ((h[2] & 0xff) << 8) | (h[3] & 0xff);
      return Math.floorMod(n, 100);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** True when this AI model is switched off everywhere. */
  public boolean modelOff(String provider, String model) {
    return rules().kills().contains("model:" + provider + ":" + model);
  }

  // ---- Limits -------------------------------------------------------------------------------------

  public Limit seats(UUID tenantId) {
    var w = workspace(tenantId);
    var o = latest(w, "seats");
    if (o != null) return new Limit("seats", o, "override");
    if (w.seatLimit() != null) return new Limit("seats", (long) w.seatLimit(), "bought");
    var p = rules().plans().get(w.plan());
    return p != null && p.seatLimit() != null ? new Limit("seats", (long) p.seatLimit(), "plan") : new Limit("seats", null, "none");
  }

  public Limit storageBytes(UUID tenantId) {
    var w = workspace(tenantId);
    var o = latest(w, "storage_gb");
    if (o != null) return new Limit("storage", o * GB, "override");
    var p = rules().plans().get(w.plan());
    return p != null && p.storageGb() != null ? new Limit("storage", p.storageGb() * GB, "plan") : new Limit("storage", null, "none");
  }

  public Limit aiAllowanceMicros(UUID tenantId) {
    var w = workspace(tenantId);
    var o = latest(w, "ai_allowance_micros");
    if (o != null) return new Limit("ai", o, "override");
    var p = rules().plans().get(w.plan());
    return p != null && p.aiAllowanceMicros() != null ? new Limit("ai", p.aiAllowanceMicros(), "plan") : new Limit("ai", null, "none");
  }

  static final long GB = 1024L * 1024 * 1024;

  /** Refuses an upload that would take the workspace past its storage. Nothing already stored is ever removed. */
  public void requireStorage(long addingBytes) {
    UUID t = TenantContext.require();
    var limit = storageBytes(t).limit();
    if (limit == null) return;
    long used = jdbc.sql("select cb_storage_used(?)").param(t).query(Long.class).single();
    if (used + addingBytes > limit) {
      throw ApiException.conflict("storage_limit", "This workspace has used all its storage. Ask an owner to free some space or change the plan.");
    }
  }

  @Nullable
  private static Long latest(Workspace w, String kind) {
    Long found = null;
    for (var o : w.overrides()) if (kind.equals(o.kind())) found = o.amount();
    return found;
  }

  // ---- Plans --------------------------------------------------------------------------------------

  /** Every plan, archived included, in the order they are shown. */
  public List<Plan> plans() {
    return rules().plans().values().stream().sorted(java.util.Comparator.comparingInt(Plan::position).thenComparing(Plan::key)).toList();
  }

  public Optional<Plan> plan(String key) {
    return Optional.ofNullable(rules().plans().get(key));
  }

  /** Forgets what this instance has cached, after a change made here. Other instances catch up within five seconds. */
  public void forget() {
    rules.invalidateAll();
    workspaces.invalidateAll();
  }

  // ---- Loading ------------------------------------------------------------------------------------

  private Rules rules() {
    return rules.get("rules", k -> {
      var plans = new LinkedHashMap<String, Plan>();
      var flags = new HashMap<String, Flag>();
      var kills = new HashSet<String>();
      jdbc.sql("select * from cb_entitlement_rules()").query((rs, n) -> {
        String key = rs.getString("key");
        switch (rs.getString("kind")) {
          case "plan" -> {
            var features = new LinkedHashMap<String, Boolean>();
            String f = rs.getString("features");
            if (f != null) JSON.readTree(f).properties().forEach(e -> features.put(e.getKey(), e.getValue().asBoolean(true)));
            plans.put(key, new Plan(key, rs.getString("name"), rs.getString("summary"), rs.getLong("seat_price_cents"), (Integer) rs.getObject("seat_limit"),
                (Integer) rs.getObject("storage_gb"), (Long) rs.getObject("ai_allowance_micros"), features, rs.getBoolean("self_serve"), rs.getBoolean("archived"),
                rs.getInt("sort_order")));
          }
          case "flag" -> flags.put(key, new Flag(key, Set.of((String[]) rs.getArray("plans").getArray()),
              Set.of((UUID[]) rs.getArray("workspaces").getArray()), rs.getBoolean("everyone"), rs.getInt("percent")));
          default -> kills.add(key);
        }
        return 0;
      }).list();
      return new Rules(plans, flags, kills);
    });
  }

  private Workspace workspace(UUID tenantId) {
    return workspaces.get(tenantId, id -> {
      var base = jdbc.sql("select plan, seat_limit from tenants where id = ?").param(id)
          .query((rs, n) -> new String[] {rs.getString(1), rs.getObject(2) == null ? null : String.valueOf(rs.getInt(2))}).optional()
          .orElse(new String[] {"", null});
      var overrides = new ArrayList<Override>();
      jdbc.sql("select kind, feature, enabled, amount, ends_at from cb_workspace_overrides(?)").param(id)
          .query((rs, n) -> overrides.add(new Override(rs.getString(1), rs.getString(2), (Boolean) rs.getObject(3), (Long) rs.getObject(4),
              rs.getObject(5, OffsetDateTime.class)))).list();
      return new Workspace(base[0], base[1] == null ? null : Integer.valueOf(base[1]), overrides);
    });
  }
}
