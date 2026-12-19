package com.companybrain.work;

import com.companybrain.access.PermissionEvaluator;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Projects: create, change, archive and share. Tasks live in {@link Tasks}. */
@Service
@Transactional
public class Projects {
  static final Pattern KEY = Pattern.compile("^[A-Z][A-Z0-9]{1,5}$");
  static final Set<String> STATUSES = Set.of("planned", "active", "paused", "done", "cancelled");
  static final Set<String> WORKSPACE_LEVELS = Set.of("none", "viewer", "commenter", "editor");

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final AuditLog audit;
  private final Outbox outbox;
  private final SearchIndex search;
  private final Idempotency idempotency;

  private final Workflows workflows;

  Projects(JdbcClient jdbc, ProjectAccess access, AuditLog audit, Outbox outbox, SearchIndex search, Idempotency idempotency,
      Workflows workflows) {
    this.workflows = workflows;
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
    this.idempotency = idempotency;
  }

  public record WorkProject(
      UUID id,
      String key,
      String name,
      String description,
      @Schema(allowableValues = {"planned", "active", "paused", "done", "cancelled"}) String status,
      UUID ownerId,
      String ownerName,
      @Nullable UUID departmentId,
      @Schema(allowableValues = {"none", "viewer", "commenter", "editor"}) String workspaceAccess,
      @Nullable LocalDate startDate,
      @Nullable LocalDate targetDate,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String access,
      boolean archived,
      int taskCount,
      int doneCount,
      Instant createdAt,
      Instant updatedAt,
      List<String> labels,
      UUID workflowId) {}

  public record WorkGrant(
      @Schema(allowableValues = {"membership", "team"}) String subjectType,
      UUID subjectId,
      String name,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String relation) {}

  public record WorkGrantRequest(
      @Schema(allowableValues = {"membership", "team"}) String subjectType,
      UUID subjectId,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String relation) {}

  public record WorkProjectSharing(
      @Schema(allowableValues = {"none", "viewer", "commenter", "editor"}) String workspaceAccess,
      List<WorkGrant> grants,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String access) {}

  private static final String COLUMNS = """
      select p.id, p.key, p.name, p.description, p.status, p.owner_id, ou.name, p.department_id, p.workspace_access,
             p.start_date, p.target_date, p.archived_at is not null, p.created_at, p.updated_at,
             %s,
             p.labels, p.workflow_id
      from projects p
      join memberships om on om.id = p.owner_id join users ou on ou.id = om.user_id""";

  /** One project: count its own tasks. */
  private static final String SELECT = COLUMNS.formatted("""
      (select count(*) from tasks t where t.project_id = p.id),
             (select count(*) from tasks t where t.project_id = p.id and t.status_kind = 'completed')""");

  /**
   * Many projects: count every project's tasks in one pass. Counting per project meant two index
   * lookups per row and took about a second for 400 projects over 150,000 tasks; one grouped pass takes
   * about a tenth of that.
   */
  private static final String LIST_SELECT = COLUMNS.formatted("coalesce(tc.n, 0), coalesce(tc.d, 0)")
      + " left join (select project_id, count(*) n, count(*) filter (where status_kind = 'completed') d from tasks group by project_id) tc"
      + " on tc.project_id = p.id";

  @Transactional(readOnly = true)
  public List<WorkProject> list(boolean archived) {
    var me = CurrentUser.require();
    return jdbc.sql(LIST_SELECT + " where " + ProjectAccess.visibleTo() + " and (p.archived_at is not null) = :archived order by lower(p.name)")
        .params(Map.of("me", me.membershipId(), "member", access.isMember(me.membershipId()), "archived", archived))
        .query((rs, n) -> row(rs, me.membershipId())).list();
  }

