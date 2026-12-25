package com.companybrain.work;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Saved views of a project's tasks: a name and the filters, grouping and view type behind it. A view
 * is its owner's unless shared, when everyone who can open the project sees it. Its owner and the
 * project's editors may change a shared view; only its owner may change a personal one.
 */
@Service
@Transactional
public class TaskViews {
  static final int MAX_PER_PROJECT = 100;
  private static final JsonMapper JSON = JsonMapper.builder().build();

  public record WorkSavedView(UUID id, UUID projectId, String name, Map<String, Object> query, boolean shared, UUID ownerId, String ownerName,
      boolean canEdit, Instant updatedAt) {}

  private final JdbcClient jdbc;
  private final ProjectAccess access;

  TaskViews(JdbcClient jdbc, ProjectAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  private static final String SELECT = """
      select v.id, v.project_id, v.name, v.query::text, v.shared, v.owner_id, u.name, v.updated_at
      from task_saved_views v join memberships m on m.id = v.owner_id join users u on u.id = m.user_id""";

  @Transactional(readOnly = true)
  public List<WorkSavedView> list(UUID projectId) {
    var me = CurrentUser.require().membershipId();
    String level = access.require(projectId, me, ProjectAccess.VIEWER, true);
    return jdbc.sql(SELECT + " where v.project_id = ? and (v.shared or v.owner_id = ?) order by v.position, v.created_at")
        .params(projectId, me).query((rs, n) -> map(rs, me, level)).list();
  }

  public WorkSavedView create(UUID projectId, String name, @Nullable Map<String, Object> query, boolean shared) {
    var me = CurrentUser.require().membershipId();
    String level = access.require(projectId, me, ProjectAccess.VIEWER, true);
    if (shared && rank(level) < rank(ProjectAccess.EDITOR)) throw ApiException.forbidden("Only the project's editors can share a view with everyone.");
    int count = jdbc.sql("select count(*) from task_saved_views where project_id = ?").param(projectId).query(Integer.class).single();
    if (count >= MAX_PER_PROJECT) throw ApiException.conflict("too_many_views", "A project holds up to " + MAX_PER_PROJECT + " saved views.");
    UUID id = UUID.randomUUID();
    double position = jdbc.sql("select coalesce(max(position), 0) + 1 from task_saved_views where project_id = ?").param(projectId).query(Double.class).single();
    jdbc.sql("insert into task_saved_views (id, tenant_id, project_id, owner_id, name, query, shared, position) values (?, ?, ?, ?, ?, cast(? as jsonb), ?, ?)")
        .params(id, TenantContext.require(), projectId, me, cleanName(name), json(query), shared, position).update();
    return load(id, me, level);
  }

  public WorkSavedView update(UUID viewId, @Nullable String name, @Nullable Map<String, Object> query, @Nullable Boolean shared) {
    var me = CurrentUser.require().membershipId();
    var v = editable(viewId, me);
    String level = access.require(v.projectId(), me, ProjectAccess.VIEWER, true);
    if (shared != null && shared != v.shared()) {
      if (!v.ownerId().equals(me)) throw ApiException.forbidden("Only the person who saved a view can share it or make it personal.");
      if (shared && rank(level) < rank(ProjectAccess.EDITOR)) throw ApiException.forbidden("Only the project's editors can share a view with everyone.");
      jdbc.sql("update task_saved_views set shared = ? where id = ?").params(shared, viewId).update();
    }
    if (name != null) jdbc.sql("update task_saved_views set name = ? where id = ?").params(cleanName(name), viewId).update();
    if (query != null) jdbc.sql("update task_saved_views set query = cast(? as jsonb) where id = ?").params(json(query), viewId).update();
    jdbc.sql("update task_saved_views set updated_at = now() where id = ?").param(viewId).update();
    return load(viewId, me, level);
  }

  public void delete(UUID viewId) {
    var me = CurrentUser.require().membershipId();
    editable(viewId, me);
    jdbc.sql("delete from task_saved_views where id = ?").param(viewId).update();
  }

  /** The view, if the person may change it: its owner, or an editor of the project when it is shared. */
  private WorkSavedView editable(UUID viewId, UUID me) {
    var found = jdbc.sql("select project_id, owner_id, shared from task_saved_views where id = ?").param(viewId)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getBoolean(3)}).optional()
        .orElseThrow(() -> ApiException.notFound("That view doesn't exist."));
    UUID project = (UUID) found[0];
    boolean mine = me.equals(found[1]);
    if (access.of(project, me).isEmpty() || (!mine && !(boolean) found[2])) throw ApiException.notFound("That view doesn't exist.");
    String level = access.require(project, me, ProjectAccess.VIEWER, true);
    var v = load(viewId, me, level);
    if (!v.canEdit()) throw ApiException.forbidden("Only the person who saved this view, or the project's editors, can change it.");
    return v;
  }

  private WorkSavedView load(UUID id, UUID me, String level) {
    return jdbc.sql(SELECT + " where v.id = ?").param(id).query((rs, n) -> map(rs, me, level)).single();
  }

  @SuppressWarnings("unchecked")
  private WorkSavedView map(java.sql.ResultSet rs, UUID me, String level) throws java.sql.SQLException {
    UUID owner = rs.getObject(6, UUID.class);
    boolean shared = rs.getBoolean(5);
    boolean canEdit = owner.equals(me) || (shared && rank(level) >= rank(ProjectAccess.EDITOR));
    Map<String, Object> query = JSON.readValue(rs.getString(4), Map.class);
    return new WorkSavedView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), query, shared, owner, rs.getString(7), canEdit,
        rs.getObject(8, OffsetDateTime.class).toInstant());
  }

  private static String cleanName(String name) {
    String n = name == null ? "" : name.strip();
    if (n.isEmpty() || n.length() > 80) throw ApiException.badRequest("bad_name", "Give the view a name under 80 characters.");
    return n;
  }

  private static String json(@Nullable Map<String, Object> query) {
    String text = JSON.writeValueAsString(query == null ? Map.of() : query);
    if (text.length() > 4000) throw ApiException.badRequest("bad_view", "That view has too many settings to save.");
    return text;
  }

  private static int rank(String relation) {
    return com.companybrain.access.PermissionEvaluator.rank(relation);
  }
}
