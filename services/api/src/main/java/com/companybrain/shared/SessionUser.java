package com.companybrain.shared;

import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;

/**
 * Who is signed in, kept in the session. A tenant user is bound to one tenant (the subdomain they
 * signed in on); a platform admin to the platform host only.
 */
public record SessionUser(Kind kind, UUID id, UUID tenantId, UUID membershipId, String name, String email,
    Instant signedInAt) implements Serializable {

  public enum Kind { TENANT_USER, PLATFORM_ADMIN }

  public static SessionUser tenantUser(UUID userId, UUID tenantId, UUID membershipId, String name, String email) {
    return new SessionUser(Kind.TENANT_USER, userId, tenantId, membershipId, name, email, Instant.now());
  }

  public static SessionUser platformAdmin(UUID adminId, String name, String email) {
    return new SessionUser(Kind.PLATFORM_ADMIN, adminId, null, null, name, email, Instant.now());
  }

  /** The same person, signed in afresh at the given moment (after changing their own password). */
  public SessionUser resignedAt(Instant when) {
    return new SessionUser(kind, id, tenantId, membershipId, name, email, when);
  }

  public boolean isTenantUser() {
    return kind == Kind.TENANT_USER;
  }
}
