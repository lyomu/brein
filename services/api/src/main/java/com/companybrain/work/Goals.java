package com.companybrain.work;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Goals and key results (ADR 0021). Every member can read the goal tree. A key result's progress
 * is worked out from the projects, tasks and milestones linked to it unless someone sets it by
 * hand; a goal's is the average of its key results and its child goals, again unless overridden.
 * Links to work the reader can't open show as "Private work" with no name.
 */
@Service
@Transactional
public class Goals {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final ProjectAccess access;
  private final AuditLog audit;

  Goals(JdbcClient jdbc, PermissionService permissions, ProjectAccess access, AuditLog audit) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.access = access;
    this.audit = audit;
  }

  public record GoalSummary(UUID id, @Nullable UUID parentId, @Schema(allowableValues = {"company", "department", "team", "individual"}) String level,
      String title, UUID ownerId, String ownerName, @Nullable UUID departmentId, @Nullable UUID teamId, @Nullable LocalDate periodStart,
      @Nullable LocalDate periodEnd, int progress, boolean overridden, boolean archived,
      @Nullable @Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health, @Nullable Instant lastUpdateAt) {}

  /** The latest check-in on a goal: its health and when it was posted. */
  private record Latest(String health, Instant at) {}

  public record KeyLink(@Schema(allowableValues = {"project", "task", "milestone"}) String type, UUID id, boolean visible, @Nullable String label,
      int progress) {}

  /**
   * A key result. A "percent" one takes its progress from linked work (or a figure set by hand); a "metric" one is
   * measured by a number moving from `startValue` to `targetValue` (which may be lower, for "bring X down to Y").
   */
  public record KeyResult(UUID id, String title, int progress, boolean overridden, List<KeyLink> links,
      @Schema(allowableValues = {"percent", "metric"}) String kind, @Nullable Double startValue, @Nullable Double targetValue,
      @Nullable Double currentValue, String unit) {}

  /** How a key result is measured, as asked for; absent numbers stay as they are on an update. */
  public record Measure(@Nullable String kind, @Nullable Double startValue, @Nullable Double targetValue, @Nullable Double currentValue,
      @Nullable String unit, boolean clearCurrent) {
    public static final Measure NONE = new Measure(null, null, null, null, null, false);
  }

  /** A project that names this goal as one it serves (an initiative). Shown only; it doesn't count toward progress. */
  public record GoalProject(UUID id, boolean visible, @Nullable String key, @Nullable String name) {}

  /** A portfolio that names this goal as one it serves. Every member can see portfolios, so these always show by name. */
  public record GoalPortfolio(UUID id, String name) {}

  public record GoalDetail(GoalSummary goal, String description, List<KeyResult> keyResults, List<GoalProject> projects,
      List<GoalPortfolio> portfolios, boolean canEdit) {}

  private record Row(UUID id, @Nullable UUID parent, String level, String title, String description, UUID owner, String ownerName,
      @Nullable UUID dept, @Nullable UUID team, @Nullable LocalDate start, @Nullable LocalDate end, @Nullable Integer manual, boolean archived) {}

  private static final String SELECT = """
      select g.id, g.parent_id, g.level, g.title, g.description, g.owner_id, u.name, g.department_id, g.team_id,
             g.period_start, g.period_end, g.manual_progress, g.archived_at is not null
      from goals g join memberships m on m.id = g.owner_id join users u on u.id = m.user_id""";

  private static Row row(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
        rs.getObject(6, UUID.class), rs.getString(7), rs.getObject(8, UUID.class), rs.getObject(9, UUID.class),
        rs.getObject(10, LocalDate.class), rs.getObject(11, LocalDate.class), rs.getObject(12, Integer.class), rs.getBoolean(13));
  }

  private boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  void requireMember(UUID me) {
    if (!access.isMember(me)) throw ApiException.forbidden("Goals are for members of the workspace.");
  }

  // ---- Reading -----------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<GoalSummary> list(boolean includeArchived) {
    var me = CurrentUser.require();
    if (!access.isMember(me.membershipId())) return List.of();
    var rows = jdbc.sql(SELECT + (includeArchived ? "" : " where g.archived_at is null") + " order by g.period_start nulls last, lower(g.title)")
        .query((rs, n) -> row(rs)).list();
    var byParent = new java.util.HashMap<UUID, List<Row>>();
    for (var r : rows) if (r.parent() != null) byParent.computeIfAbsent(r.parent(), k -> new ArrayList<>()).add(r);
    var latest = latest(null);
    return rows.stream().map(r -> summary(r, byParent, new java.util.HashSet<>(), latest)).toList();
  }

  @Transactional(readOnly = true)
  public GoalDetail get(UUID id) {
    var me = CurrentUser.require();
    requireMember(me.membershipId());
    var r = load(id);
    var kids = jdbc.sql(SELECT + " where g.parent_id = ? and g.archived_at is null").param(id).query((rs, n) -> row(rs)).list();
    return new GoalDetail(summary(r, Map.of(id, kids), new java.util.HashSet<>(), latest(id)), r.description(), keyResults(id), projects(id, me.membershipId()), portfolios(id),
        r.owner().equals(me.membershipId()) || manages(me.membershipId()));
  }

  /** Live projects linked to the goal from their own page; one the reader can't open shows with no name. */
  private List<GoalProject> projects(UUID goalId, UUID me) {
    return jdbc.sql("""
            select p.id, p.key, p.name from project_goals pg join projects p on p.id = pg.project_id
            where pg.goal_id = ? and p.archived_at is null and not p.draft order by lower(p.name)""").param(goalId)
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          boolean visible = access.of(id, me).isPresent();
          return new GoalProject(id, visible, visible ? rs.getString(2) : null, visible ? rs.getString(3) : null);
        }).list();
  }

  private List<GoalPortfolio> portfolios(UUID goalId) {
    return jdbc.sql("select p.id, p.name from portfolio_goals pg join portfolios p on p.id = pg.portfolio_id where pg.goal_id = ? order by lower(p.name)")
        .param(goalId).query((rs, n) -> new GoalPortfolio(rs.getObject(1, UUID.class), rs.getString(2))).list();
  }

  private Row load(UUID id) {
    return jdbc.sql(SELECT + " where g.id = ?").param(id).query((rs, n) -> row(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("That goal doesn't exist."));
  }

  private GoalSummary summary(Row r, Map<UUID, List<Row>> byParent, java.util.Set<UUID> seen, Map<UUID, Latest> latest) {
    var last = latest.get(r.id());
    return new GoalSummary(r.id(), r.parent(), r.level(), r.title(), r.owner(), r.ownerName(), r.dept(), r.team(), r.start(), r.end(),
        progress(r, byParent, seen), r.manual() != null, r.archived(), last == null ? null : last.health(), last == null ? null : last.at());
  }

  /** The latest check-in of one goal, or of every goal when `goalId` is null. */
  private Map<UUID, Latest> latest(@Nullable UUID goalId) {
    var out = new java.util.HashMap<UUID, Latest>();
    jdbc.sql("select distinct on (goal_id) goal_id, health, created_at from goal_updates" + (goalId == null ? "" : " where goal_id = :g")
            + " order by goal_id, created_at desc")
        .params(goalId == null ? Map.of() : Map.of("g", goalId))
        .query((rs, n) -> out.put(rs.getObject(1, UUID.class), new Latest(rs.getString(2), rs.getObject(3, OffsetDateTime.class).toInstant()))).list();
    return out;
  }

  private int progress(Row r, Map<UUID, List<Row>> byParent, java.util.Set<UUID> seen) {
    if (r.manual() != null) return r.manual();
    if (!seen.add(r.id())) return 0;
    var parts = new ArrayList<Integer>();
    for (var k : keyResults(r.id())) parts.add(k.progress());
    for (var c : byParent.getOrDefault(r.id(), List.of())) parts.add(progress(c, byParent, seen));
    seen.remove(r.id());
    return parts.isEmpty() ? 0 : (int) Math.round(parts.stream().mapToInt(Integer::intValue).average().orElse(0));
  }

  private List<KeyResult> keyResults(UUID goalId) {
    var me = CurrentUser.require().membershipId();
    record K(UUID id, String title, @Nullable Integer manual, String kind, @Nullable Double start, @Nullable Double target, @Nullable Double current,
        String unit) {}
    var ks = jdbc.sql("""
            select id, title, manual_progress, kind, start_value, target_value, current_value, unit
            from key_results where goal_id = ? order by position, title""").param(goalId)
        .query((rs, n) -> new K(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, Integer.class), rs.getString(4),
            number(rs, 5), number(rs, 6), number(rs, 7), rs.getString(8))).list();
    var out = new ArrayList<KeyResult>();
    for (var k : ks) {
      var links = jdbc.sql("select link_type, link_id from key_result_links where key_result_id = ?").param(k.id())
          .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).list().stream().map(l -> link(l[0], UUID.fromString(l[1]), me)).toList();
      int p = k.manual() != null ? k.manual()
          : "metric".equals(k.kind()) && k.current() != null ? measured(k.start(), k.target(), k.current())
          : links.isEmpty() ? 0 : (int) Math.round(links.stream().mapToInt(KeyLink::progress).average().orElse(0));
      out.add(new KeyResult(k.id(), k.title(), p, k.manual() != null, links, k.kind(), k.start(), k.target(), k.current(), k.unit()));
    }
    return out;
  }

  private static @Nullable Double number(java.sql.ResultSet rs, int col) throws java.sql.SQLException {
    var v = rs.getBigDecimal(col);
    return v == null ? null : v.doubleValue();
  }

  /** How far a number has moved from its start toward its target, 0 to 100; works when the target is below the start too. */
  static int measured(@Nullable Double start, @Nullable Double target, double current) {
    if (start == null || target == null || start.equals(target)) return 0;
    double share = (current - start) / (target - start);
    return (int) Math.round(Math.max(0, Math.min(1, share)) * 100);
  }

  /** The name of linked work if the reader may open it, else null. */
  @Nullable String linkLabel(String type, UUID id, UUID me) {
    return link(type, id, me).label();
  }

  /** Progress of one linked item (always counted) and its name (only when the reader can open it). */
  private KeyLink link(String type, UUID id, UUID me) {
    UUID project = switch (type) {
      case "project" -> id;
      case "task" -> jdbc.sql("select project_id from tasks where id = ?").param(id).query(UUID.class).optional().orElse(null);
      default -> jdbc.sql("select project_id from milestones where id = ?").param(id).query(UUID.class).optional().orElse(null);
    };
    if (project == null) return new KeyLink(type, id, false, null, 0);
    boolean visible = access.of(project, me).isPresent();
    int progress;
    String label;
    switch (type) {
      case "project" -> {
        var c = jdbc.sql("select count(*) filter (where status_kind <> 'canceled'), count(*) filter (where status_kind = 'completed') from tasks where project_id = ? and parent_id is null")
            .param(id).query((rs, n) -> new int[] {rs.getInt(1), rs.getInt(2)}).single();
        progress = c[0] == 0 ? 0 : Math.round(100f * c[1] / c[0]);
        label = jdbc.sql("select name from projects where id = ?").param(id).query(String.class).single();
      }
      case "task" -> {
        var t = jdbc.sql("select p.key || '-' || t.number || ' ' || t.title, t.status_kind from tasks t join projects p on p.id = t.project_id where t.id = ?")
            .param(id).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).single();
        progress = "completed".equals(t[1]) ? 100 : 0;
        label = t[0];
      }
      default -> {
        var m = jdbc.sql("""
                select m.name, m.status, (select count(*) from tasks t where t.milestone_id = m.id and t.status_kind <> 'canceled'),
                       (select count(*) from tasks t where t.milestone_id = m.id and t.status_kind = 'completed')
                from milestones m where m.id = ?""").param(id)
            .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getInt(3), rs.getInt(4)}).single();
        int total = (Integer) m[2];
        progress = "reached".equals(m[1]) ? 100 : total == 0 ? 0 : Math.round(100f * (Integer) m[3] / total);
        label = (String) m[0];
      }
    }
    return new KeyLink(type, id, visible, visible ? label : null, progress);
  }

  // ---- Changing ----------------------------------------------------------------------------

  public GoalDetail create(String level, String title, @Nullable String description, @Nullable UUID parentId, @Nullable UUID departmentId,
      @Nullable UUID teamId, @Nullable LocalDate periodStart, @Nullable LocalDate periodEnd, @Nullable UUID ownerId) {
    var me = CurrentUser.require();
    requireMember(me.membershipId());
    checkLevel(level, departmentId, teamId, me.membershipId());
    checkPeriod(periodStart, periodEnd);
    if (ownerId != null) requireOwner(ownerId);
    checkPersonal(level, ownerId == null ? me.membershipId() : ownerId, me.membershipId());
    if (parentId != null) load(parentId);
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into goals (id, tenant_id, parent_id, level, department_id, team_id, owner_id, title, description, period_start, period_end)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), parentId, level, "department".equals(level) ? departmentId : null, "team".equals(level) ? teamId : null,
            ownerId == null ? me.membershipId() : ownerId, clean(title, 200), description == null ? "" : description.strip(), periodStart, periodEnd).update();
    audit.record("goal.created", "goal", id, Map.of("title", title));
    return get(id);
  }

  /** Who a goal is for, who owns it and when it runs; absent fields stay as they are. */
  public record Shape(@Nullable String level, @Nullable UUID departmentId, @Nullable UUID teamId, @Nullable UUID ownerId,
      @Nullable LocalDate periodStart, boolean clearStart, @Nullable LocalDate periodEnd, boolean clearEnd) {}

  private void checkLevel(String level, @Nullable UUID departmentId, @Nullable UUID teamId, UUID me) {
    if (!List.of("company", "department", "team", "individual").contains(level))
      throw ApiException.badRequest("bad_level", "A goal is for the company, a department, a team or one person.");
    if ("company".equals(level) && !manages(me)) throw ApiException.forbidden("Only people who manage the organisation can set company goals.");
    if ("department".equals(level) && (departmentId == null || !exists("departments", departmentId))) throw ApiException.badRequest("no_department", "Choose the department.");
    if ("team".equals(level) && (teamId == null || !exists("teams", teamId))) throw ApiException.badRequest("no_team", "Choose the team.");
  }

  /** A personal goal is your own: only someone who manages the organisation sets one for another person. */
  private void checkPersonal(String level, UUID owner, UUID me) {
    if ("individual".equals(level) && !owner.equals(me) && !manages(me))
      throw ApiException.forbidden("A personal goal belongs to the person who sets it.");
  }

  private boolean exists(String table, UUID id) {
    return jdbc.sql("select count(*) from " + table + " where id = ?").param(id).query(Integer.class).single() > 0;
  }

  private static void checkPeriod(@Nullable LocalDate start, @Nullable LocalDate end) {
    if (start != null && end != null && end.isBefore(start)) throw ApiException.badRequest("bad_period", "The end can't be before the start.");
  }

  private void requireOwner(UUID ownerId) {
    if (jdbc.sql("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'").param(ownerId).query(Integer.class).single() == 0)
      throw ApiException.notFound("That person isn't an active member here.");
  }

  private void reshape(UUID id, Shape s) {
    var now = load(id);
    var me = CurrentUser.require().membershipId();
    String level = s.level() == null ? now.level() : s.level();
    UUID dept = s.departmentId() == null ? now.dept() : s.departmentId();
    UUID team = s.teamId() == null ? now.team() : s.teamId();
    // Only a change is checked, so someone who owns a company goal can still edit the rest of it.
    if (!level.equals(now.level()) || !java.util.Objects.equals(dept, now.dept()) || !java.util.Objects.equals(team, now.team())) checkLevel(level, dept, team, me);
    LocalDate start = s.clearStart() ? null : s.periodStart() == null ? now.start() : s.periodStart();
    LocalDate end = s.clearEnd() ? null : s.periodEnd() == null ? now.end() : s.periodEnd();
    checkPeriod(start, end);
    UUID owner = s.ownerId() == null ? now.owner() : s.ownerId();
    if (!owner.equals(now.owner())) requireOwner(owner);
    if (!level.equals(now.level()) || !owner.equals(now.owner())) checkPersonal(level, owner, me);
    jdbc.sql("update goals set level = ?, department_id = ?, team_id = ?, owner_id = ?, period_start = ?, period_end = ? where id = ?")
        .params(level, "department".equals(level) ? dept : null, "team".equals(level) ? team : null, owner, start, end, id).update();
    if (!owner.equals(now.owner())) audit.record("goal.owner_changed", "goal", id, Map.of("ownerId", owner.toString()));
  }

  public GoalDetail update(UUID id, @Nullable String title, @Nullable String description, @Nullable Integer manualProgress, boolean clearManual,
      @Nullable Boolean archived, @Nullable UUID parentId, boolean clearParent, Shape shape) {
    requireEditor(id);
    var before = load(id);
    reshape(id, shape);
    if (title != null) jdbc.sql("update goals set title = ? where id = ?").params(clean(title, 200), id).update();
    if (description != null) jdbc.sql("update goals set description = ? where id = ?").params(description.strip(), id).update();
    if (clearManual) jdbc.sql("update goals set manual_progress = null where id = ?").param(id).update();
    else if (manualProgress != null) jdbc.sql("update goals set manual_progress = ? where id = ?").params(percent(manualProgress), id).update();
    if (archived != null) jdbc.sql("update goals set archived_at = " + (archived ? "now()" : "null") + " where id = ?").param(id).update();
    if (clearParent) jdbc.sql("update goals set parent_id = null where id = ?").param(id).update();
    else if (parentId != null) {
      if (parentId.equals(id) || isUnder(parentId, id)) throw ApiException.badRequest("goal_loop", "A goal can't sit under itself.");
      load(parentId);
      jdbc.sql("update goals set parent_id = ? where id = ?").params(parentId, id).update();
    }
    recordChanges(before, load(id));
    if (clearManual && before.manual() != null) audit.record("goal.progress_cleared", "goal", id, Map.of());
    else if (manualProgress != null) audit.record("goal.progress_set", "goal", id, Map.of("progress", manualProgress));
    if (archived != null && archived != before.archived()) audit.record(archived ? "goal.archived" : "goal.restored", "goal", id, Map.of());
    return get(id);
  }

  /** One history line listing the fields an edit changed (owner changes have their own line). */
  private void recordChanges(Row was, Row now) {
    var changed = new java.util.LinkedHashMap<String, Object>();
    if (!was.title().equals(now.title())) changed.put("title", now.title());
    if (!was.description().equals(now.description())) changed.put("description", true);
    if (!was.level().equals(now.level()) || !java.util.Objects.equals(was.dept(), now.dept()) || !java.util.Objects.equals(was.team(), now.team()))
      changed.put("level", now.level());
    if (!java.util.Objects.equals(was.start(), now.start()) || !java.util.Objects.equals(was.end(), now.end()))
      changed.put("period", (now.start() == null ? "" : now.start().toString()) + "/" + (now.end() == null ? "" : now.end().toString()));
    if (!java.util.Objects.equals(was.parent(), now.parent())) changed.put("parent", now.parent() == null ? "none" : now.parent().toString());
    if (!changed.isEmpty()) audit.record("goal.updated", "goal", now.id(), changed);
  }

  private boolean isUnder(UUID candidate, UUID ancestor) {
    UUID cursor = candidate;
    for (int i = 0; i < 50 && cursor != null; i++) {
      if (cursor.equals(ancestor)) return true;
      cursor = jdbc.sql("select parent_id from goals where id = ?").param(cursor).query((rs, n) -> rs.getObject(1, UUID.class)).optional().orElse(null);
    }
    return false;
  }

  /** Deletes a goal; its sub-goals, archived ones too, move up to its parent rather than being left loose. */
  public void delete(UUID id) {
    requireEditor(id);
    var goal = load(id);
    jdbc.sql("update goals set parent_id = ? where parent_id = ?").params(goal.parent(), id).update();
    jdbc.sql("delete from goals where id = ?").param(id).update();
    audit.record("goal.deleted", "goal", id, Map.of());
  }

  public GoalDetail addKeyResult(UUID goalId, String title, Measure measure) {
    requireEditor(goalId);
    String kind = measure.kind() == null ? "percent" : measure.kind();
    var start = "metric".equals(kind) ? measure.startValue() : null;
    var target = "metric".equals(kind) ? measure.targetValue() : null;
    var current = "metric".equals(kind) ? measure.currentValue() : null;
    String unit = "metric".equals(kind) ? unit(measure.unit()) : "";
    checkMeasure(kind, start, target);
    double pos = jdbc.sql("select coalesce(max(position), 0) + 1 from key_results where goal_id = ?").param(goalId).query(Double.class).single();
    UUID id = UUID.randomUUID();
    String name = clean(title, 200);
    jdbc.sql("""
            insert into key_results (id, tenant_id, goal_id, title, position, kind, start_value, target_value, current_value, unit)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), goalId, name, pos, kind, start, target, current, unit).update();
    audit.record("goal.key_result_added", "goal", goalId, Map.of("keyResult", name));
    return get(goalId);
  }

  public GoalDetail updateKeyResult(UUID keyResultId, @Nullable String title, @Nullable Integer manualProgress, boolean clearManual, Measure measure) {
    UUID goal = goalOf(keyResultId);
    requireEditor(goal);
    record Now(String title, String kind, @Nullable Double start, @Nullable Double target, @Nullable Double current, String unit) {}
    var now = jdbc.sql("select title, kind, start_value, target_value, current_value, unit from key_results where id = ?").param(keyResultId)
        .query((rs, n) -> new Now(rs.getString(1), rs.getString(2), number(rs, 3), number(rs, 4), number(rs, 5), rs.getString(6))).single();
    var changes = new java.util.LinkedHashMap<String, Object>();
    changes.put("keyResult", now.title());
    if (title != null) {
      String name = clean(title, 200);
      jdbc.sql("update key_results set title = ? where id = ?").params(name, keyResultId).update();
      if (!name.equals(now.title())) changes.put("title", name);
    }
    if (clearManual) {
      jdbc.sql("update key_results set manual_progress = null where id = ?").param(keyResultId).update();
      changes.put("progress", "worked out");
    } else if (manualProgress != null) {
      jdbc.sql("update key_results set manual_progress = ? where id = ?").params(percent(manualProgress), keyResultId).update();
      changes.put("progress", manualProgress);
    }
    if (measure.kind() != null || measure.startValue() != null || measure.targetValue() != null || measure.currentValue() != null
        || measure.unit() != null || measure.clearCurrent()) {
      String kind = measure.kind() == null ? now.kind() : measure.kind();
      boolean metric = "metric".equals(kind);
      Double start = !metric ? null : measure.startValue() != null ? measure.startValue() : now.start();
      Double target = !metric ? null : measure.targetValue() != null ? measure.targetValue() : now.target();
      Double current = !metric || measure.clearCurrent() ? null : measure.currentValue() != null ? measure.currentValue() : now.current();
      String unit = !metric ? "" : measure.unit() != null ? unit(measure.unit()) : now.unit();
      checkMeasure(kind, start, target);
      jdbc.sql("update key_results set kind = ?, start_value = ?, target_value = ?, current_value = ?, unit = ? where id = ?")
          .params(kind, start, target, current, unit, keyResultId).update();
      if (!java.util.Objects.equals(current, now.current())) changes.put("value", current == null ? "cleared" : current);
      if (!kind.equals(now.kind()) || !java.util.Objects.equals(start, now.start()) || !java.util.Objects.equals(target, now.target())) changes.put("measure", kind);
    }
    if (changes.size() > 1) audit.record("goal.key_result_updated", "goal", goal, changes);
    return get(goal);
  }

  private static void checkMeasure(String kind, @Nullable Double start, @Nullable Double target) {
    if (!List.of("percent", "metric").contains(kind)) throw ApiException.badRequest("bad_kind", "A key result is a percentage or a number.");
    if ("metric".equals(kind) && (start == null || target == null))
      throw ApiException.badRequest("bad_measure", "A number to reach needs a start and a target.");
    if ("metric".equals(kind) && start.equals(target)) throw ApiException.badRequest("bad_measure", "The target has to differ from the start.");
  }

  private static String unit(@Nullable String unit) {
    String u = unit == null ? "" : unit.strip();
    if (u.length() > 20) throw ApiException.badRequest("bad_unit", "Keep the unit under 20 characters.");
    return u;
  }

  public GoalDetail deleteKeyResult(UUID keyResultId) {
    UUID goal = goalOf(keyResultId);
    requireEditor(goal);
    String name = jdbc.sql("select title from key_results where id = ?").param(keyResultId).query(String.class).single();
    jdbc.sql("delete from key_results where id = ?").param(keyResultId).update();
    audit.record("goal.key_result_removed", "goal", goal, Map.of("keyResult", name));
    return get(goal);
  }

  /** Links a project, task or milestone the person can open. */
  public GoalDetail link(UUID keyResultId, String type, UUID linkId) {
    var me = CurrentUser.require();
    UUID goal = goalOf(keyResultId);
    requireEditor(goal);
    var shown = link(type, linkId, me.membershipId());
    if (!shown.visible()) throw ApiException.notFound("You can't link work you can't open.");
    int added = jdbc.sql("insert into key_result_links (tenant_id, key_result_id, link_type, link_id) values (?, ?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), keyResultId, type, linkId).update();
    // the name isn't stored: the goal's history works it out for each reader, so private work stays nameless
    if (added > 0) audit.record("goal.linked", "goal", goal, Map.of("type", type, "id", linkId.toString(), "keyResult", krTitle(keyResultId)));
    return get(goal);
  }

  public GoalDetail unlink(UUID keyResultId, String type, UUID linkId) {
    UUID goal = goalOf(keyResultId);
    requireEditor(goal);
    int removed = jdbc.sql("delete from key_result_links where key_result_id = ? and link_type = ? and link_id = ?").params(keyResultId, type, linkId).update();
    if (removed > 0) audit.record("goal.unlinked", "goal", goal, Map.of("type", type, "id", linkId.toString(), "keyResult", krTitle(keyResultId)));
    return get(goal);
  }

  private String krTitle(UUID keyResultId) {
    return jdbc.sql("select title from key_results where id = ?").param(keyResultId).query(String.class).optional().orElse("");
  }

  private UUID goalOf(UUID keyResultId) {
    return jdbc.sql("select goal_id from key_results where id = ?").param(keyResultId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That key result doesn't exist."));
  }

  void requireEditor(UUID goalId) {
    var me = CurrentUser.require();
    requireMember(me.membershipId());
    var r = load(goalId);
    if (!r.owner().equals(me.membershipId()) && !manages(me.membershipId())) throw ApiException.forbidden("Only the goal's owner can change it.");
  }

  private static int percent(int p) {
    if (p < 0 || p > 100) throw ApiException.badRequest("bad_progress", "Progress is 0 to 100.");
    return p;
  }

  private static String clean(@Nullable String s, int max) {
    String t = s == null ? "" : s.strip();
    if (t.isEmpty() || t.length() > max) throw ApiException.badRequest("bad_title", "Give it a title under " + max + " characters.");
    return t;
  }
}
