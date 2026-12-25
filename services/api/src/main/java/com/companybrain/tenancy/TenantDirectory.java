package com.companybrain.tenancy;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Looks tenants up by subdomain on every request, with a short cache. */
@Service
public class TenantDirectory {
  /** {@code accessMode} is "read_only" while a payment is late (ADR 0041 decision 8): people can read, pay and export. */
  public record Tenant(UUID id, String slug, String name, String plan, String status, OffsetDateTime createdAt, String accessMode) {
    public boolean active() {
      return "active".equals(status);
    }

    public boolean readOnly() {
      return "read_only".equals(accessMode);
    }

    /** Active and not read-only: background work that sends or changes things may run. */
    public boolean writable() {
      return active() && !readOnly();
    }
  }

  static final String EVICTIONS = "cb:tenant-evictions";
  private static final Logger log = LoggerFactory.getLogger(TenantDirectory.class);

  private final JdbcClient jdbc;
  private final StringRedisTemplate redis;
  private final Cache<String, Optional<Tenant>> bySlug =
      Caffeine.newBuilder().expireAfterWrite(Duration.ofSeconds(30)).maximumSize(10_000).build();

  TenantDirectory(JdbcClient jdbc, StringRedisTemplate redis) {
    this.jdbc = jdbc;
    this.redis = redis;
  }

  public Optional<Tenant> findBySlug(String slug) {
    return bySlug.get(slug, s -> query("where slug = ?", s).stream().findFirst());
  }

  public Optional<Tenant> findById(UUID id) {
    return query("where id = ?", id).stream().findFirst();
  }

  public List<Tenant> all() {
    return query("order by created_at desc");
  }

  /** Taken by a workspace, still pointing at one that moved away from it, or held back by the platform team (ADR 0041). */
  public boolean slugTaken(String slug) {
    return jdbc.sql("""
            select exists (select 1 from tenants where slug = ?) or cb_moved_workspace(?) is not null
              or exists (select 1 from cb_platform_settings() s where cast(? as text) = any (s.reserved_addresses))""").params(slug, slug, slug)
        .query(Boolean.class).single();
  }

  /** Where a workspace that used to be at this address is now, for 90 days after it moved. */
  public java.util.Optional<String> movedTo(String slug) {
    return jdbc.sql("select cb_moved_workspace(?)").param(slug).query(String.class).list().stream().filter(java.util.Objects::nonNull).findFirst();
  }

  /** Forgets a workspace here now, and on every other instance as soon as Redis tells them. */
  public void evict(String slug) {
    forget(slug);
    try {
      redis.convertAndSend(EVICTIONS, slug);
    } catch (RuntimeException e) {
      log.warn("Other instances not told about a workspace change; they catch up within 30 seconds: {}", e.toString());
    }
  }

  void forget(String slug) {
    bySlug.invalidate(slug);
  }

  private List<Tenant> query(String clause, Object... params) {
    return jdbc.sql("select id, slug, name, plan, status, created_at, access_mode from tenants " + clause)
        .params(params)
        .query((rs, n) -> new Tenant(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getObject(6, OffsetDateTime.class), rs.getString(7)))
        .list();
  }
}
