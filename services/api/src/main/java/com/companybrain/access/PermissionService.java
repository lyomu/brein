package com.companybrain.access;

import com.companybrain.shared.SupportContext;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.TenantContext;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The one place permission questions are answered: "may this principal do X here?" and "which
 * items of this type can this principal see?". Queries run inside the tenant's transaction, so
 * row-level security already limits them to the current tenant.
 */
@Service
@Transactional(readOnly = true)
public class PermissionService {
  private final JdbcClient jdbc;

  PermissionService(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public boolean can(Principal principal, String permission, Scope scope) {
    return PermissionEvaluator.allows(assignments(principal), lineage(scope), permission);
  }

  /** An agent acting for a person: allowed only where both are allowed. */
  public boolean canAgentFor(UUID agentId, UUID invokingMembershipId, String permission, Scope scope) {
    var lineage = lineage(scope);
    boolean agent = PermissionEvaluator.allows(assignments(Principal.agent(agentId)), lineage, permission);
    boolean invoker = PermissionEvaluator.allows(assignments(Principal.membership(invokingMembershipId)), lineage, permission);
    return PermissionEvaluator.agentAllows(agent, invoker);
  }

  public void require(Principal principal, String permission, Scope scope) {
    if (!can(principal, permission, scope)) {
      throw ApiException.forbidden("You don't have permission to do that.");
    }
  }

  /** Permissions held at the tenant scope (for the web app to show or hide actions). */
  public Set<String> tenantPermissions(Principal principal) {
    return PermissionEvaluator.effective(assignments(principal), List.of(Scope.TENANT));
  }

  /** Active members who hold a permission across the whole workspace (for notifying admins). */
  public List<UUID> membersWithTenantPermission(String permission) {
    return jdbc.sql("""
            select distinct a.principal_id from role_assignments a
            join role_permissions rp on rp.role_id = a.role_id
            join memberships m on m.id = a.principal_id
            where a.principal_type = 'membership' and a.scope_type = 'tenant' and rp.permission = ? and m.status = 'active'
              and (a.expires_at is null or a.expires_at > now())""")
        .param(permission).query(UUID.class).list();
  }

  /** Role keys held at the tenant scope. */
  public List<String> tenantRoles(UUID membershipId) {
    return jdbc.sql("""
            select r.key from role_assignments a join roles r on r.id = a.role_id
            where a.principal_type = 'membership' and a.principal_id = ? and a.scope_type = 'tenant'
              and (a.expires_at is null or a.expires_at > now())
            order by r.key""")
        .param(membershipId).query(String.class).list();
  }

  /**
   * Whether the principal holds at least `relation` on an item, directly or through a team it
   * belongs to. Search and AI will use the same grants to filter results before retrieval.
   */
  public boolean canAccess(Principal principal, String relation, String resourceType, UUID resourceId) {
    List<String> held = new ArrayList<>(jdbc.sql("""
            select relation from resource_grants
            where resource_type = ? and resource_id = ? and subject_type = ? and subject_id = ?""")
        .params(resourceType, resourceId, principal.db(), principal.id()).query(String.class).list());
    if (principal.type() == Principal.Type.MEMBERSHIP) {
      held.addAll(jdbc.sql("""
              select g.relation from resource_grants g
              join team_members tm on tm.team_id = g.subject_id
              where g.subject_type = 'team' and g.resource_type = ? and g.resource_id = ? and tm.membership_id = ?""")
          .params(resourceType, resourceId, principal.id()).query(String.class).list());
    }
    return PermissionEvaluator.satisfies(held, relation);
  }

  /** Ids of items of a type the principal can see at all: the input to permission-filtered queries. */
  public Set<UUID> visibleResources(Principal principal, String resourceType) {
    Set<UUID> ids = new HashSet<>(jdbc.sql("""
            select resource_id from resource_grants where resource_type = ? and subject_type = ? and subject_id = ?""")
        .params(resourceType, principal.db(), principal.id()).query(UUID.class).list());
    if (principal.type() == Principal.Type.MEMBERSHIP) {
      ids.addAll(jdbc.sql("""
              select g.resource_id from resource_grants g join team_members tm on tm.team_id = g.subject_id
              where g.subject_type = 'team' and g.resource_type = ? and tm.membership_id = ?""")
          .params(resourceType, principal.id()).query(UUID.class).list());
    }
    return ids;
  }

  List<PermissionEvaluator.Assignment> assignments(Principal principal) {
    // A support session holds no roles: it sees what any member sees through workspace-wide sharing, read-only, and the settings
    // reads only when the workspace opened them (ADR 0041 decision 30).
    if (principal.type() == Principal.Type.MEMBERSHIP && SupportContext.is(principal.id())) {
      Set<String> held = new HashSet<>(Set.of(Permissions.MEMBERS_VIEW));
      if (SupportContext.opens(SupportContext.SETTINGS)) held.add(Permissions.ORG_MANAGE);
      return List.of(new PermissionEvaluator.Assignment(Scope.TENANT, held));
    }
    record Row(UUID roleId, String scopeType, UUID scopeId) {}
    var rows = jdbc.sql("""
            select role_id, scope_type, scope_id from role_assignments
            where principal_type = ? and principal_id = ? and (expires_at is null or expires_at > now())""")
        .params(principal.db(), principal.id())
        .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class)))
        .list();
    if (rows.isEmpty()) return List.of();
    Map<UUID, Set<String>> perms = jdbc.sql("select role_id, permission from role_permissions where role_id in (:ids)")
        .param("ids", rows.stream().map(Row::roleId).distinct().toList())
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2)))
        .list().stream()
        .collect(Collectors.groupingBy(Map.Entry::getKey, Collectors.mapping(Map.Entry::getValue, Collectors.toSet())));
    return rows.stream()
        .map(r -> new PermissionEvaluator.Assignment(
            new Scope(Scope.Type.fromDb(r.scopeType()), r.scopeId()), perms.getOrDefault(r.roleId(), Set.of())))
        .toList();
  }

  /** The scope followed by its ancestors: team > department(s) > organisation > tenant. */
  List<Scope> lineage(Scope scope) {
    List<Scope> result = new ArrayList<>();
    result.add(scope);
    UUID departmentId = switch (scope.type()) {
      case TEAM -> jdbc.sql("select department_id from teams where id = ?").param(scope.id()).query(UUID.class).optional().orElse(null);
      case DEPARTMENT -> scope.id();
      default -> null;
    };
    if (departmentId != null) {
      record Dept(UUID id, UUID organisationId) {}
      var chain = jdbc.sql("""
              with recursive chain as (
                select id, parent_id, organisation_id, 0 as depth from departments where id = ?
                union all
                select d.id, d.parent_id, d.organisation_id, c.depth + 1
                from departments d join chain c on d.id = c.parent_id)
              select id, organisation_id from chain order by depth""")
          .param(departmentId)
          .query((rs, n) -> new Dept(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)))
          .list();
      for (Dept d : chain) {
        var s = Scope.department(d.id());
        if (!result.contains(s)) result.add(s);
      }
      if (!chain.isEmpty()) result.add(Scope.organisation(chain.getFirst().organisationId()));
    }
    if (!result.contains(Scope.TENANT)) result.add(Scope.TENANT);
    return result;
  }
}
