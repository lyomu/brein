package com.companybrain.organisation;

import com.companybrain.notifications.Notifications;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.Nullable;
import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Creates and lists organisations, departments and teams. */
@Service
@Transactional
public class OrgStructure {
  private final Notifications notifications;
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Outbox outbox;
  private final SearchIndex search;

  OrgStructure(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Outbox outbox, Notifications notifications,
      SearchIndex search) {
    this.notifications = notifications;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
  }

  public record Department(UUID id, UUID organisationId, @Nullable UUID parentId, String name, int members) {}

  public record Team(UUID id, UUID departmentId, String name, List<UUID> memberIds) {}

  /** Every tenant starts with one organisation; subsidiaries can be added later. */
  public UUID createDefaultOrganisation(UUID tenantId, String name) {
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into organisations (id, tenant_id, name, is_default) values (?, ?, ?, true)")
        .params(id, tenantId, name).update();
    return id;
  }

  public void createEmployeeProfile(UUID tenantId, UUID membershipId, String jobTitle) {
    jdbc.sql("insert into employee_profiles (id, tenant_id, membership_id, job_title) values (?, ?, ?, ?)")
        .params(UUID.randomUUID(), tenantId, membershipId, jobTitle).update();
    search.refreshPerson(membershipId);
  }

  @Transactional(readOnly = true)
  public List<Department> departments() {
    return jdbc.sql("""
            select d.id, d.organisation_id, d.parent_id, d.name,
                   (select count(*) from employee_profiles p where p.department_id = d.id) as members
            from departments d order by d.name""")
        .query((rs, n) -> new Department(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
            rs.getObject(3, UUID.class), rs.getString(4), rs.getInt(5)))
        .list();
  }

  public Department createDepartment(String name, UUID parentId) {
    var user = CurrentUser.require();
    Scope scope = parentId == null ? Scope.TENANT : Scope.department(parentId);
    permissions.require(Principal.membership(user.membershipId()), Permissions.ORG_MANAGE, scope);
    UUID organisationId = parentId == null
        ? jdbc.sql("select id from organisations where is_default").query(UUID.class).single()
        : jdbc.sql("select organisation_id from departments where id = ?").param(parentId).query(UUID.class).optional()
            .orElseThrow(() -> ApiException.notFound("That parent department doesn't exist."));
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into departments (id, tenant_id, organisation_id, parent_id, name) values (?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), organisationId, parentId, name.strip()).update();
    audit.record("department.created", "department", id, Map.of("name", name.strip()));
    outbox.publish("department.created", Map.of("departmentId", id, "name", name.strip()));
    search.refreshDepartment(id);
    return new Department(id, organisationId, parentId, name.strip(), 0);
  }

  @Transactional(readOnly = true)
  public List<Team> teams() {
    Map<UUID, List<UUID>> members = jdbc.sql("select team_id, membership_id from team_members")
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)))
        .list().stream()
        .collect(java.util.stream.Collectors.groupingBy(Map.Entry::getKey,
            java.util.stream.Collectors.mapping(Map.Entry::getValue, java.util.stream.Collectors.toList())));
    return jdbc.sql("select id, department_id, name from teams order by name")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          return new Team(id, rs.getObject(2, UUID.class), rs.getString(3), members.getOrDefault(id, List.of()));
        })
        .list();
  }

  public Team createTeam(String name, UUID departmentId) {
    var user = CurrentUser.require();
    permissions.require(Principal.membership(user.membershipId()), Permissions.ORG_MANAGE, Scope.department(departmentId));
    boolean exists = jdbc.sql("select count(*) from departments where id = ?").param(departmentId).query(Integer.class).single() > 0;
    if (!exists) throw ApiException.notFound("That department doesn't exist.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into teams (id, tenant_id, department_id, name) values (?, ?, ?, ?)")
        .params(id, TenantContext.require(), departmentId, name.strip()).update();
    audit.record("team.created", "team", id, Map.of("name", name.strip(), "departmentId", departmentId));
    outbox.publish("team.created", Map.of("teamId", id, "departmentId", departmentId, "name", name.strip()));
    search.refreshTeam(id);
    search.refreshDepartment(departmentId);
    return new Team(id, departmentId, name.strip(), List.of());
  }

  public void addTeamMember(UUID teamId, UUID membershipId) {
    var user = CurrentUser.require();
    boolean teamExists = jdbc.sql("select count(*) from teams where id = ?").param(teamId).query(Integer.class).single() > 0;
    if (!teamExists) throw ApiException.notFound("That team doesn't exist.");
    permissions.require(Principal.membership(user.membershipId()), Permissions.ORG_MANAGE, Scope.team(teamId));
    boolean memberExists = jdbc.sql("select count(*) from memberships where id = ? and status = 'active'")
        .param(membershipId).query(Integer.class).single() > 0;
    if (!memberExists) throw ApiException.notFound("That person isn't a member here.");
    int inserted = jdbc.sql("""
            insert into team_members (tenant_id, team_id, membership_id) values (?, ?, ?)
            on conflict do nothing""")
        .params(TenantContext.require(), teamId, membershipId).update();
    if (inserted > 0) {
      audit.record("team.member_added", "team", teamId, Map.of("membershipId", membershipId));
      outbox.publish("team.member_added", Map.of("teamId", teamId, "membershipId", membershipId));
      search.refreshPerson(membershipId);
      String team = jdbc.sql("select name from teams where id = ?").param(teamId).query(String.class).single();
      notifications.notify(membershipId, com.companybrain.notifications.NotificationType.TEAM_ADDED,
          "You've been added to " + team, null, "/people/teams", user.membershipId());
    }
  }
}
