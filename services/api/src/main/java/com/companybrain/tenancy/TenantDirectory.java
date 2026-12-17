package com.companybrain.tenancy;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Looks tenants up by subdomain on every request, with a short cache. */
@Service
public class TenantDirectory {
  public record Tenant(UUID id, String slug, String name, String plan, String status, OffsetDateTime createdAt) {
    public boolean active() {
      return "active".equals(status);
    }
  }

  private final JdbcClient jdbc;
  private final Cache<String, Optional<Tenant>> bySlug =
      Caffeine.newBuilder().expireAfterWrite(Duration.ofSeconds(30)).maximumSize(10_000).build();

  TenantDirectory(JdbcClient jdbc) {
    this.jdbc = jdbc;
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

  public boolean slugTaken(String slug) {
    return jdbc.sql("select count(*) from tenants where slug = ?").param(slug).query(Integer.class).single() > 0;
  }

  public void evict(String slug) {
    bySlug.invalidate(slug);
  }

  private List<Tenant> query(String clause, Object... params) {
    return jdbc.sql("select id, slug, name, plan, status, created_at from tenants " + clause)
        .params(params)
        .query((rs, n) -> new Tenant(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getObject(6, OffsetDateTime.class)))
        .list();
  }
}
