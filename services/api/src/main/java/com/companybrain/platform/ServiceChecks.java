package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import com.companybrain.storage.AttachmentScanner;
import com.companybrain.storage.ObjectStore;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.function.Supplier;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Whether the services the product leans on answer (ADR 0041, stage 4): the database, Redis, file storage and the virus scanner.
 * Checked at most every 30 seconds however often the console asks, and each check gives up rather than hang the page.
 */
@Component
class ServiceChecks {
  /** {@code ok}, {@code down}, or {@code off} when it isn't set up on this install. */
  record ServiceCheck(String name, @Schema(allowableValues = {"ok", "down", "off"}) String state, @Nullable String detail) {}

  private final PlatformDb db;
  private final StringRedisTemplate redis;
  private final ObjectStore store;
  private final AttachmentScanner scanner;
  private volatile long checkedAt;
  private volatile List<ServiceCheck> last = List.of();

  ServiceChecks(PlatformDb db, StringRedisTemplate redis, ObjectStore store, AttachmentScanner scanner) {
    this.db = db;
    this.redis = redis;
    this.store = store;
    this.scanner = scanner;
  }

  synchronized List<ServiceCheck> all() {
    if (System.currentTimeMillis() - checkedAt < 30_000) return last;
    last = List.of(
        check("Database", () -> {
          db.jdbc().sql("select 1").query(Integer.class).single();
          return null;
        }),
        check("Redis", () -> {
          var factory = redis.getConnectionFactory();
          if (factory == null) return "No connection is set up.";
          try (var c = factory.getConnection()) {
            c.ping();
          }
          return null;
        }),
        store.enabled() ? check("File storage", () -> {
          String key = "platform-health/probe";
          store.put(key, "ok".getBytes(StandardCharsets.UTF_8), "text/plain");
          store.get(key);
          store.delete(key);
          return null;
        }) : new ServiceCheck("File storage", "off", "Files are kept in the database."),
        scanner.configured() ? check("Virus scanner", () -> {
          var r = scanner.scan("health check".getBytes(StandardCharsets.UTF_8));
          return "clean".equals(r.status()) ? null : r.detail();
        }) : new ServiceCheck("Virus scanner", "off", "No scanner is set up, so attachments aren't scanned."));
    checkedAt = System.currentTimeMillis();
    return last;
  }

  /** The work returns null when all is well, or what is wrong. */
  private static ServiceCheck check(String name, Supplier<String> work) {
    try {
      String problem = work.get();
      return problem == null ? new ServiceCheck(name, "ok", null) : new ServiceCheck(name, "down", problem);
    } catch (RuntimeException e) {
      String m = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
      return new ServiceCheck(name, "down", m.length() > 200 ? m.substring(0, 200) : m);
    }
  }
}
