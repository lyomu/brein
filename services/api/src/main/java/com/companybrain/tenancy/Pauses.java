package com.companybrain.tenancy;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * AI and outgoing mail held by the platform team, for one workspace or for all (ADR 0041, stage 4). Read every five seconds on
 * each instance, like {@link Entitlements}, so a pause reaches every instance within ten seconds without a release. Held mail
 * stays queued and goes out when the pause ends.
 */
@Service
public class Pauses {
  private static final UUID EVERYONE = new UUID(0, 0);

  private final JdbcClient jdbc;
  private final Cache<String, Set<String>> open = Caffeine.newBuilder().expireAfterWrite(Duration.ofSeconds(5)).build();

  Pauses(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public boolean aiPaused(UUID tenantId) {
    return paused(tenantId, "ai");
  }

  public boolean mailPaused(UUID tenantId) {
    return paused(tenantId, "mail");
  }

  private boolean paused(UUID tenantId, String kind) {
    var all = open.get("pauses", k -> load());
    return all.contains(kind + ":" + EVERYONE) || all.contains(kind + ":" + tenantId);
  }

  /** Forgets what this instance has cached, after a change made here. */
  public void forget() {
    open.invalidateAll();
  }

  private Set<String> load() {
    var keys = new HashSet<String>();
    jdbc.sql("select workspace_id, kind from cb_platform_pauses()").query((rs, n) -> {
      UUID w = rs.getObject(1, UUID.class);
      keys.add(rs.getString(2) + ":" + (w == null ? EVERYONE : w));
      return 0;
    }).list();
    return Set.copyOf(keys);
  }
}
