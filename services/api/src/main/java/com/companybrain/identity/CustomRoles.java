package com.companybrain.identity;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Custom roles (a named set of the workspace's permissions) and temporary role grants (ADR 0033).
 * Nobody can give a role carrying a permission they do not hold themselves, so roles cannot be used to climb.
 */
@Service
@Transactional
public class CustomRoles {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;

  CustomRoles(JdbcClient jdbc, PermissionService permissions, AuditLog audit) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
  }

  /** holders: up to 12 of the people who hold the role now (by name), so the screen can show who they are. */
  public record RoleView(String key, String name, String description, boolean system, List<String> permissions, int people,
      List<RoleHolder> holders) {}

  public record RoleHolder(UUID membershipId, String name) {}

  public record TemporaryGrant(UUID id, UUID membershipId, String memberName, String roleKey, String roleName, OffsetDateTime expiresAt, String grantedByName) {}

  private UUID me() {
    return CurrentUser.require().membershipId();
  }

  Set<String> mine() {
    return permissions.tenantPermissions(Principal.membership(me()));
  }

  void requireManage() {
    if (!mine().contains(Permissions.ROLES_MANAGE)) throw ApiException.forbidden("You can't manage roles.");
  }

  @Transactional(readOnly = true)
  public List<RoleView> list() {
    // Guests hold no permissions at all and have no business seeing how the workspace is organised.
    if (mine().isEmpty()) throw ApiException.forbidden("Roles are for members of the workspace.");
    var perms = jdbc.sql("select role_id, permission from role_permissions order by permission")
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2))).list();
    var counts = jdbc.sql("select role_id, count(distinct principal_id) from role_assignments where expires_at is null or expires_at > now() group by role_id")
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getInt(2))).list();
    record Held(UUID roleId, UUID membershipId, String name) {}
    var held = jdbc.sql("""
            select distinct a.role_id, m.id, u.name from role_assignments a
            join memberships m on m.id = a.principal_id and a.principal_type = 'membership'
            join users u on u.id = m.user_id
            where (a.expires_at is null or a.expires_at > now()) and m.status = 'active'
            order by u.name""")
        .query((rs, n) -> new Held(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3))).list();
    return jdbc.sql("select id, key, name, description, is_system from roles order by is_system desc, name")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          return new RoleView(rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5),
              perms.stream().filter(p -> p.getKey().equals(id)).map(Map.Entry::getValue).toList(),
              counts.stream().filter(c -> c.getKey().equals(id)).mapToInt(Map.Entry::getValue).sum(),
              held.stream().filter(h -> h.roleId().equals(id)).limit(12).map(h -> new RoleHolder(h.membershipId(), h.name())).toList());
        }).list();
  }

  private Set<String> checked(@Nullable List<String> wanted) {
    if (wanted == null || wanted.isEmpty()) throw ApiException.badRequest("no_permissions", "Choose at least one permission.");
    var set = new TreeSet<>(wanted);
    for (String p : set) if (!Permissions.ALL.contains(p)) throw ApiException.badRequest("unknown_permission", "Unknown permission: " + p);
    if (!mine().containsAll(set)) throw ApiException.forbidden("You can't give a permission you don't have yourself.");
    return set;
  }

  private static String slug(String name) {
    String s = name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
    if (s.isEmpty()) throw ApiException.badRequest("bad_name", "Give the role a name.");
    return "custom-" + (s.length() > 40 ? s.substring(0, 40) : s);
  }

  public RoleView create(String name, @Nullable String description, List<String> wanted) {
    requireManage();
    String clean = name == null ? "" : name.strip();
    if (clean.isEmpty() || clean.length() > 60) throw ApiException.badRequest("bad_name", "A role name is 1 to 60 characters.");
    var set = checked(wanted);
    String key = slug(clean);
    if (jdbc.sql("select count(*) from roles where key = ?").param(key).query(Integer.class).single() > 0) {
      throw ApiException.conflict("role_exists", "A role with that name already exists.");
    }
    UUID id = UUID.randomUUID();
    UUID tenant = TenantContext.require();
    jdbc.sql("insert into roles (id, tenant_id, key, name, description, is_system) values (?, ?, ?, ?, ?, false)")
        .params(id, tenant, key, clean, description == null ? "" : description.strip()).update();
    for (String p : set) jdbc.sql("insert into role_permissions (tenant_id, role_id, permission) values (?, ?, ?)").params(tenant, id, p).update();
    audit.record("role.created", "role", id, Map.of("key", key, "permissions", String.join(",", set)));
    return list().stream().filter(r -> r.key().equals(key)).findFirst().orElseThrow();
  }

  public RoleView update(String key, String name, @Nullable String description, List<String> wanted) {
    requireManage();
    UUID id = customId(key);
    var set = checked(wanted);
    jdbc.sql("update roles set name = ?, description = ? where id = ?").params(name.strip(), description == null ? "" : description.strip(), id).update();
    jdbc.sql("delete from role_permissions where role_id = ?").param(id).update();
    for (String p : set) jdbc.sql("insert into role_permissions (tenant_id, role_id, permission) values (?, ?, ?)").params(TenantContext.require(), id, p).update();
    audit.record("role.updated", "role", id, Map.of("key", key, "permissions", String.join(",", set)));
    return list().stream().filter(r -> r.key().equals(key)).findFirst().orElseThrow();
  }

  /**
   * Changes only the AI abilities of a built-in role (AC-1). Everything else about Admin, Manager and Member stays fixed,
   * and Owner always keeps every ability, so nobody can lock the workspace out. You can only give what you hold.
   */
  public RoleView updateAiAbilities(String key, List<String> wanted) {
    requireManage();
    var row = jdbc.sql("select id, is_system from roles where key = ?").param(key)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getBoolean(2)}).optional()
        .orElseThrow(() -> ApiException.notFound("Role not found."));
    if (!(boolean) row[1]) throw ApiException.badRequest("custom_role", "Change a custom role's abilities by editing the role.");
    if ("owner".equals(key)) throw ApiException.badRequest("owner_fixed", "The Owner role always keeps every ability.");
    UUID id = (UUID) row[0];
    var set = new TreeSet<String>(wanted == null ? List.of() : wanted);
    for (String p : set) if (!Permissions.AI.contains(p)) throw ApiException.badRequest("not_ai", "Only the AI abilities of a built-in role can change: " + p);
    var before = new TreeSet<>(jdbc.sql("select permission from role_permissions where role_id = ?").param(id).query(String.class).list());
    before.retainAll(Permissions.AI);
    var added = new TreeSet<>(set);
    added.removeAll(before);
    if (!mine().containsAll(added)) throw ApiException.forbidden("You can't give a permission you don't have yourself.");
    var removed = new TreeSet<>(before);
    removed.removeAll(set);
    for (String p : removed) jdbc.sql("delete from role_permissions where role_id = ? and permission = ?").params(id, p).update();
    for (String p : added) jdbc.sql("insert into role_permissions (tenant_id, role_id, permission) values (?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), id, p).update();
    if (!added.isEmpty() || !removed.isEmpty()) {
      audit.record("role.ai_abilities_changed", "role", id, Map.of("key", key, "added", String.join(",", added), "removed", String.join(",", removed)));
    }
    return list().stream().filter(r -> r.key().equals(key)).findFirst().orElseThrow();
  }

  public void delete(String key) {
    delete(key, null);
  }

  /**
   * Deletes a custom role. People who still hold it move to {@code moveTo} first, at the same scope; without one the
   * delete is refused. The new role can't be owner, and its permissions must all be the deleter's own.
   */
  public void delete(String key, @Nullable String moveTo) {
    requireManage();
    UUID id = customId(key);
    int held = jdbc.sql("select count(*) from role_assignments where role_id = ?").param(id).query(Integer.class).single();
    if (held > 0) {
      if (moveTo == null || moveTo.isBlank()) throw ApiException.conflict("role_in_use", "Someone still holds this role. Choose a role to move them to.");
      if ("owner".equals(moveTo) || moveTo.equals(key)) throw ApiException.badRequest("bad_role", "Choose another role, not owner.");
      UUID target = jdbc.sql("select id from roles where key = ?").param(moveTo).query(UUID.class).optional()
          .orElseThrow(() -> ApiException.badRequest("unknown_role", "That role doesn't exist."));
      var targetPerms = jdbc.sql("select permission from role_permissions where role_id = ?").param(target).query(String.class).list();
      if (!mine().containsAll(targetPerms)) throw ApiException.forbidden("You can't move people to a role with permissions you don't have yourself.");
      // Someone who already holds the new role at the same scope just loses the old one.
      jdbc.sql("""
          delete from role_assignments a where a.role_id = ? and exists (
            select 1 from role_assignments b where b.role_id = ? and b.principal_type = a.principal_type and b.principal_id = a.principal_id
              and b.scope_type = a.scope_type and b.scope_id is not distinct from a.scope_id)""").params(id, target).update();
      jdbc.sql("update role_assignments set role_id = ? where role_id = ?").params(target, id).update();
      audit.record("role.holders_moved", "role", id, Map.of("key", key, "to", moveTo, "people", held));
    }
    jdbc.sql("delete from roles where id = ?").param(id).update();
    audit.record("role.deleted", "role", id, Map.of("key", key));
  }

  private UUID customId(String key) {
    var row = jdbc.sql("select id, is_system from roles where key = ?").param(key)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getBoolean(2)}).optional()
        .orElseThrow(() -> ApiException.notFound("Role not found."));
    if ((boolean) row[1]) throw ApiException.badRequest("system_role", "Built-in roles can't be changed.");
    return (UUID) row[0];
  }

  /** The permissions a role carries, or 404. */
  Set<String> permissionsOf(String key) {
    if (jdbc.sql("select count(*) from roles where key = ?").param(key).query(Integer.class).single() == 0) throw ApiException.notFound("Role not found.");
    return new TreeSet<>(jdbc.sql("select rp.permission from role_permissions rp join roles r on r.id = rp.role_id where r.key = ?")
        .param(key).query(String.class).list());
  }

  /** Gives a role for a limited time. The giver must already hold everything the role carries. */
  void grantUntil(UUID membershipId, String roleKey, OffsetDateTime until, UUID by) {
    UUID roleId = jdbc.sql("select id from roles where key = ?").param(roleKey).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("Role not found."));
    jdbc.sql("""
            insert into role_assignments (id, tenant_id, role_id, principal_type, principal_id, scope_type, scope_id, expires_at, granted_by)
            values (?, ?, ?, 'membership', ?, 'tenant', null, ?, ?)""")
        .params(UUID.randomUUID(), TenantContext.require(), roleId, membershipId, until, by).update();
  }

  public TemporaryGrant grantTemporary(UUID membershipId, String roleKey, int days) {
    requireManage();
    if (days < 1 || days > 90) throw ApiException.badRequest("bad_days", "Temporary access lasts 1 to 90 days.");
    if (!mine().containsAll(permissionsOf(roleKey))) throw ApiException.forbidden("You can't give a role that has more power than you do.");
    var kind = jdbc.sql("select kind from memberships where id = ?").param(membershipId).query(String.class).optional()
        .orElseThrow(() -> ApiException.notFound("Member not found."));
    if (!"member".equals(kind)) throw ApiException.badRequest("guest", "Guests can't hold workspace roles.");
    OffsetDateTime until = OffsetDateTime.now().plusDays(days);
    grantUntil(membershipId, roleKey, until, me());
    audit.record("role.temporary_granted", "membership", membershipId, Map.of("role", roleKey, "days", days));
    return temporary().stream().filter(t -> t.membershipId().equals(membershipId) && t.roleKey().equals(roleKey)).findFirst().orElseThrow();
  }

  @Transactional(readOnly = true)
  public List<TemporaryGrant> temporary() {
    requireManage();
    return jdbc.sql("""
            select a.id, a.principal_id, coalesce(u.name, 'Someone'), r.key, r.name, a.expires_at, coalesce(g.name, 'Someone')
            from role_assignments a join roles r on r.id = a.role_id
            join memberships m on m.id = a.principal_id join users u on u.id = m.user_id
            left join memberships gm on gm.id = a.granted_by left join users g on g.id = gm.user_id
            where a.expires_at > now() order by a.expires_at""")
        .query((rs, n) -> new TemporaryGrant(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class), rs.getString(7))).list();
  }

  public void revokeTemporary(UUID assignmentId) {
    requireManage();
    int n = jdbc.sql("delete from role_assignments where id = ? and expires_at is not null").param(assignmentId).update();
    if (n == 0) throw ApiException.notFound("Temporary access not found.");
    audit.record("role.temporary_revoked", "role_assignment", assignmentId, Map.of());
  }

  /** Housekeeping: removes assignments that have run out. Expired ones already do not count. */
  public int purgeExpired() {
    var gone = new ArrayList<UUID>(jdbc.sql("delete from role_assignments where expires_at <= now() returning principal_id").query(UUID.class).list());
    if (!gone.isEmpty()) audit.record("role.temporary_expired", "workspace", TenantContext.require(), Map.of("count", gone.size()));
    return gone.size();
  }
}