  @Transactional(readOnly = true)
  public WorkProject get(UUID id) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), ProjectAccess.VIEWER, true);
    return load(id, me.membershipId());
  }

  private WorkProject load(UUID id, UUID me) {
    return jdbc.sql(SELECT + " where p.id = ?").param(id).query((rs, n) -> row(rs, me)).single();
  }

  private WorkProject row(java.sql.ResultSet rs, UUID me) throws java.sql.SQLException {
    UUID id = rs.getObject(1, UUID.class);
    String level = access.of(id, me).map(ProjectAccess.Level::relation).orElse("viewer");
    return new WorkProject(id, rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, UUID.class),
        rs.getString(7), rs.getObject(8, UUID.class), rs.getString(9), rs.getObject(10, LocalDate.class),
        rs.getObject(11, LocalDate.class), level, rs.getBoolean(12), rs.getInt(15), rs.getInt(16),
        rs.getObject(13, OffsetDateTime.class).toInstant(), rs.getObject(14, OffsetDateTime.class).toInstant(),
        rs.getArray(17) == null ? List.of() : List.of((String[]) rs.getArray(17).getArray()), rs.getObject(18, UUID.class));
  }

  /** Makes a project; the creator owns it and it is open to every member to edit unless chosen otherwise. */
  public WorkProject create(String key, String name, @Nullable String description, @Nullable UUID departmentId,
      @Nullable String workspaceAccess, @Nullable LocalDate startDate, @Nullable LocalDate targetDate,
      @Nullable List<String> labels, @Nullable String idempotencyKey) {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Projects are for workspace members.");
    if (!access.isMember(me.membershipId())) throw ApiException.forbidden("Guests can't create projects.");
    String code = key == null ? "" : key.strip().toUpperCase(java.util.Locale.ROOT);
    String title = name == null ? "" : name.strip();
    if (!KEY.matcher(code).matches()) {
      throw ApiException.badRequest("bad_key", "The key is 2 to 6 letters or digits, starting with a letter (for example ENG).");
    }
    if (title.isEmpty() || title.length() > 120) throw ApiException.badRequest("bad_name", "Give the project a name under 120 characters.");
    String level = workspaceAccess == null ? "editor" : workspaceAccess;
    if (!WORKSPACE_LEVELS.contains(level)) throw ApiException.badRequest("bad_access", "Unknown access level.");
    if (startDate != null && targetDate != null && targetDate.isBefore(startDate)) {
      throw ApiException.badRequest("bad_dates", "The target date can't be before the start date.");
    }
    String hash = Idempotency.hash(code, title, description, departmentId, level, startDate, targetDate, labels);
    var earlier = idempotency.existing(idempotencyKey, hash);
    if (earlier.isPresent()) return load(earlier.get(), me.membershipId());
    if (departmentId != null
        && jdbc.sql("select count(*) from departments where id = ?").param(departmentId).query(Integer.class).single() == 0) {
      throw ApiException.notFound("That department doesn't exist.");
    }
    if (jdbc.sql("select count(*) from projects where key = ?").param(code).query(Integer.class).single() > 0) {
      throw ApiException.conflict("key_taken", "Another project already uses the key " + code + ".");
    }
    UUID org = jdbc.sql("select id from organisations order by is_default desc, created_at limit 1").query(UUID.class).single();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into projects (id, tenant_id, organisation_id, department_id, key, name, description, owner_id,
                                  workspace_access, start_date, target_date, created_by, labels, workflow_id)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), org, departmentId, code, title, description == null ? "" : description.strip(),
            me.membershipId(), level, startDate, targetDate, me.membershipId(), cleanLabels(labels).toArray(new String[0]), workflows.workflowFor(departmentId)).update();
    grantOwner(id, me.membershipId());
    idempotency.remember(idempotencyKey, hash, id);
    audit.record("work.project_created", "project", id, Map.of("key", code, "name", title));
    search.refreshProject(id);
    outbox.publish("work.project_changed", Map.of("projectId", id));
    return load(id, me.membershipId());
  }

  /** Changes a project's details. Only its owners may. */
  public WorkProject update(UUID id, @Nullable String name, @Nullable String description, @Nullable String status,
      @Nullable UUID departmentId, boolean clearDepartment, @Nullable LocalDate startDate, @Nullable LocalDate targetDate,
      @Nullable UUID ownerId, @Nullable List<String> labels) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), ProjectAccess.OWNER, false);
    if (labels != null) jdbc.sql("update projects set labels = ? where id = ?").params(cleanLabels(labels).toArray(new String[0]), id).update();
    if (name != null) {
      String t = name.strip();
      if (t.isEmpty() || t.length() > 120) throw ApiException.badRequest("bad_name", "Give the project a name under 120 characters.");
      jdbc.sql("update projects set name = ? where id = ?").params(t, id).update();
    }
    if (description != null) {
      if (description.length() > 5000) throw ApiException.badRequest("bad_description", "Keep the description under 5,000 characters.");
      jdbc.sql("update projects set description = ? where id = ?").params(description.strip(), id).update();
    }
    if (status != null) {
      if (!STATUSES.contains(status)) throw ApiException.badRequest("bad_status", "Unknown project status.");
      jdbc.sql("update projects set status = ? where id = ?").params(status, id).update();
    }
    if (clearDepartment) jdbc.sql("update projects set department_id = null where id = ?").param(id).update();
    else if (departmentId != null) {
      if (jdbc.sql("select count(*) from departments where id = ?").param(departmentId).query(Integer.class).single() == 0) {
        throw ApiException.notFound("That department doesn't exist.");
      }
      jdbc.sql("update projects set department_id = ? where id = ?").params(departmentId, id).update();
    }
    if (startDate != null) jdbc.sql("update projects set start_date = ? where id = ?").params(startDate, id).update();
    if (targetDate != null) jdbc.sql("update projects set target_date = ? where id = ?").params(targetDate, id).update();
    if (clearDepartment || departmentId != null) {
      UUID dept = jdbc.sql("select department_id from projects where id = ?").param(id).query(UUID.class).optional().orElse(null);
      workflows.remapProject(id, workflows.workflowFor(dept));
    }
    var now = load(id, me.membershipId());
    if (now.startDate() != null && now.targetDate() != null && now.targetDate().isBefore(now.startDate())) {
      throw ApiException.badRequest("bad_dates", "The target date can't be before the start date.");
    }
    if (ownerId != null && !ownerId.equals(now.ownerId())) {
      if (jdbc.sql("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'").param(ownerId)
          .query(Integer.class).single() == 0) {
        throw ApiException.notFound("That person isn't an active member here.");
      }
      jdbc.sql("update projects set owner_id = ? where id = ?").params(ownerId, id).update();
      grantOwner(id, ownerId);
    }
    jdbc.sql("update projects set updated_at = now() where id = ?").param(id).update();
    audit.record("work.project_updated", "project", id, Map.of());
    search.refreshProject(id);
    outbox.publish("work.project_changed", Map.of("projectId", id));
    return load(id, me.membershipId());
  }

  private static List<String> cleanLabels(@Nullable List<String> labels) {
    if (labels == null) return List.of();
    var out = new java.util.ArrayList<String>();
    for (String l : labels) {
      String t = l == null ? "" : l.strip();
      if (t.isEmpty()) continue;
      if (t.length() > 40) throw ApiException.badRequest("bad_label", "A tag is at most 40 characters.");
      if (!out.contains(t)) out.add(t);
    }
    if (out.size() > 20) throw ApiException.badRequest("too_many_labels", "A project can have up to 20 tags.");
    return out;
  }

  public void archive(UUID id, boolean archived) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), ProjectAccess.OWNER, true);
    jdbc.sql("update projects set archived_at = ?, updated_at = now() where id = ?")
        .params(archived ? OffsetDateTime.now() : null, id).update();
    audit.record(archived ? "work.project_archived" : "work.project_restored", "project", id, Map.of());
    search.refreshProject(id);
    outbox.publish("work.project_changed", Map.of("projectId", id));
  }

  // ---- Sharing ----------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public WorkProjectSharing sharing(UUID id) {
    var me = CurrentUser.require();
    String mine = access.require(id, me.membershipId(), ProjectAccess.VIEWER, true);
    String workspace = jdbc.sql("select workspace_access from projects where id = ?").param(id).query(String.class).single();
    return new WorkProjectSharing(workspace, grants(id), mine);
  }

  private List<WorkGrant> grants(UUID id) {
    return jdbc.sql("""
            select g.subject_type, g.subject_id, coalesce(u.name, t.name, 'Removed'), g.relation
            from resource_grants g
            left join memberships m on g.subject_type = 'membership' and m.id = g.subject_id
            left join users u on u.id = m.user_id
            left join teams t on g.subject_type = 'team' and t.id = g.subject_id
            where g.resource_type = 'project' and g.resource_id = ?
            order by case g.relation when 'owner' then 0 when 'editor' then 1 when 'commenter' then 2 else 3 end,
                     g.subject_type, lower(coalesce(u.name, t.name))""")
        .param(id).query((rs, n) -> new WorkGrant(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4))).list();
  }

  /** Replaces who has access. Only owners can; at least one active person must stay an owner. */
  public WorkProjectSharing share(UUID id, String workspaceAccess, List<WorkGrantRequest> wanted) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), ProjectAccess.OWNER, false);
    if (!WORKSPACE_LEVELS.contains(workspaceAccess)) throw ApiException.badRequest("bad_access", "Unknown access level.");
    var seen = new HashSet<String>();
    boolean anOwner = false;
    for (var g : wanted) {
      if (g.subjectId() == null || !Set.of("membership", "team").contains(g.subjectType())
          || !PermissionEvaluator.RELATIONS.contains(g.relation())) {
        throw ApiException.badRequest("bad_grant", "Each person or team needs a valid access level.");
      }
      if (!seen.add(g.subjectType() + ":" + g.subjectId())) throw ApiException.badRequest("duplicate_grant", "Someone is listed twice.");
      boolean exists = "membership".equals(g.subjectType())
          ? jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(g.subjectId()).query(Integer.class).single() > 0
          : jdbc.sql("select count(*) from teams where id = ?").param(g.subjectId()).query(Integer.class).single() > 0;
      if (!exists) throw ApiException.badRequest("unknown_subject", "That person or team isn't in this workspace.");
      if ("membership".equals(g.subjectType()) && ProjectAccess.OWNER.equals(g.relation())) anOwner = true;
    }
    if (!anOwner) throw ApiException.badRequest("needs_owner", "Keep at least one person as an owner.");
    jdbc.sql("update projects set workspace_access = ?, updated_at = now() where id = ?").params(workspaceAccess, id).update();
    jdbc.sql("delete from resource_grants where resource_type = 'project' and resource_id = ?").param(id).update();
    for (var g : wanted) {
      jdbc.sql("""
              insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
              values (?, ?, ?, ?, ?, 'project', ?)""")
          .params(UUID.randomUUID(), TenantContext.require(), g.subjectType(), g.subjectId(), g.relation(), id).update();
    }
    audit.record("work.project_shared", "project", id, Map.of("workspaceAccess", workspaceAccess, "grants", wanted.size()));
    search.refreshProject(id);
    outbox.publish("work.project_changed", Map.of("projectId", id));
    return sharing(id);
  }

  private void grantOwner(UUID projectId, UUID membershipId) {
    jdbc.sql("""
            insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
            values (?, ?, 'membership', ?, 'owner', 'project', ?)
            on conflict (subject_type, subject_id, resource_type, resource_id) do update set relation = 'owner'""")
        .params(UUID.randomUUID(), TenantContext.require(), membershipId, projectId).update();
  }
}
