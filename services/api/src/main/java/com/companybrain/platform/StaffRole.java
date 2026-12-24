package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import java.util.EnumSet;
import java.util.Set;

/** What each member of the platform team may do (ADR 0041). Everyone may look; each role changes only its own area. */
enum StaffRole {
  OWNER(EnumSet.allOf(StaffPermission.class)),
  SUPPORT(EnumSet.of(StaffPermission.VIEW, StaffPermission.WORKSPACE_MANAGE, StaffPermission.CONTACT)),
  BILLING(EnumSet.of(StaffPermission.VIEW, StaffPermission.BILLING_MANAGE, StaffPermission.CONTACT)),
  READ_ONLY(EnumSet.of(StaffPermission.VIEW));

  private final Set<StaffPermission> permissions;

  StaffRole(Set<StaffPermission> permissions) {
    this.permissions = permissions;
  }

  boolean may(StaffPermission p) {
    return permissions.contains(p);
  }

  Set<StaffPermission> permissions() {
    return permissions;
  }

  String key() {
    return name().toLowerCase(java.util.Locale.ROOT);
  }

  static StaffRole of(String key) {
    for (var r : values()) if (r.key().equals(key)) return r;
    throw ApiException.badRequest("unknown_role", "Choose Owner, Support, Billing or Read-only.");
  }
}
