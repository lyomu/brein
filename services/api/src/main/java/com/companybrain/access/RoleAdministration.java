package com.companybrain.access;

import com.companybrain.shared.ApiException;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Seeds a new tenant's system roles and gives roles to principals. */
@Service
@Transactional
public class RoleAdministration {
  private final JdbcClient jdbc;

  RoleAdministration(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public void seedSystemRoles(UUID tenantId) {
    for (var role : Permissions.SYSTEM_ROLES) {
      UUID roleId = UUID.randomUUID();
      jdbc.sql("insert into roles (id, tenant_id, key, name, is_system) values (?, ?, ?, ?, true)")
          .params(roleId, tenantId, role.key(), role.name()).update();
      for (String permission : role.permissions()) {
        jdbc.sql("insert into role_permissions (tenant_id, role_id, permission) values (?, ?, ?)")
            .params(tenantId, roleId, permission).update();
      }
    }
  }

  public void assign(UUID tenantId, Principal principal, String roleKey, Scope scope) {
    UUID roleId = jdbc.sql("select id from roles where key = ?").param(roleKey).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.badRequest("unknown_role", "Unknown role: " + roleKey));
    jdbc.sql("""
            insert into role_assignments (id, tenant_id, role_id, principal_type, principal_id, scope_type, scope_id)
            values (?, ?, ?, ?, ?, ?, ?)""")
        .params(UUID.randomUUID(), tenantId, roleId, principal.db(), principal.id(), scope.type().db(), scope.id())
        .update();
  }

  /** Replaces a member's workspace-wide role. Scoped roles (department, team) are left alone. */
  public void replaceTenantRole(UUID tenantId, UUID membershipId, String roleKey) {
    jdbc.sql("delete from role_assignments where principal_type = 'membership' and principal_id = ? and scope_type = 'tenant' and expires_at is null")
        .param(membershipId).update();
    assign(tenantId, Principal.membership(membershipId), roleKey, Scope.TENANT);
  }

  /** Active members holding the owner role across the whole workspace. */
  public int activeOwners() {
    return jdbc.sql("""
            select count(distinct a.principal_id) from role_assignments a
            join roles r on r.id = a.role_id
            join memberships m on m.id = a.principal_id
            where a.principal_type = 'membership' and a.scope_type = 'tenant' and r.key = 'owner' and m.status = 'active'
              and (a.expires_at is null or a.expires_at > now())""")
        .query(Integer.class).single();
  }

  public String roleName(String roleKey) {
    return jdbc.sql("select name from roles where key = ?").param(roleKey).query(String.class).optional().orElse(roleKey);
  }

  public boolean roleExists(String roleKey) {
    return jdbc.sql("select count(*) from roles where key = ?").param(roleKey).query(Integer.class).single() > 0;
  }

  /** Shares one item with a person, team or agent. */
  public void grant(UUID tenantId, String subjectType, UUID subjectId, String relation, String resourceType, UUID resourceId) {
    PermissionEvaluator.rank(relation);
    jdbc.sql("""
            insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
            values (?, ?, ?, ?, ?, ?, ?)
            on conflict (subject_type, subject_id, resource_type, resource_id) do update set relation = excluded.relation""")
        .params(UUID.randomUUID(), tenantId, subjectType, subjectId, relation, resourceType, resourceId)
        .update();
  }
}
