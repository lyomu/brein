package com.companybrain.work;

import com.companybrain.organisation.PersonWork;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Projects and tasks for profiles and department and team pages, limited to what the viewer may open (ADR 0045). */
@Component
@Transactional(readOnly = true)
class WorkForPeople implements PersonWork {
  private final JdbcClient jdbc;
  private final ProjectAccess access;

  WorkForPeople(JdbcClient jdbc, ProjectAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  @Override
  public List<PersonProject> projectsOf(UUID membershipId, UUID viewer) {
    return jdbc.sql("""
            select p.id, p.key, p.name, p.icon, p.color, p.status,
                   case when p.owner_id = :person then 'lead' else 'member' end
            from projects p
            where p.archived_at is null and not p.draft
              and (p.owner_id = :person or exists (select 1 from project_members pm where pm.project_id = p.id and pm.membership_id = :person))
              and\s""" + ProjectAccess.visibleTo() + """
            \sorder by (p.status in ('done', 'cancelled')), lower(p.name)
            limit 100""")
        .params(Map.of("person", membershipId, "me", viewer, "member", access.isMember(viewer)))
        .query((rs, n) -> project(rs)).list();
  }

  @Override
  public List<PersonTask> openTasksOf(UUID membershipId, UUID viewer, int limit) {
    return jdbc.sql("""
            select t.id, p.key || '-' || t.number, t.title, t.status, t.due_date, p.id, p.name
            from tasks t join projects p on p.id = t.project_id
            where t.assignee_type = 'membership' and t.assignee_id = :person
              and t.status not in ('done', 'cancelled') and p.archived_at is null
              and\s""" + ProjectAccess.visibleTo() + """
            \sorder by t.due_date nulls last, t.created_at desc
            limit :limit""")
        .params(Map.of("person", membershipId, "me", viewer, "member", access.isMember(viewer), "limit", limit))
        .query((rs, n) -> new PersonTask(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getObject(5, LocalDate.class), rs.getObject(6, UUID.class), rs.getString(7)))
        .list();
  }

  @Override
  public List<PersonProject> projectsOfUnits(Collection<UUID> teamIds, Collection<UUID> departmentIds, UUID viewer) {
    if (teamIds.isEmpty() && departmentIds.isEmpty()) return List.of();
    return jdbc.sql("""
            select p.id, p.key, p.name, p.icon, p.color, p.status, 'unit'
            from projects p
            where p.archived_at is null and not p.draft
              and (p.department_id = any(:departments)
                or exists (select 1 from resource_grants g where g.resource_type = 'project' and g.resource_id = p.id
                             and g.subject_type = 'team' and g.subject_id = any(:teams)))
              and\s""" + ProjectAccess.visibleTo() + """
            \sorder by (p.status in ('done', 'cancelled')), lower(p.name)
            limit 100""")
        .params(Map.of("teams", teamIds.toArray(UUID[]::new), "departments", departmentIds.toArray(UUID[]::new),
            "me", viewer, "member", access.isMember(viewer)))
        .query((rs, n) -> project(rs)).list();
  }

  private static PersonProject project(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new PersonProject(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
        rs.getString(6), rs.getString(7));
  }
}
