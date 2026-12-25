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
  /** Icons a project can wear: Material Symbols names the web app ships. */
  static final Set<String> ICONS = Set.of("deployed_code", "rocket_launch", "savings", "payments", "cloud", "shield", "account_balance",
      "public", "hub", "bolt", "build", "campaign", "school", "favorite", "inventory_2", "storefront", "insights", "groups",
      "support_agent", "code", "database", "flag", "lightbulb", "calendar_month");
  static final Set<String> COLORS = Set.of("gray", "red", "orange", "yellow", "green", "blue", "purple", "pink");
  static final String UNTITLED = "Untitled project";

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
      UUID workflowId,
      @Schema(description = "0 none, 1 low, 2 medium, 3 high, 4 urgent (as on tasks)") int priority,
      @Nullable String icon,
      @Nullable @Schema(allowableValues = {"gray", "red", "orange", "yellow", "green", "blue", "purple", "pink"}) String color,
      String summary,
      boolean draft,
      List<ProjectMember> members,
      List<ProjectGoal> goals,
      @Nullable ProjectMilestoneNow currentMilestone,
      @Nullable ProjectHealthNow health,
      List<ProjectProgressPoint> progressSeries) {

    WorkProject with(List<ProjectMember> m, List<ProjectGoal> g, @Nullable ProjectMilestoneNow milestone, @Nullable ProjectHealthNow h,
        List<ProjectProgressPoint> series) {
      return new WorkProject(id, key, name, description, status, ownerId, ownerName, departmentId, workspaceAccess, startDate, targetDate,
          access, archived, taskCount, doneCount, createdAt, updatedAt, labels, workflowId, priority, icon, color, summary, draft, m, g,
          milestone, h, series);
    }
  }

  /** Someone listed on the project. Being listed always means being able to open it. */
  public record ProjectMember(UUID id, String name) {}

  /** A goal the project serves, shown as its initiative. */
  public record ProjectGoal(UUID id, String title) {}

  /** The first open milestone: what the project is working towards now. */
  public record ProjectMilestoneNow(UUID id, String name, @Nullable LocalDate dueDate) {}

  /** The latest project update's health and when it was posted. */
  public record ProjectHealthNow(@Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health, Instant reportedAt) {}

  /** Tasks in scope and completed by the end of a week, for the list's sparkline. */
  public record ProjectProgressPoint(LocalDate week, int scope, int completed) {}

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
             p.labels, p.workflow_id, p.priority, p.icon, p.color, p.summary, p.draft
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
    return enrich(jdbc.sql(LIST_SELECT + " where not p.draft and " + ProjectAccess.visibleTo()
            + " and (p.archived_at is not null) = :archived order by lower(p.name)")
        .params(Map.of("me", me.membershipId(), "member", access.isMember(me.membershipId()), "archived", archived))
        .query((rs, n) -> row(rs, me.membershipId())).list());
  }

  /** The person's own drafts, newest first. Nobody else sees them. */
  @Transactional(readOnly = true)
  public List<WorkProject> drafts() {
    var me = CurrentUser.require();
    return enrich(jdbc.sql(LIST_SELECT + " where p.draft and p.created_by = :me order by p.updated_at desc")
        .param("me", me.membershipId()).query((rs, n) -> row(rs, me.membershipId())).list());
  }

  @Transactional(readOnly = true)
  public WorkProject get(UUID id) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), ProjectAccess.VIEWER, true);
    return load(id, me.membershipId());
  }

  private WorkProject load(UUID id, UUID me) {
    return enrich(List.of(jdbc.sql(SELECT + " where p.id = ?").param(id).query((rs, n) -> row(rs, me)).single())).get(0);
  }

  private WorkProject row(java.sql.ResultSet rs, UUID me) throws java.sql.SQLException {
    UUID id = rs.getObject(1, UUID.class);
    String level = access.of(id, me).map(ProjectAccess.Level::relation).orElse("viewer");
    return new WorkProject(id, rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, UUID.class),
        rs.getString(7), rs.getObject(8, UUID.class), rs.getString(9), rs.getObject(10, LocalDate.class),
        rs.getObject(11, LocalDate.class), level, rs.getBoolean(12), rs.getInt(15), rs.getInt(16),
        rs.getObject(13, OffsetDateTime.class).toInstant(), rs.getObject(14, OffsetDateTime.class).toInstant(),
        rs.getArray(17) == null ? List.of() : List.of((String[]) rs.getArray(17).getArray()), rs.getObject(18, UUID.class),
        rs.getInt(19), rs.getString(20), rs.getString(21), rs.getString(22), rs.getBoolean(23), List.of(), List.of(), null, null, List.of());
  }

  /**
   * Adds what the projects list and page show beside a project: members, goals, the current milestone, the latest
   * health and eight weeks of progress. One query per kind for all the projects at once, never one per project.
   */
  private List<WorkProject> enrich(List<WorkProject> found) {
    if (found.isEmpty()) return found;
    var ids = found.stream().map(WorkProject::id).toList();
    var members = new java.util.HashMap<UUID, List<ProjectMember>>();
    jdbc.sql("""
            select pm.project_id, pm.membership_id, u.name from project_members pm
            join memberships m on m.id = pm.membership_id join users u on u.id = m.user_id
            where pm.project_id in (:ids) order by pm.added_at""").param("ids", ids)
        .query((rs, n) -> members.computeIfAbsent(rs.getObject(1, UUID.class), k -> new java.util.ArrayList<>())
            .add(new ProjectMember(rs.getObject(2, UUID.class), rs.getString(3)))).list();
    var goals = new java.util.HashMap<UUID, List<ProjectGoal>>();
    jdbc.sql("""
            select pg.project_id, g.id, g.title from project_goals pg join goals g on g.id = pg.goal_id
            where pg.project_id in (:ids) and g.archived_at is null order by lower(g.title)""").param("ids", ids)
        .query((rs, n) -> goals.computeIfAbsent(rs.getObject(1, UUID.class), k -> new java.util.ArrayList<>())
            .add(new ProjectGoal(rs.getObject(2, UUID.class), rs.getString(3)))).list();
    var milestones = new java.util.HashMap<UUID, ProjectMilestoneNow>();
    jdbc.sql("""
            select distinct on (project_id) project_id, id, name, due_date from milestones
            where project_id in (:ids) and status = 'open' order by project_id, (due_date is null), due_date, position""").param("ids", ids)
        .query((rs, n) -> milestones.put(rs.getObject(1, UUID.class),
            new ProjectMilestoneNow(rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, LocalDate.class)))).list();
    var health = new java.util.HashMap<UUID, ProjectHealthNow>();
    jdbc.sql("""
            select distinct on (project_id) project_id, health, created_at from project_status_reports
            where project_id in (:ids) order by project_id, created_at desc""").param("ids", ids)
        .query((rs, n) -> health.put(rs.getObject(1, UUID.class),
            new ProjectHealthNow(rs.getString(2), rs.getObject(3, OffsetDateTime.class).toInstant()))).list();
    // Eight week-ends, the last one being the end of this week, so the newest point includes today.
    var series = new java.util.HashMap<UUID, java.util.ArrayList<ProjectProgressPoint>>();
    jdbc.sql("""
            select t.project_id, w.edge::date,
                   count(*) filter (where t.created_at < w.edge),
                   count(*) filter (where t.status_kind = 'completed' and t.completed_at < w.edge)
            from tasks t
            cross join (select date_trunc('week', now()) + make_interval(weeks => i - 6) as edge from generate_series(0, 7) i) w
            where t.project_id in (:ids)
            group by t.project_id, w.edge order by t.project_id, w.edge""").param("ids", ids)
        .query((rs, n) -> series.computeIfAbsent(rs.getObject(1, UUID.class), k -> new java.util.ArrayList<>())
            .add(new ProjectProgressPoint(rs.getObject(2, LocalDate.class), rs.getInt(3), rs.getInt(4)))).list();
    return found.stream().map(p -> p.with(members.getOrDefault(p.id(), List.of()), goals.getOrDefault(p.id(), List.of()),
        milestones.get(p.id()), health.get(p.id()), series.containsKey(p.id()) ? List.copyOf(series.get(p.id())) : List.of())).toList();
  }

  /** What a new project can carry beyond the basics (ADR 0016 update, December 2026). */
  public record ProjectExtras(@Nullable Integer priority, @Nullable String icon, @Nullable String color, @Nullable String summary,
      boolean draft, @Nullable List<UUID> memberIds, @Nullable List<UUID> goalIds) {
    static final ProjectExtras NONE = new ProjectExtras(null, null, null, null, false, null, null);
  }

  /** Makes a project; the creator owns it and it is open to every member to edit unless chosen otherwise. */
  public WorkProject create(String key, String name, @Nullable String description, @Nullable UUID departmentId,
      @Nullable String workspaceAccess, @Nullable LocalDate startDate, @Nullable LocalDate targetDate,
      @Nullable List<String> labels, @Nullable String idempotencyKey) {
    return create(key, name, description, departmentId, workspaceAccess, startDate, targetDate, labels, ProjectExtras.NONE, idempotencyKey);
  }

  /**
   * Makes a project, or a draft of one. A draft needs neither a name nor a key yet (it gets "Untitled project" and a
   * stand-in key), is seen by its creator alone, and becomes a project when published.
   */
  public WorkProject create(String key, String name, @Nullable String description, @Nullable UUID departmentId,
      @Nullable String workspaceAccess, @Nullable LocalDate startDate, @Nullable LocalDate targetDate,
      @Nullable List<String> labels, ProjectExtras extras, @Nullable String idempotencyKey) {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Projects are for workspace members.");
    if (!access.isMember(me.membershipId())) throw ApiException.forbidden("Guests can't create projects.");
    String code = key == null ? "" : key.strip().toUpperCase(java.util.Locale.ROOT);
    String title = name == null ? "" : name.strip();
    if (extras.draft()) {
      if (title.isEmpty()) title = UNTITLED;
      if (code.isEmpty()) code = standInKey();
    }
    int priority = checkPriority(extras.priority());
    String icon = checkIcon(extras.icon());
    String color = checkColor(extras.color());
    String summary = checkSummary(extras.summary());
    if (!KEY.matcher(code).matches()) {
      throw ApiException.badRequest("bad_key", "The key is 2 to 6 letters or digits, starting with a letter (for example ENG).");
    }
    if (title.isEmpty() || title.length() > 120) throw ApiException.badRequest("bad_name", "Give the project a name under 120 characters.");
    String level = workspaceAccess == null ? "editor" : workspaceAccess;
    if (!WORKSPACE_LEVELS.contains(level)) throw ApiException.badRequest("bad_access", "Unknown access level.");
    if (startDate != null && targetDate != null && targetDate.isBefore(startDate)) {
      throw ApiException.badRequest("bad_dates", "The target date can't be before the start date.");
    }
    String hash = Idempotency.hash(code, title, description, departmentId, level, startDate, targetDate, labels, extras);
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
                                  workspace_access, start_date, target_date, created_by, labels, workflow_id,
                                  priority, icon, color, summary, draft)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), org, departmentId, code, title, description == null ? "" : description.strip(),
            me.membershipId(), level, startDate, targetDate, me.membershipId(), cleanLabels(labels).toArray(new String[0]), workflows.workflowFor(departmentId),
            priority, icon, color, summary, extras.draft()).update();
    grantOwner(id, me.membershipId());
    if (extras.memberIds() != null) setMembers(id, extras.memberIds(), me.membershipId(), !extras.draft());
    if (extras.goalIds() != null) setGoals(id, extras.goalIds(), me.membershipId());
    idempotency.remember(idempotencyKey, hash, id);
    if (extras.draft()) {
      audit.record("work.project_drafted", "project", id, Map.of("name", title));
    } else {
      audit.record("work.project_created", "project", id, Map.of("key", code, "name", title));
      search.refreshProject(id);
      outbox.publish("work.project_changed", Map.of("projectId", id));
    }
    return load(id, me.membershipId());
  }

  /** Changes a project's details. Only its owners may. */
  public WorkProject update(UUID id, @Nullable String name, @Nullable String description, @Nullable String status,
      @Nullable UUID departmentId, boolean clearDepartment, @Nullable LocalDate startDate, @Nullable LocalDate targetDate,
      @Nullable UUID ownerId, @Nullable List<String> labels) {
    return update(id, name, description, status, departmentId, clearDepartment, startDate, targetDate, ownerId, labels,
        new ProjectChanges(null, null, null, null, null, null, null, null, false, false));
  }

  /** The newer details a change can carry. `draft` false publishes a draft; a published project can't go back to draft. */
  public record ProjectChanges(@Nullable String key, @Nullable Integer priority, @Nullable String icon, @Nullable String color,
      @Nullable String summary, @Nullable Boolean draft, @Nullable List<UUID> memberIds, @Nullable List<UUID> goalIds,
      boolean clearStartDate, boolean clearTargetDate) {}

  public WorkProject update(UUID id, @Nullable String name, @Nullable String description, @Nullable String status,
      @Nullable UUID departmentId, boolean clearDepartment, @Nullable LocalDate startDate, @Nullable LocalDate targetDate,
      @Nullable UUID ownerId, @Nullable List<String> labels, ProjectChanges more) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), ProjectAccess.OWNER, false);
    var before = load(id, me.membershipId());
    var changes = new java.util.ArrayList<Map<String, Object>>();
    if (more.key() != null) {
      if (!before.draft()) throw ApiException.badRequest("key_fixed", "A project's key can't change once it is published; its tasks are numbered with it.");
      String code = more.key().strip().toUpperCase(java.util.Locale.ROOT);
      if (!KEY.matcher(code).matches()) {
        throw ApiException.badRequest("bad_key", "The key is 2 to 6 letters or digits, starting with a letter (for example ENG).");
      }
      if (jdbc.sql("select count(*) from projects where key = ? and id <> ?").params(code, id).query(Integer.class).single() > 0) {
        throw ApiException.conflict("key_taken", "Another project already uses the key " + code + ".");
      }
      jdbc.sql("update projects set key = ? where id = ?").params(code, id).update();
    }
    if (more.priority() != null) {
      int pr = checkPriority(more.priority());
      if (pr != before.priority()) changes.add(change("priority", before.priority(), pr));
      jdbc.sql("update projects set priority = ? where id = ?").params(pr, id).update();
    }
    if (more.icon() != null) jdbc.sql("update projects set icon = ? where id = ?").params(checkIcon(more.icon().isBlank() ? null : more.icon()), id).update();
    if (more.color() != null) jdbc.sql("update projects set color = ? where id = ?").params(checkColor(more.color().isBlank() ? null : more.color()), id).update();
    if (more.summary() != null) {
      String sm = checkSummary(more.summary());
      if (!sm.equals(before.summary())) changes.add(change("summary", before.summary(), sm));
      jdbc.sql("update projects set summary = ? where id = ?").params(sm, id).update();
    }
    if (more.clearStartDate()) jdbc.sql("update projects set start_date = null where id = ?").param(id).update();
    if (more.clearTargetDate()) jdbc.sql("update projects set target_date = null where id = ?").param(id).update();
    if (more.memberIds() != null) setMembers(id, more.memberIds(), me.membershipId(), !before.draft());
    if (more.goalIds() != null) setGoals(id, more.goalIds(), me.membershipId());
    if (name != null && !name.strip().equals(before.name())) changes.add(change("name", before.name(), name.strip()));
    if (status != null && !status.equals(before.status())) changes.add(change("status", before.status(), status));
    if (startDate != null && !startDate.equals(before.startDate())) changes.add(change("start date", before.startDate(), startDate));
    if (targetDate != null && !targetDate.equals(before.targetDate())) changes.add(change("target date", before.targetDate(), targetDate));
    if (more.clearStartDate() && before.startDate() != null) changes.add(change("start date", before.startDate(), null));
    if (more.clearTargetDate() && before.targetDate() != null) changes.add(change("target date", before.targetDate(), null));
    if (description != null && !description.strip().equals(before.description())) changes.add(change("description", null, null));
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
      String lead = jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(ownerId)
          .query(String.class).single();
      changes.add(change("lead", before.ownerName(), lead));
    }
    jdbc.sql("update projects set updated_at = now() where id = ?").param(id).update();
    boolean publishing = before.draft() && Boolean.FALSE.equals(more.draft());
    if (publishing) {
      var draft = load(id, me.membershipId());
      if (UNTITLED.equals(draft.name())) throw ApiException.badRequest("bad_name", "Name the project before you create it.");
      jdbc.sql("update projects set draft = false, created_at = now() where id = ?").param(id).update();
      // Members listed while it was a draft get their view of it now that others can see it.
      for (var m : draft.members()) grantViewer(id, m.id());
      audit.record("work.project_created", "project", id, Map.of("key", draft.key(), "name", draft.name()));
    } else if (!before.draft()) {
      audit.record("work.project_updated", "project", id, Map.of("changes", changes));
    }
    if (!before.draft() || publishing) {
      search.refreshProject(id);
      outbox.publish("work.project_changed", Map.of("projectId", id));
    }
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

  /** Throws away one of the person's own drafts, with any milestones it was given. A draft that has tasks must be published or kept. */
  public void discardDraft(UUID id) {
    var me = CurrentUser.require();
    boolean mine = jdbc.sql("select count(*) from projects where id = ? and draft and created_by = ?")
        .params(id, me.membershipId()).query(Integer.class).single() > 0;
    if (!mine) throw ApiException.notFound("No such draft.");
    if (jdbc.sql("select count(*) from tasks where project_id = ?").param(id).query(Integer.class).single() > 0) {
      throw ApiException.conflict("draft_has_tasks", "This draft already has tasks. Publish it, or archive it once published.");
    }
    jdbc.sql("delete from milestones where project_id = ?").param(id).update();
    jdbc.sql("delete from resource_grants where resource_type = 'project' and resource_id = ?").param(id).update();
    jdbc.sql("delete from projects where id = ?").param(id).update();
    audit.record("work.project_draft_discarded", "project", id, Map.of());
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

  private static Map<String, Object> change(String field, @Nullable Object from, @Nullable Object to) {
    var m = new java.util.LinkedHashMap<String, Object>();
    m.put("field", field);
    m.put("from", from == null ? "" : String.valueOf(from));
    m.put("to", to == null ? "" : String.valueOf(to));
    return m;
  }

  private static int checkPriority(@Nullable Integer priority) {
    if (priority == null) return 0;
    if (priority < 0 || priority > 4) throw ApiException.badRequest("bad_priority", "Priority is 0 (none) to 4 (low).");
    return priority;
  }

  @Nullable
  private static String checkIcon(@Nullable String icon) {
    if (icon == null) return null;
    if (!ICONS.contains(icon)) throw ApiException.badRequest("bad_icon", "Pick one of the offered icons.");
    return icon;
  }

  @Nullable
  private static String checkColor(@Nullable String color) {
    if (color == null) return null;
    if (!COLORS.contains(color)) throw ApiException.badRequest("bad_color", "Pick one of the offered colours.");
    return color;
  }

  private static String checkSummary(@Nullable String summary) {
    String s = summary == null ? "" : summary.strip();
    if (s.length() > 255) throw ApiException.badRequest("bad_summary", "Keep the summary under 255 characters.");
    return s;
  }

  /** A key for a draft that has none yet: D and five letters or digits, unused. */
  private String standInKey() {
    var random = new java.security.SecureRandom();
    String alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (int attempt = 0; attempt < 20; attempt++) {
      var b = new StringBuilder("D");
      for (int i = 0; i < 5; i++) b.append(alphabet.charAt(random.nextInt(alphabet.length())));
      if (jdbc.sql("select count(*) from projects where key = ?").param(b.toString()).query(Integer.class).single() == 0) return b.toString();
    }
    throw ApiException.conflict("key_taken", "Couldn't find a free key for the draft. Give it one.");
  }

  /**
   * Replaces the members list. Everyone listed must be an active member of the workspace. When `share` is true, anyone
   * listed who can't open the project yet is given view access, so being listed always means being able to open it.
   */
  private void setMembers(UUID projectId, List<UUID> wanted, UUID me, boolean share) {
    var ids = new java.util.LinkedHashSet<>(wanted);
    if (ids.size() > 100) throw ApiException.badRequest("too_many_members", "A project lists up to 100 members.");
    for (UUID m : ids) {
      if (jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(m).query(Integer.class).single() == 0) {
        throw ApiException.badRequest("unknown_member", "Someone in the list isn't an active member here.");
      }
    }
    var current = new HashSet<>(jdbc.sql("select membership_id from project_members where project_id = ?").param(projectId).query(UUID.class).list());
    for (UUID gone : current) {
      if (ids.contains(gone)) continue;
      jdbc.sql("delete from project_members where project_id = ? and membership_id = ?").params(projectId, gone).update();
      audit.record("work.project_member_removed", "project", projectId, Map.of("name", nameOf(gone)));
    }
    for (UUID added : ids) {
      if (current.contains(added)) continue;
      jdbc.sql("insert into project_members (tenant_id, project_id, membership_id, added_by) values (?, ?, ?, ?)")
          .params(TenantContext.require(), projectId, added, me).update();
      if (share) {
        grantViewer(projectId, added);
        audit.record("work.project_member_added", "project", projectId, Map.of("name", nameOf(added)));
      }
    }
  }

  private String nameOf(UUID membershipId) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(membershipId)
        .query(String.class).optional().orElse("Someone");
  }

  /** View access for someone who has none; never lowers what they already hold. */
  private void grantViewer(UUID projectId, UUID membershipId) {
    if (access.of(projectId, membershipId).isPresent()) return;
    jdbc.sql("""
            insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
            values (?, ?, 'membership', ?, 'viewer', 'project', ?)
            on conflict (subject_type, subject_id, resource_type, resource_id) do nothing""")
        .params(UUID.randomUUID(), TenantContext.require(), membershipId, projectId).update();
  }

  /** Replaces the goals (initiatives) the project serves. */
  private void setGoals(UUID projectId, List<UUID> wanted, UUID me) {
    var ids = new java.util.LinkedHashSet<>(wanted);
    if (ids.size() > 10) throw ApiException.badRequest("too_many_goals", "A project serves up to 10 goals.");
    for (UUID g : ids) {
      if (jdbc.sql("select count(*) from goals where id = ? and archived_at is null").param(g).query(Integer.class).single() == 0) {
        throw ApiException.badRequest("unknown_goal", "That goal doesn't exist.");
      }
    }
    jdbc.sql("delete from project_goals where project_id = ?").param(projectId).update();
    for (UUID g : ids) {
      jdbc.sql("insert into project_goals (tenant_id, project_id, goal_id, linked_by) values (?, ?, ?, ?)")
          .params(TenantContext.require(), projectId, g, me).update();
    }
  }

  private void grantOwner(UUID projectId, UUID membershipId) {
    jdbc.sql("""
            insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
            values (?, ?, 'membership', ?, 'owner', 'project', ?)
            on conflict (subject_type, subject_id, resource_type, resource_id) do update set relation = 'owner'""")
        .params(UUID.randomUUID(), TenantContext.require(), membershipId, projectId).update();
  }
}
