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
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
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
  private final JobHistory history;
  private final ObjectProvider<PersonWork> work;

  OrgStructure(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Outbox outbox, Notifications notifications,
      SearchIndex search, JobHistory history, ObjectProvider<PersonWork> work) {
    this.history = history;
    this.work = work;
    this.notifications = notifications;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
  }

  public record Department(UUID id, UUID organisationId, @Nullable UUID parentId, String name, int members, @Nullable UUID headId) {}

  /** A business unit or subsidiary. Every workspace has one primary organisation, which can't be deleted. */
  public record Organisation(UUID id, String name, boolean primary, int departments, int people) {}

  /** A department or team listed under another one. */
  public record OrgUnit(UUID id, String name, int people) {}

  public record DepartmentDetail(UUID id, String name, UUID organisationId, String organisationName, @Nullable UUID parentId,
      @Nullable String parentName, @Nullable People.PersonRef head, List<People.PersonRef> people, List<OrgUnit> departments,
      List<OrgUnit> teams, List<PersonWork.PersonProject> projects, boolean canManage) {}

  public record TeamDetail(UUID id, String name, UUID departmentId, String departmentName, @Nullable People.PersonRef lead,
      List<People.PersonRef> people, List<PersonWork.PersonProject> projects, boolean canManage) {}

  /** Where a new person sits. Every part is optional. */
  public record JobDetails(@Nullable String jobTitle, @Nullable UUID departmentId, @Nullable UUID teamId, @Nullable UUID managerId,
      @Nullable UUID locationId) {
    public static final JobDetails NONE = new JobDetails(null, null, null, null, null);

    /** Not a getter, so it stays out of the API. */
    public boolean nothing() {
      return equals(NONE);
    }
  }

  public record Team(UUID id, UUID departmentId, String name, List<UUID> memberIds, @Nullable UUID leadId) {}

  /** Every tenant starts with one organisation; subsidiaries can be added later. */
  public UUID createDefaultOrganisation(UUID tenantId, String name) {
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into organisations (id, tenant_id, name, is_default) values (?, ?, ?, true)")
        .params(id, tenantId, name).update();
    return id;
  }

  public void createEmployeeProfile(UUID tenantId, UUID membershipId, String jobTitle) {
    jdbc.sql("""
            insert into employee_profiles (id, tenant_id, membership_id, job_title, organisation_id)
            values (?, ?, ?, ?, (select id from organisations where tenant_id = ? and is_default))""")
        .params(UUID.randomUUID(), tenantId, membershipId, jobTitle, tenantId).update();
    history.snapshot(membershipId, LocalDate.now(), null, null);
    search.refreshPerson(membershipId);
  }

  /** Checks job details chosen for someone who has not joined yet, and tidies the title. */
  @Transactional(readOnly = true)
  public JobDetails checkJob(JobDetails d) {
    String title = d.jobTitle() == null || d.jobTitle().isBlank() ? null : d.jobTitle().strip();
    if (title != null && title.length() > 120) throw ApiException.badRequest("too_long", "Keep the job title under 120 characters.");
    if (d.departmentId() != null && !exists("select count(*) from departments where id = ?", d.departmentId())) {
      throw ApiException.notFound("That department doesn't exist.");
    }
    if (d.teamId() != null && !exists("select count(*) from teams where id = ?", d.teamId())) throw ApiException.notFound("That team doesn't exist.");
    if (d.locationId() != null && !exists("select count(*) from locations where id = ?", d.locationId())) {
      throw ApiException.notFound("That location doesn't exist.");
    }
    if (d.managerId() != null && !isActiveMember(d.managerId())) throw ApiException.notFound("That manager isn't an active member here.");
    return new JobDetails(title, d.departmentId(), d.teamId(), d.managerId(), d.locationId());
  }

  /** The profile of someone who has just joined, with what was chosen when they were invited. */
  public void createEmployeeProfile(UUID tenantId, UUID membershipId, String name, JobDetails job) {
    // The manager may have left between the invitation and now.
    UUID manager = job.managerId() != null && isActiveMember(job.managerId()) ? job.managerId() : null;
    jdbc.sql("""
            insert into employee_profiles (id, tenant_id, membership_id, job_title, department_id, manager_membership_id, location_id,
                                           team_id, organisation_id)
            values (?, ?, ?, ?, ?, ?, ?, ?, coalesce((select organisation_id from departments where id = ?),
                                                    (select id from organisations where tenant_id = ? and is_default)))""")
        .params(UUID.randomUUID(), tenantId, membershipId, job.jobTitle(), job.departmentId(), manager, job.locationId(),
            job.teamId(), job.departmentId(), tenantId).update();
    history.snapshot(membershipId, LocalDate.now(), null, null);
    if (job.teamId() != null) {
      jdbc.sql("insert into team_members (tenant_id, team_id, membership_id) values (?, ?, ?) on conflict do nothing")
          .params(tenantId, job.teamId(), membershipId).update();
      outbox.publish("team.member_added", Map.of("teamId", job.teamId(), "membershipId", membershipId));
    }
    if (manager != null) {
      notifications.notify(manager, com.companybrain.notifications.NotificationType.REPORTING_CHANGED, name + " now reports to you", null,
          "/people/org-chart", membershipId);
    }
    search.refreshPerson(membershipId);
  }

  private boolean exists(String countSql, UUID id) {
    return jdbc.sql(countSql).param(id).query(Integer.class).single() > 0;
  }

  private boolean isActiveMember(UUID membershipId) {
    return exists("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'", membershipId);
  }

  @Transactional(readOnly = true)
  public List<Department> departments() {
    return jdbc.sql("""
            select d.id, d.organisation_id, d.parent_id, d.name,
                   (select count(*) from employee_profiles p where p.department_id = d.id) as members, d.head_membership_id
            from departments d order by d.name""")
        .query((rs, n) -> new Department(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
            rs.getObject(3, UUID.class), rs.getString(4), rs.getInt(5), rs.getObject(6, UUID.class)))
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
    return new Department(id, organisationId, parentId, name.strip(), 0, null);
  }

  @Transactional(readOnly = true)
  public List<Team> teams() {
    Map<UUID, List<UUID>> members = jdbc.sql("select team_id, membership_id from team_members")
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)))
        .list().stream()
        .collect(java.util.stream.Collectors.groupingBy(Map.Entry::getKey,
            java.util.stream.Collectors.mapping(Map.Entry::getValue, java.util.stream.Collectors.toList())));
    return jdbc.sql("select id, department_id, name, lead_membership_id from teams order by name")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          return new Team(id, rs.getObject(2, UUID.class), rs.getString(3), members.getOrDefault(id, List.of()), rs.getObject(4, UUID.class));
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
    return new Team(id, departmentId, name.strip(), List.of(), null);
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
          "You've been added to " + team, null, "/people/teams/" + teamId, user.membershipId());
    }
  }

  // ---- Organisations (ADR 0045) ----

  @Transactional(readOnly = true)
  public List<Organisation> organisations() {
    return jdbc.sql("""
            select o.id, o.name, o.is_default,
                   (select count(*) from departments d where d.organisation_id = o.id),
                   (select count(*) from employee_profiles p join memberships m on m.id = p.membership_id
                    where p.organisation_id = o.id and m.status = 'active')
            from organisations o order by o.is_default desc, lower(o.name)""")
        .query((rs, n) -> new Organisation(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getInt(4), rs.getInt(5)))
        .list();
  }

  public Organisation createOrganisation(String name) {
    requireTenant(Permissions.ORG_MANAGE);
    String clean = unitName(name);
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into organisations (id, tenant_id, name, is_default) values (?, ?, ?, false)")
        .params(id, TenantContext.require(), clean).update();
    audit.record("organisation.created", "organisation", id, Map.of("name", clean));
    return new Organisation(id, clean, false, 0, 0);
  }

  public Organisation renameOrganisation(UUID id, String name) {
    requireTenant(Permissions.ORG_MANAGE);
    String clean = unitName(name);
    if (jdbc.sql("update organisations set name = ? where id = ?").params(clean, id).update() == 0) {
      throw ApiException.notFound("That organisation doesn't exist.");
    }
    audit.record("organisation.renamed", "organisation", id, Map.of("name", clean));
    return organisations().stream().filter(o -> o.id().equals(id)).findFirst().orElseThrow();
  }

  public void deleteOrganisation(UUID id) {
    requireTenant(Permissions.ORG_MANAGE);
    Boolean primary = jdbc.sql("select is_default from organisations where id = ?").param(id).query(Boolean.class).optional()
        .orElseThrow(() -> ApiException.notFound("That organisation doesn't exist."));
    if (primary) throw ApiException.conflict("primary_organisation", "The primary organisation can't be deleted.");
    if (count("select count(*) from departments where organisation_id = ?", id) > 0) {
      throw ApiException.conflict("organisation_in_use", "Move or delete its departments first.");
    }
    if (count("select count(*) from projects where organisation_id = ?", id) > 0) {
      throw ApiException.conflict("organisation_in_use", "Some projects still belong to this organisation.");
    }
    jdbc.sql("update employee_profiles set organisation_id = (select id from organisations where is_default) where organisation_id = ?")
        .param(id).update();
    jdbc.sql("delete from role_assignments where scope_type = 'organisation' and scope_id = ?").param(id).update();
    jdbc.sql("delete from organisations where id = ?").param(id).update();
    audit.record("organisation.deleted", "organisation", id, Map.of());
  }

  // ---- Department and team edits ----

  /**
   * Renames, moves or re-heads a department. A department under a parent always belongs to its parent's organisation;
   * moving a department moves everything under it. Moving it under itself or under one of its own sub-departments is refused.
   */
  public Department updateDepartment(UUID id, String name, @Nullable UUID parentId, @Nullable UUID organisationId, @Nullable UUID headId) {
    var me = CurrentUser.require().membershipId();
    var current = jdbc.sql("select organisation_id, parent_id, head_membership_id, name from departments where id = ?").param(id)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4)})
        .optional().orElseThrow(() -> ApiException.notFound("That department doesn't exist."));
    permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, Scope.department(id));
    String clean = unitName(name);
    UUID org = organisationId == null ? (UUID) current[0] : organisationId;
    boolean moved = !java.util.Objects.equals(parentId, current[1]);
    if (moved) {
      permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, parentId == null ? Scope.TENANT : Scope.department(parentId));
    }
    if (parentId != null) {
      if (parentId.equals(id)) throw ApiException.badRequest("department_loop", "A department can't sit under itself.");
      org = jdbc.sql("select organisation_id from departments where id = ?").param(parentId).query(UUID.class).optional()
          .orElseThrow(() -> ApiException.notFound("That parent department doesn't exist."));
      boolean loop = count("""
          with recursive below(id, depth) as (
            select id, 1 from departments where parent_id = ?
            union all
            select d.id, b.depth + 1 from departments d join below b on d.parent_id = b.id where b.depth < 200
          )
          select count(*) from below where id = ?""", id, parentId) > 0;
      if (loop) throw ApiException.badRequest("department_loop", "That would put the department under one of its own sub-departments.");
    }
    if (!org.equals(current[0])) {
      permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, Scope.TENANT);
      if (count("select count(*) from organisations where id = ?", org) == 0) throw ApiException.notFound("That organisation doesn't exist.");
    }
    if (headId != null && !isActiveMember(headId)) throw ApiException.notFound("That person isn't an active member here.");
    jdbc.sql("update departments set name = ?, parent_id = ?, organisation_id = ?, head_membership_id = ? where id = ?")
        .params(clean, parentId, org, headId, id).update();
    if (!org.equals(current[0])) {
      // Everything under the department, and its people, follow it to the new organisation.
      jdbc.sql("""
              with recursive below(id, depth) as (
                select id, 1 from departments where parent_id = ?
                union all
                select d.id, b.depth + 1 from departments d join below b on d.parent_id = b.id where b.depth < 200
              )
              update departments set organisation_id = ? where id in (select id from below)""").params(id, org).update();
      jdbc.sql("""
              with recursive tree(id, depth) as (
                select ?::uuid, 0
                union all
                select d.id, t.depth + 1 from departments d join tree t on d.parent_id = t.id where t.depth < 200
              )
              update employee_profiles set organisation_id = ? where department_id in (select id from tree)""").params(id, org).update();
    }
    var details = new java.util.LinkedHashMap<String, Object>();
    if (!clean.equals(current[3])) details.put("name", clean);
    if (moved) details.put("parentId", String.valueOf(parentId));
    if (!org.equals(current[0])) details.put("organisationId", org);
    if (!java.util.Objects.equals(headId, current[2])) details.put("headId", String.valueOf(headId));
    if (!details.isEmpty()) {
      audit.record("department.updated", "department", id, details);
      outbox.publish("department.updated", Map.of("departmentId", id));
      search.refreshDepartment(id);
    }
    if (headId != null && !headId.equals(current[2]) && !headId.equals(me)) {
      notifications.notify(headId, com.companybrain.notifications.NotificationType.REPORTING_CHANGED, "You now head " + clean, null,
          "/people/departments/" + id, me);
    }
    return departments().stream().filter(d -> d.id().equals(id)).findFirst().orElseThrow();
  }

  /** Deletes a department nobody uses: no people, sub-departments, teams or projects. */
  public void deleteDepartment(UUID id) {
    var me = CurrentUser.require().membershipId();
    if (count("select count(*) from departments where id = ?", id) == 0) throw ApiException.notFound("That department doesn't exist.");
    permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, Scope.department(id));
    if (count("select count(*) from employee_profiles where department_id = ?", id) > 0) {
      throw ApiException.conflict("department_in_use", "Move its people to another department first.");
    }
    if (count("select count(*) from departments where parent_id = ?", id) > 0) {
      throw ApiException.conflict("department_in_use", "Move or delete its sub-departments first.");
    }
    if (count("select count(*) from teams where department_id = ?", id) > 0) {
      throw ApiException.conflict("department_in_use", "Move or delete its teams first.");
    }
    if (count("select count(*) from projects where department_id = ?", id) > 0) {
      throw ApiException.conflict("department_in_use", "Some projects still belong to this department.");
    }
    jdbc.sql("delete from role_assignments where scope_type = 'department' and scope_id = ?").param(id).update();
    jdbc.sql("delete from departments where id = ?").param(id).update();
    audit.record("department.deleted", "department", id, Map.of());
    outbox.publish("department.deleted", Map.of("departmentId", id));
    search.refreshDepartment(id);
  }

  public Team updateTeam(UUID id, String name, UUID departmentId, @Nullable UUID leadId) {
    var me = CurrentUser.require().membershipId();
    var current = jdbc.sql("select department_id, lead_membership_id, name from teams where id = ?").param(id)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)})
        .optional().orElseThrow(() -> ApiException.notFound("That team doesn't exist."));
    permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, Scope.team(id));
    String clean = unitName(name);
    boolean moved = !departmentId.equals(current[0]);
    if (moved) {
      if (count("select count(*) from departments where id = ?", departmentId) == 0) throw ApiException.notFound("That department doesn't exist.");
      permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, Scope.department(departmentId));
    }
    if (leadId != null && !isActiveMember(leadId)) throw ApiException.notFound("That person isn't an active member here.");
    jdbc.sql("update teams set name = ?, department_id = ?, lead_membership_id = ? where id = ?").params(clean, departmentId, leadId, id).update();
    if (leadId != null) {
      // A lead is always on the team.
      jdbc.sql("insert into team_members (tenant_id, team_id, membership_id) values (?, ?, ?) on conflict do nothing")
          .params(TenantContext.require(), id, leadId).update();
    }
    var details = new java.util.LinkedHashMap<String, Object>();
    if (!clean.equals(current[2])) details.put("name", clean);
    if (moved) details.put("departmentId", departmentId);
    if (!java.util.Objects.equals(leadId, current[1])) details.put("leadId", String.valueOf(leadId));
    if (!details.isEmpty()) {
      audit.record("team.updated", "team", id, details);
      outbox.publish("team.updated", Map.of("teamId", id));
      search.refreshTeam(id);
      if (moved) {
        search.refreshDepartment((UUID) current[0]);
        search.refreshDepartment(departmentId);
      }
    }
    if (leadId != null && !leadId.equals(current[1]) && !leadId.equals(me)) {
      notifications.notify(leadId, com.companybrain.notifications.NotificationType.TEAM_ADDED, "You now lead " + clean, null,
          "/people/teams/" + id, me);
    }
    return teams().stream().filter(t -> t.id().equals(id)).findFirst().orElseThrow();
  }

  /** Deletes a team. Its members stay in the workspace; projects shared with the team are no longer shared through it. */
  public void deleteTeam(UUID id) {
    var me = CurrentUser.require().membershipId();
    UUID department = jdbc.sql("select department_id from teams where id = ?").param(id).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That team doesn't exist."));
    permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, Scope.team(id));
    List<UUID> members = jdbc.sql("select membership_id from team_members where team_id = ?").param(id).query(UUID.class).list();
    jdbc.sql("delete from team_members where team_id = ?").param(id).update();
    jdbc.sql("delete from resource_grants where subject_type = 'team' and subject_id = ?").param(id).update();
    jdbc.sql("delete from role_assignments where scope_type = 'team' and scope_id = ?").param(id).update();
    jdbc.sql("delete from teams where id = ?").param(id).update();
    audit.record("team.deleted", "team", id, Map.of("members", members.size()));
    outbox.publish("team.deleted", Map.of("teamId", id));
    search.refreshTeam(id);
    search.refreshDepartment(department);
    for (UUID m : members) search.refreshPerson(m);
  }

  public void removeTeamMember(UUID teamId, UUID membershipId) {
    var me = CurrentUser.require().membershipId();
    if (count("select count(*) from teams where id = ?", teamId) == 0) throw ApiException.notFound("That team doesn't exist.");
    permissions.require(Principal.membership(me), Permissions.ORG_MANAGE, Scope.team(teamId));
    int removed = jdbc.sql("delete from team_members where team_id = ? and membership_id = ?").params(teamId, membershipId).update();
    if (removed > 0) {
      jdbc.sql("update teams set lead_membership_id = null where id = ? and lead_membership_id = ?").params(teamId, membershipId).update();
      jdbc.sql("update employee_profiles set team_id = null where membership_id = ? and team_id = ?").params(membershipId, teamId).update();
      audit.record("team.member_removed", "team", teamId, Map.of("membershipId", membershipId));
      outbox.publish("team.member_removed", Map.of("teamId", teamId, "membershipId", membershipId));
      search.refreshPerson(membershipId);
    }
  }

  // ---- Department and team pages ----

  @Transactional(readOnly = true)
  public DepartmentDetail department(UUID id) {
    var me = CurrentUser.require().membershipId();
    permissions.require(Principal.membership(me), Permissions.MEMBERS_VIEW, Scope.TENANT);
    var d = jdbc.sql("""
            select d.name, d.organisation_id, o.name, d.parent_id, pd.name, d.head_membership_id
            from departments d join organisations o on o.id = d.organisation_id left join departments pd on pd.id = d.parent_id
            where d.id = ?""").param(id)
        .query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class),
            rs.getString(5), rs.getObject(6, UUID.class)})
        .optional().orElseThrow(() -> ApiException.notFound("That department doesn't exist."));
    var people = people("p.department_id = ?", id);
    var subs = jdbc.sql("""
            select d.id, d.name, (select count(*) from employee_profiles p join memberships m on m.id = p.membership_id
                                  where p.department_id = d.id and m.status = 'active')
            from departments d where d.parent_id = ? order by lower(d.name)""").param(id)
        .query((rs, n) -> new OrgUnit(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3))).list();
    var teams = jdbc.sql("""
            select t.id, t.name, (select count(*) from team_members tm join memberships m on m.id = tm.membership_id
                                  where tm.team_id = t.id and m.status = 'active')
            from teams t where t.department_id = ? order by lower(t.name)""").param(id)
        .query((rs, n) -> new OrgUnit(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3))).list();
    var finder = work.getIfAvailable();
    var projects = finder == null ? List.<PersonWork.PersonProject>of()
        : finder.projectsOfUnits(teams.stream().map(OrgUnit::id).toList(), List.of(id), me);
    UUID headId = (UUID) d[5];
    return new DepartmentDetail(id, (String) d[0], (UUID) d[1], (String) d[2], (UUID) d[3], (String) d[4],
        headId == null ? null : ref(headId), people, subs, teams, projects,
        permissions.can(Principal.membership(me), Permissions.ORG_MANAGE, Scope.department(id)));
  }

  @Transactional(readOnly = true)
  public TeamDetail team(UUID id) {
    var me = CurrentUser.require().membershipId();
    permissions.require(Principal.membership(me), Permissions.MEMBERS_VIEW, Scope.TENANT);
    var t = jdbc.sql("""
            select t.name, t.department_id, d.name, t.lead_membership_id
            from teams t join departments d on d.id = t.department_id where t.id = ?""").param(id)
        .query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class)})
        .optional().orElseThrow(() -> ApiException.notFound("That team doesn't exist."));
    var people = people("exists (select 1 from team_members tm where tm.team_id = ? and tm.membership_id = m.id)", id);
    var finder = work.getIfAvailable();
    var projects = finder == null ? List.<PersonWork.PersonProject>of() : finder.projectsOfUnits(List.of(id), List.of(), me);
    UUID leadId = (UUID) t[3];
    return new TeamDetail(id, (String) t[0], (UUID) t[1], (String) t[2], leadId == null ? null : ref(leadId), people, projects,
        permissions.can(Principal.membership(me), Permissions.ORG_MANAGE, Scope.team(id)));
  }

  private List<People.PersonRef> people(String where, UUID id) {
    return jdbc.sql("""
            select m.id, u.name, p.job_title, p.photo_file_id
            from memberships m join users u on u.id = m.user_id left join employee_profiles p on p.membership_id = m.id
            where m.status = 'active' and m.kind = 'member' and\s""" + where + " order by lower(u.name)")
        .param(id).query((rs, n) -> new People.PersonRef(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class)))
        .list();
  }

  private People.PersonRef ref(UUID membershipId) {
    return jdbc.sql("""
            select m.id, u.name, p.job_title, p.photo_file_id
            from memberships m join users u on u.id = m.user_id left join employee_profiles p on p.membership_id = m.id where m.id = ?""")
        .param(membershipId)
        .query((rs, n) -> new People.PersonRef(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class)))
        .single();
  }

  private void requireTenant(String permission) {
    permissions.require(Principal.membership(CurrentUser.require().membershipId()), permission, Scope.TENANT);
  }

  private static String unitName(@Nullable String name) {
    String clean = name == null ? "" : name.strip();
    if (clean.isEmpty() || clean.length() > 120) throw ApiException.badRequest("invalid_name", "Give it a name of up to 120 characters.");
    return clean;
  }

  private int count(String sql, Object... params) {
    return jdbc.sql(sql).params(params).query(Integer.class).single();
  }
}
