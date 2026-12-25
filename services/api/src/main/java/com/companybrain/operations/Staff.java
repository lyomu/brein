package com.companybrain.operations;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Small shared questions: is this person a manager of the organisation, a member, whose manager is who. */
@Component
class Staff {
  private final JdbcClient jdbc;
  private final PermissionService permissions;

  Staff(JdbcClient jdbc, PermissionService permissions) {
    this.jdbc = jdbc;
    this.permissions = permissions;
  }

  boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  /** Whether this person keeps the money: finance.manage. */
  boolean financeManages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.FINANCE_MANAGE);
  }

  boolean isMember(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.MEMBERS_VIEW);
  }

  /** The membership that manages this person, if they have a manager recorded. */
  UUID managerOf(UUID person) {
    return jdbc.sql("select manager_membership_id from employee_profiles where membership_id = ? and manager_membership_id is not null")
        .param(person).query(UUID.class).optional().orElse(null);
  }

  List<UUID> teamMembers(UUID teamId) {
    return jdbc.sql("select membership_id from team_members where team_id = ?").param(teamId).query(UUID.class).list();
  }

  /** The teams this person belongs to. */
  java.util.Set<UUID> teamsOf(UUID person) {
    return new java.util.HashSet<>(jdbc.sql("select team_id from team_members where membership_id = ?").param(person).query(UUID.class).list());
  }

  boolean activeMember(UUID id) {
    return jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(id).query(Integer.class).single() > 0;
  }

  String name(UUID membershipId) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(membershipId).query(String.class).optional().orElse("Someone");
  }
}
