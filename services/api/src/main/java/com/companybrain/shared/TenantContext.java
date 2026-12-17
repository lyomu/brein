package com.companybrain.shared;

import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * The tenant of the current request or job. The transaction manager copies it into the database
 * session (app.tenant_id) at the start of every transaction, where row-level security reads it.
 */
public final class TenantContext {
  private static final ThreadLocal<UUID> CURRENT = new ThreadLocal<>();

  private TenantContext() {}

  public static Optional<UUID> current() {
    return Optional.ofNullable(CURRENT.get());
  }

  public static UUID require() {
    UUID id = CURRENT.get();
    if (id == null) throw new IllegalStateException("No tenant in context");
    return id;
  }

  public static void set(UUID tenantId) {
    CURRENT.set(tenantId);
  }

  public static void clear() {
    CURRENT.remove();
  }

  /** Runs work as another tenant (provisioning, platform actions), restoring the previous one after. */
  public static <T> T callAs(UUID tenantId, Supplier<T> work) {
    UUID previous = CURRENT.get();
    CURRENT.set(tenantId);
    try {
      return work.get();
    } finally {
      if (previous == null) CURRENT.remove();
      else CURRENT.set(previous);
    }
  }
}
