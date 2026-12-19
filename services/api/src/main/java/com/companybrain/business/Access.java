package com.companybrain.business;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Who may do what in the business modules. Guests and outsiders never reach a permission. */
@Component
class Access {
  private final PermissionService permissions;
  private final JdbcClient jdbc;

  Access(PermissionService permissions, JdbcClient jdbc) {
    this.permissions = permissions;
    this.jdbc = jdbc;
  }

  UUID me() {
    var u = CurrentUser.require();
    if (!u.isTenantUser()) throw ApiException.forbidden("You don't have access to this.");
    return u.membershipId();
  }

  boolean has(UUID me, String permission) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(permission);
  }

  /** Anyone who is a full member (not a guest). */
  UUID member() {
    UUID me = me();
    require(me, com.companybrain.access.Permissions.MEMBERS_VIEW);
    return me;
  }

  void require(UUID me, String permission) {
    if (!has(me, permission)) throw ApiException.forbidden("You don't have access to this.");
  }

  String name(UUID membership) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(membership).query(String.class).optional().orElse("Someone");
  }

  boolean activeMember(UUID membership) {
    return jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(membership).query(Integer.class).single() > 0;
  }
}
