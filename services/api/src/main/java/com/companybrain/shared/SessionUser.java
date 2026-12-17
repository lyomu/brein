package com.companybrain.shared;

import java.io.Serializable;
import java.util.UUID;

/**
 * Who is signed in, kept in the session. A tenant user is bound to one tenant (the subdomain they
 * signed in on); a platform admin to the platform host only.
 */
public record SessionUser(Kind kind, UUID id, UUID tenantId, UUID membershipId, String name, String email)
    implements Serializable {

  public enum Kind { TENANT_USER, PLATFORM_ADMIN }

  public static SessionUser tenantUser(UUID userId, UUID tenantId, UUID membershipId, String name, String email) {
    return new SessionUser(Kind.TENANT_USER, userId, tenantId, membershipId, name, email);
  }

  public static SessionUser platformAdmin(UUID adminId, String name, String email) {
    return new SessionUser(Kind.PLATFORM_ADMIN, adminId, null, null, name, email);
  }

  public boolean isTenantUser() {
    return kind == Kind.TENANT_USER;
  }
}
