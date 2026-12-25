package com.companybrain.work;

import com.companybrain.shared.SupportContext;
import com.companybrain.access.PermissionEvaluator;
import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Who may do what in a project. A person's level is the best of: the project's workspace level (if
 * they're a member, not a guest) and any grant to them or a team they're in. Levels, lowest first:
 * viewer, commenter, editor, owner. Tasks inherit the project's level. Workspace owners and admins
 * get no automatic access to private projects.
 */
@Component
class ProjectAccess {
  static final String RESOURCE = "project";
  static final String VIEWER = "viewer";
  static final String COMMENTER = "commenter";
  static final String EDITOR = "editor";
  static final String OWNER = "owner";

  private final JdbcClient jdbc;
  private final PermissionService permissions;

  ProjectAccess(JdbcClient jdbc, PermissionService permissions) {
    this.jdbc = jdbc;
    this.permissions = permissions;
  }

  boolean isMember(UUID membershipId) {
    return permissions.tenantPermissions(Principal.membership(membershipId)).contains(Permissions.MEMBERS_VIEW);
  }

  record Level(String relation, boolean archived) {}

  /** The person's level on the project, or empty when they can't see it (or it doesn't exist). */
  Optional<Level> of(UUID projectId, UUID membershipId) {
    record Row(String workspace, boolean archived, boolean draft, UUID creator) {}
    var project = jdbc.sql("select workspace_access, archived_at is not null, draft, created_by from projects where id = ?")
        .param(projectId).query((rs, n) -> new Row(rs.getString(1), rs.getBoolean(2), rs.getBoolean(3), rs.getObject(4, UUID.class))).optional();
    if (project.isEmpty()) return Optional.empty();
    // A draft is its creator's alone until it is published (ADR 0016 update, December 2026).
    if (project.get().draft()) return project.get().creator().equals(membershipId) ? Optional.of(new Level(OWNER, false)) : Optional.empty();
    var held = new ArrayList<String>(jdbc.sql("""
            select g.relation from resource_grants g
            where g.resource_type = 'project' and g.resource_id = :project
              and ((g.subject_type = 'membership' and g.subject_id = :me)
                or (g.subject_type = 'team' and g.subject_id in
                    (select team_id from team_members where membership_id = :me)))""")
        .params(Map.of("project", projectId, "me", membershipId)).query(String.class).list());
    if (!"none".equals(project.get().workspace()) && isMember(membershipId)) held.add(project.get().workspace());
    // A support session is read-only, whatever the project's workspace level (ADR 0041 decision 30).
    if (SupportContext.is(membershipId)) held.replaceAll(r -> VIEWER);
    return held.stream().max(Comparator.comparingInt(PermissionEvaluator::rank)).map(r -> new Level(r, project.get().archived()));
  }

  /** What someone could do with the project and the rule that decides it, never its content (ADR 0041 decision 34). */
  record Explained(boolean allowed, String level, String rule) {}

  Explained explain(UUID id, UUID membershipId) {
    record Row(String workspace, boolean archived, boolean draft, UUID creator) {}
    var found = jdbc.sql("select workspace_access, archived_at is not null, draft, created_by from projects where id = ?")
        .param(id).query((r, n) -> new Row(r.getString(1), r.getBoolean(2), r.getBoolean(3), r.getObject(4, UUID.class))).optional();
    if (found.isEmpty()) return new Explained(false, null, "There's no project at that link.");
    var rs = found.get();
    if (rs.draft()) {
      return rs.creator().equals(membershipId) ? new Explained(true, OWNER, "It's their draft.")
          : new Explained(false, null, "It's a draft, and only the person writing it sees it.");
    }
    record Held(String relation, String why) {}
    var held = new ArrayList<Held>();
    jdbc.sql("""
            select g.relation, g.subject_type from resource_grants g
            where g.resource_type = 'project' and g.resource_id = :id
              and ((g.subject_type = 'membership' and g.subject_id = :me)
                or (g.subject_type = 'team' and g.subject_id in
                    (select team_id from team_members where membership_id = :me)))""")
        .params(Map.of("id", id, "me", membershipId))
        .query((r, n) -> new Held(r.getString(1), "team".equals(r.getString(2)) ? "It's shared with a team they're in" : "It's shared with them directly"))
        .list().forEach(held::add);
    boolean member = isMember(membershipId);
    if (!"none".equals(rs.workspace()) && member) held.add(new Held(rs.workspace(), "Everyone in the workspace has access"));
    var best = held.stream().max(Comparator.comparingInt(h -> PermissionEvaluator.rank(h.relation())));
    String archived = rs.archived() ? " It's archived." : "";
    if (best.isPresent()) return new Explained(true, best.get().relation(), best.get().why() + " as " + best.get().relation() + "." + archived);
    if (!member && !"none".equals(rs.workspace())) {
      return new Explained(false, null, "They're a guest, and guests only see what's shared with them. This isn't." + archived);
    }
    return new Explained(false, null, "It's private, and not shared with them or any team they're in." + archived);
  }

  /**
   * The person's level, if it is at least `needed`. A project they can't see is "not found"; one
   * they can see but not change is "forbidden". Changes to an archived project are refused.
   */
  String require(UUID projectId, UUID membershipId, String needed, boolean allowArchived) {
    var level = of(projectId, membershipId).orElseThrow(() -> ApiException.notFound("That project doesn't exist."));
    if (PermissionEvaluator.rank(level.relation()) < PermissionEvaluator.rank(needed)) {
      throw ApiException.forbidden(switch (needed) {
        case COMMENTER -> "You can view this project but not comment on it.";
        case EDITOR -> "You can view this project but not change it.";
        default -> "Only the project's owners can do that.";
      });
    }
    if (level.archived() && !allowArchived && PermissionEvaluator.rank(needed) > PermissionEvaluator.rank(VIEWER)) {
      throw ApiException.conflict("project_archived", "This project is archived. Restore it to make changes.");
    }
    return level.relation();
  }

  /** SQL condition (on alias p) that the person can see the project; binds :me and :member. */
  static String visibleTo() {
    return """
        ((not p.draft or p.created_by = :me) and ((p.workspace_access <> 'none' and :member)
          or exists (select 1 from resource_grants g
                     where g.resource_type = 'project' and g.resource_id = p.id
                       and ((g.subject_type = 'membership' and g.subject_id = :me)
                         or (g.subject_type = 'team' and g.subject_id in
                             (select team_id from team_members where membership_id = :me))))))""";
  }
}
