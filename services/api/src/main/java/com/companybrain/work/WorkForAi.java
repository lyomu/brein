package com.companybrain.work;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What AI actions on work need to know (ADR 0054): whether the signed-in person could make a change
 * by hand, who owns the project a change touches, and names for the approval card. Uses the same
 * project access rules as the screens.
 */
@Service
@Transactional(readOnly = true)
public class WorkForAi {
  /** A project the person can open, for the AI to pick from. */
  public record ProjectChoice(UUID id, String key, String name) {}

  private final JdbcClient jdbc;
  private final ProjectAccess access;

  WorkForAi(JdbcClient jdbc, ProjectAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  /** Refuses unless the signed-in person could add a task to the project by hand. */
  public void requireCanCreateTask(UUID projectId) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.EDITOR, false);
  }

  /** Refuses unless the signed-in person could comment on the task by hand. */
  public void requireCanComment(UUID taskId) {
    access.require(projectOf(taskId), CurrentUser.require().membershipId(), ProjectAccess.COMMENTER, false);
  }

  /** Whether this person can open the project at all. */
  public boolean canOpen(UUID projectId, UUID membershipId) {
    return access.of(projectId, membershipId).isPresent();
  }

  public UUID projectOf(UUID taskId) {
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }

  /** The project's owners: people given the owner level directly or through a team. */
  public List<UUID> projectOwners(UUID projectId) {
    return jdbc.sql("""
            select distinct m.id from resource_grants g
            join memberships m on (g.subject_type = 'membership' and m.id = g.subject_id)
              or (g.subject_type = 'team' and m.id in (select membership_id from team_members where team_id = g.subject_id))
            where g.resource_type = 'project' and g.resource_id = ? and g.relation = 'owner' and m.status = 'active'
            order by m.id""").param(projectId).query(UUID.class).list();
  }

  /** "Launch (LCH)", or empty if the person can't open it. */
  public Optional<String> projectLabel(UUID projectId) {
    if (!canOpen(projectId, CurrentUser.require().membershipId())) return Optional.empty();
    return jdbc.sql("select name || ' (' || key || ')' from projects where id = ?").param(projectId).query(String.class).optional();
  }

  /** "LCH-4 Draft the launch email", or empty if the person can't open it. */
  public Optional<String> taskLabel(UUID taskId) {
    var project = jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional();
    if (project.isEmpty() || !canOpen(project.get(), CurrentUser.require().membershipId())) return Optional.empty();
    return jdbc.sql("select p.key || '-' || t.number || ' ' || t.title from tasks t join projects p on p.id = t.project_id where t.id = ?")
        .param(taskId).query(String.class).optional();
  }

  /** A task by the key people see, such as LCH-4: empty when it doesn't exist or the person can't open it. */
  public Optional<UUID> taskByKey(String key) {
    var parts = java.util.regex.Pattern.compile("([A-Za-z][A-Za-z0-9]*)-(\\d{1,9})").matcher(key == null ? "" : key.strip());
    if (!parts.matches()) return Optional.empty();
    UUID me = CurrentUser.require().membershipId();
    return jdbc.sql("select t.id, t.project_id from tasks t join projects p on p.id = t.project_id where p.key = ? and t.number = ?")
        .params(parts.group(1).toUpperCase(java.util.Locale.ROOT), Integer.parseInt(parts.group(2)))
        .query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).optional()
        .filter(r -> canOpen(r[1], me)).map(r -> r[0]);
  }

  /** Whether the signed-in person could add a task to the project by hand. */
  public boolean canCreateTask(UUID projectId) {
    try {
      requireCanCreateTask(projectId);
      return true;
    } catch (ApiException e) {
      return false;
    }
  }

  /** Whether the signed-in person could comment on the task by hand. */
  public boolean canComment(UUID taskId) {
    try {
      requireCanComment(taskId);
      return true;
    } catch (ApiException e) {
      return false;
    }
  }

  /** Projects the person can open whose name or key contains every word, at most 10. */
  public List<ProjectChoice> findProjects(String words) {
    var me = CurrentUser.require().membershipId();
    var sql = new StringBuilder("select p.id, p.key, p.name from projects p where not p.draft and p.archived_at is null and " + ProjectAccess.visibleTo());
    var params = new java.util.HashMap<String, Object>(Map.of("me", me, "member", access.isMember(me)));
    var parts = words == null ? new String[0] : words.toLowerCase(java.util.Locale.ROOT).strip().split("\\s+");
    for (int i = 0; i < Math.min(parts.length, 6); i++) {
      if (parts[i].isBlank()) continue;
      sql.append(" and strpos(lower(p.name || ' ' || p.key), :w").append(i).append(") > 0");
      params.put("w" + i, parts[i]);
    }
    return jdbc.sql(sql + " order by lower(p.name) limit 10").params(params)
        .query((rs, n) -> new ProjectChoice(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list();
  }
}
