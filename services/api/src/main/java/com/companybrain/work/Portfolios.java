package com.companybrain.work;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Portfolios and project templates (ADR 0036). A portfolio groups projects and rolls up their
 * health, but only over the projects the reader can open: a hidden project is not counted, so the
 * roll-up can't leak that it exists. A template is a saved shape (milestones and tasks, with due
 * dates as offsets from the project start) that anyone who can create projects may start from.
 */
@Service
@Transactional
public class Portfolios {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final ProjectAccess access;
  private final Projects projects;
  private final Plan plan;
  private final Tasks tasks;
  private final AuditLog audit;
  private final JsonMapper json;
  private final Goals goals;

  Portfolios(JdbcClient jdbc, PermissionService permissions, ProjectAccess access, Projects projects, Plan plan, Tasks tasks,
      AuditLog audit, JsonMapper json, Goals goals) {
    this.goals = goals;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.access = access;
    this.projects = projects;
    this.plan = plan;
    this.tasks = tasks;
    this.audit = audit;
    this.json = json;
  }

  /**
   * A portfolio and its roll-up. For a programme (a portfolio with portfolios inside it) the figures cover its own
   * projects and its children's, each project once. Only projects the reader can open are counted.
   */
  public record PortfolioSummary(UUID id, String name, String description, UUID ownerId, String ownerName, int visibleProjects,
      int hiddenProjects, int openTasks, int doneTasks, int openRisks, int needAttention, @Nullable UUID parentId, int childCount) {}

  /** A goal the portfolio serves. */
  public record PortfolioGoal(UUID id, String title, int progress, boolean archived) {}

  public record PortfolioProject(UUID id, String key, String name, String status, int taskCount, int doneCount, int openRisks,
      @Nullable @Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health, @Nullable LocalDate targetDate) {}

  public record PortfolioDetail(PortfolioSummary portfolio, List<PortfolioProject> projects, List<PortfolioSummary> children,
      @Nullable String parentName, List<PortfolioGoal> goals, boolean canEdit) {}

  public record TemplateMilestone(String name, String description, @Nullable Integer offsetDays) {}

  public record TemplateTask(String title, String description, int priority, List<String> labels, @Nullable Integer parent,
      @Nullable Integer offsetDays) {}

  public record TemplateSpec(List<TemplateMilestone> milestones, List<TemplateTask> tasks) {}

  public record TemplateSummary(UUID id, String name, String description, int milestoneCount, int taskCount) {}

  /** A template in full, to edit. Its author or someone who manages the organisation may change it. */
  public record TemplateDetail(UUID id, String name, String description, TemplateSpec spec, String authorName, boolean canEdit) {}

  private boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  private UUID member() {
    var me = CurrentUser.require();
    if (!me.isTenantUser() || !access.isMember(me.membershipId())) throw ApiException.forbidden("Portfolios are for workspace members.");
    return me.membershipId();
  }

  // ---- Portfolios -----------------------------------------------------------------------------

  public List<PortfolioSummary> list() {
    var me = member();
    return jdbc.sql("select id from portfolios order by name").query(UUID.class).list().stream().map(id -> summary(id, me)).toList();
  }

  /** The projects a portfolio covers: its own, and for a programme its children's too. */
  private static final String SCOPE = "(select pp.project_id from portfolio_projects pp where pp.portfolio_id = :pf"
      + " or pp.portfolio_id in (select c.id from portfolios c where c.parent_id = :pf))";

  private PortfolioSummary summary(UUID id, UUID me) {
    var head = jdbc.sql("""
         select p.name, p.description, p.owner_id, u.name, p.parent_id, (select count(*) from portfolios c where c.parent_id = p.id)
         from portfolios p join memberships m on m.id = p.owner_id join users u on u.id = m.user_id where p.id = :id""")
        .param("id", id).query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
            rs.getObject(5, UUID.class), rs.getInt(6)})
        .optional().orElseThrow(() -> ApiException.notFound("That portfolio doesn't exist."));
    var rows = projectsIn(id, me, true);
    int total = jdbc.sql("select count(distinct project_id) from portfolio_projects where project_id in " + SCOPE).param("pf", id).query(Integer.class).single();
    int open = 0, done = 0, risks = 0, attention = 0;
    for (var p : rows) {
      open += p.taskCount() - p.doneCount();
      done += p.doneCount();
      risks += p.openRisks();
      if ("at_risk".equals(p.health()) || "off_track".equals(p.health())) attention++;
    }
    return new PortfolioSummary(id, (String) head[0], (String) head[1], (UUID) head[2], (String) head[3], rows.size(), total - rows.size(), open,
        done, risks, attention, (UUID) head[4], (Integer) head[5]);
  }

  private List<PortfolioProject> visibleProjects(UUID portfolioId, UUID me) {
    return projectsIn(portfolioId, me, false);
  }

  /** Projects the reader can open in the portfolio itself, or (rolled up) in it and its child portfolios. */
  private List<PortfolioProject> projectsIn(UUID portfolioId, UUID me, boolean rolledUp) {
    String in = rolledUp ? SCOPE : "(select pp.project_id from portfolio_projects pp where pp.portfolio_id = :pf)";
    return jdbc.sql(" select p.id, p.key, p.name, p.status, p.target_date,"
        + " (select count(*) from tasks t where t.project_id = p.id and t.parent_id is null),"
        + " (select count(*) from tasks t where t.project_id = p.id and t.parent_id is null and t.status_kind = 'completed'),"
        + " (select count(*) from project_risks r where r.project_id = p.id and r.status <> 'closed'),"
        + " (select health from project_status_reports s where s.project_id = p.id order by s.created_at desc limit 1)"
        + " from projects p"
        + " where p.id in " + in + " and p.archived_at is null and " + ProjectAccess.visibleTo() + " order by p.name")
        .param("pf", portfolioId).param("me", me).param("member", access.isMember(me))
        .query((rs, n) -> new PortfolioProject(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getInt(6), rs.getInt(7), rs.getInt(8), rs.getString(9), rs.getObject(5, LocalDate.class)))
        .list();
  }

  public PortfolioDetail get(UUID id) {
    var me = member();
    var s = summary(id, me);
    var children = jdbc.sql("select id from portfolios where parent_id = :id order by name").param("id", id).query(UUID.class).list()
        .stream().map(c -> summary(c, me)).toList();
    String parentName = s.parentId() == null ? null
        : jdbc.sql("select name from portfolios where id = :id").param("id", s.parentId()).query(String.class).optional().orElse(null);
    return new PortfolioDetail(s, visibleProjects(id, me), children, parentName, goalsOf(id), canEdit(s.ownerId(), me));
  }

  /** The goals a portfolio serves, with their progress as the goals page works it out. */
  private List<PortfolioGoal> goalsOf(UUID id) {
    var linked = jdbc.sql("select goal_id from portfolio_goals where portfolio_id = :id").param("id", id).query(UUID.class).list();
    if (linked.isEmpty()) return List.of();
    var want = new java.util.HashSet<>(linked);
    return goals.list(true).stream().filter(g -> want.contains(g.id()))
        .map(g -> new PortfolioGoal(g.id(), g.title(), g.progress(), g.archived())).toList();
  }

  /** A portfolio can sit in one programme, one level deep, and only someone who may change that programme can put it there. */
  private void checkParent(@Nullable UUID id, UUID parent, UUID me) {
    if (parent.equals(id)) throw ApiException.badRequest("portfolio_loop", "A portfolio can't sit inside itself.");
    var row = jdbc.sql("select owner_id, parent_id from portfolios where id = :p").param("p", parent)
        .query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).optional()
        .orElseThrow(() -> ApiException.notFound("That programme doesn't exist."));
    if (row[1] != null) throw ApiException.badRequest("programme_depth", "Programmes are one level deep: that portfolio is already inside another.");
    if (id != null && jdbc.sql("select count(*) from portfolios where parent_id = :id").param("id", id).query(Integer.class).single() > 0)
      throw ApiException.badRequest("programme_depth", "This portfolio has portfolios inside it, so it can't go inside another.");
    if (!canEdit(row[0], me)) throw ApiException.forbidden("Only the programme's owner or a manager can add portfolios to it.");
  }

  private void setGoals(UUID id, List<UUID> goalIds, UUID me) {
    var unique = new java.util.LinkedHashSet<>(goalIds);
    if (unique.size() > 10) throw ApiException.badRequest("too_many_goals", "Link up to 10 goals.");
    for (UUID g : unique) {
      var archived = jdbc.sql("select archived_at is not null from goals where id = :g").param("g", g).query(Boolean.class).optional()
          .orElseThrow(() -> ApiException.notFound("That goal doesn't exist."));
      if (archived) throw ApiException.badRequest("goal_archived", "That goal is archived.");
    }
    jdbc.sql("delete from portfolio_goals where portfolio_id = :id").param("id", id).update();
    for (UUID g : unique)
      jdbc.sql("insert into portfolio_goals (tenant_id, portfolio_id, goal_id, linked_by) values (cb_current_tenant(), :p, :g, :me)")
          .param("p", id).param("g", g).param("me", me).update();
  }

  private boolean canEdit(UUID owner, UUID me) {
    return owner.equals(me) || manages(me);
  }

  private String freeName(@Nullable String name, @Nullable UUID except) {
    String title = name == null ? "" : name.strip();
    if (title.isEmpty() || title.length() > 120) throw ApiException.badRequest("invalid_name", "Give the portfolio a name of up to 120 characters.");
    if (jdbc.sql("select id from portfolios where name = :n").param("n", title).query(UUID.class).list().stream().anyMatch(p -> !p.equals(except)))
      throw ApiException.conflict("name_taken", "A portfolio with that name already exists.");
    return title;
  }

  private void requireOwner(UUID ownerId) {
    if (jdbc.sql("select count(*) from memberships where id = :id and status = 'active' and kind = 'member'").param("id", ownerId).query(Integer.class).single() == 0)
      throw ApiException.notFound("That person isn't an active member here.");
  }

  /** Someone may set up a portfolio for another owner; its first projects follow the same rule as adding one later. */
  public PortfolioDetail create(String name, @Nullable String description, @Nullable UUID ownerId, List<UUID> projectIds, @Nullable UUID parentId,
      List<UUID> goalIds) {
    var me = member();
    String title = freeName(name, null);
    UUID owner = ownerId == null ? me : ownerId;
    if (!owner.equals(me)) requireOwner(owner);
    for (UUID project : projectIds) access.require(project, me, ProjectAccess.EDITOR, true);
    if (parentId != null) checkParent(null, parentId, me);
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into portfolios (id, tenant_id, name, description, owner_id, parent_id) values (:id, cb_current_tenant(), :n, :d, :o, :parent)")
        .param("id", id).param("n", title).param("d", description == null ? "" : description.strip()).param("o", owner).param("parent", parentId).update();
    setGoals(id, goalIds, me);
    for (UUID project : projectIds)
      jdbc.sql("insert into portfolio_projects (tenant_id, portfolio_id, project_id) values (cb_current_tenant(), :p, :j) on conflict do nothing")
          .param("p", id).param("j", project).update();
    audit.record("portfolio.created", "portfolio", id, Map.of("name", title, "projects", projectIds.size()));
    return get(id);
  }

  public PortfolioDetail update(UUID id, @Nullable String name, @Nullable String description, @Nullable UUID ownerId, @Nullable UUID parentId,
      boolean clearParent, @Nullable List<UUID> goalIds) {
    var me = member();
    var s = summary(id, me);
    if (!canEdit(s.ownerId(), me)) throw ApiException.forbidden("Only the portfolio's owner or a manager can change it.");
    if (ownerId != null && !ownerId.equals(s.ownerId())) requireOwner(ownerId);
    String title = name == null ? s.name() : freeName(name, id);
    jdbc.sql("update portfolios set name = :n, description = coalesce(:d, description), owner_id = :o where id = :id")
        .param("id", id).param("n", title).param("o", ownerId == null ? s.ownerId() : ownerId).param("d", description == null ? null : description.strip()).update();
    if (clearParent) jdbc.sql("update portfolios set parent_id = null where id = :id").param("id", id).update();
    else if (parentId != null && !parentId.equals(s.parentId())) {
      checkParent(id, parentId, me);
      jdbc.sql("update portfolios set parent_id = :p where id = :id").param("p", parentId).param("id", id).update();
    }
    if (goalIds != null) setGoals(id, goalIds, me);
    audit.record("portfolio.updated", "portfolio", id, Map.of());
    return get(id);
  }

  public void delete(UUID id) {
    var me = member();
    var s = summary(id, me);
    if (!canEdit(s.ownerId(), me)) throw ApiException.forbidden("Only the portfolio's owner or a manager can delete it.");
    jdbc.sql("delete from portfolios where id = :id").param("id", id).update();
    audit.record("portfolio.deleted", "portfolio", id, Map.of("name", s.name()));
  }

  /** Adding a project needs the right to edit it, so nobody can pull a project into a portfolio they can't change. */
  public PortfolioDetail addProject(UUID id, UUID projectId) {
    var me = member();
    var s = summary(id, me);
    if (!canEdit(s.ownerId(), me)) throw ApiException.forbidden("Only the portfolio's owner or a manager can change it.");
    access.require(projectId, me, ProjectAccess.EDITOR, true);
    jdbc.sql("insert into portfolio_projects (tenant_id, portfolio_id, project_id) values (cb_current_tenant(), :p, :j) on conflict do nothing")
        .param("p", id).param("j", projectId).update();
    audit.record("portfolio.project_added", "portfolio", id, Map.of("projectId", projectId.toString()));
    return get(id);
  }

  public PortfolioDetail removeProject(UUID id, UUID projectId) {
    var me = member();
    var s = summary(id, me);
    if (!canEdit(s.ownerId(), me)) throw ApiException.forbidden("Only the portfolio's owner or a manager can change it.");
    jdbc.sql("delete from portfolio_projects where portfolio_id = :p and project_id = :j").param("p", id).param("j", projectId).update();
    audit.record("portfolio.project_removed", "portfolio", id, Map.of("projectId", projectId.toString()));
    return get(id);
  }

  // ---- Templates ------------------------------------------------------------------------------

  public List<TemplateSummary> templates() {
    member();
    return jdbc.sql("select id, name, description, spec::text from project_templates order by name").query((rs, n) -> {
      var spec = parse(rs.getString(4));
      return new TemplateSummary(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), spec.milestones().size(), spec.tasks().size());
    }).list();
  }

  private TemplateSpec parse(String text) {
    return json.readValue(text, TemplateSpec.class);
  }

  /** Saves a project's milestones and top-level tasks and their subtasks as a template. Needs edit rights on it. */
  public TemplateSummary saveTemplate(UUID projectId, String name, @Nullable String description) {
    var me = member();
    access.require(projectId, me, ProjectAccess.EDITOR, true);
    String title = name == null ? "" : name.strip();
    if (title.isEmpty() || title.length() > 120) throw ApiException.badRequest("invalid_name", "Give the template a name of up to 120 characters.");
    if (jdbc.sql("select count(*) from project_templates where name = :n").param("n", title).query(Integer.class).single() > 0)
      throw ApiException.conflict("name_taken", "A template with that name already exists.");
    LocalDate start = jdbc.sql("select coalesce(start_date, created_at::date) from projects where id = :id").param("id", projectId)
        .query(LocalDate.class).single();
    var milestones = jdbc.sql("select name, description, due_date from milestones where project_id = :id order by position, created_at")
        .param("id", projectId).query((rs, n) -> new TemplateMilestone(rs.getString(1), rs.getString(2),
            offset(start, rs.getObject(3, LocalDate.class)))).list();
    var ids = new ArrayList<UUID>();
    var list = new ArrayList<TemplateTask>();
    var raw = jdbc.sql("select id, parent_id, title, description, priority, labels, due_date from tasks where project_id = :id order by number")
        .param("id", projectId).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
            rs.getString(4), rs.getInt(5), List.of((String[]) rs.getArray(6).getArray()), rs.getObject(7, LocalDate.class)}).list();
    for (var r : raw) ids.add((UUID) r[0]);
    for (var r : raw) {
      int parent = r[1] == null ? -1 : ids.indexOf((UUID) r[1]);
      @SuppressWarnings("unchecked") List<String> labels = (List<String>) r[5];
      list.add(new TemplateTask((String) r[2], (String) r[3], (Integer) r[4], labels, parent < 0 ? null : parent, offset(start, (LocalDate) r[6])));
    }
    if (list.size() > 500) throw ApiException.badRequest("too_big", "A template can hold up to 500 tasks.");
    var spec = new TemplateSpec(milestones, list);
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into project_templates (id, tenant_id, name, description, spec, created_by) values (:id, cb_current_tenant(), :n, :d, cast(:s as jsonb), :m)")
        .param("id", id).param("n", title).param("d", description == null ? "" : description.strip()).param("s", json.writeValueAsString(spec))
        .param("m", me).update();
    audit.record("project_template.created", "project_template", id, Map.of("name", title));
    return new TemplateSummary(id, title, description == null ? "" : description.strip(), milestones.size(), list.size());
  }

  private static @Nullable Integer offset(LocalDate start, @Nullable LocalDate date) {
    return date == null ? null : (int) java.time.temporal.ChronoUnit.DAYS.between(start, date);
  }

  public TemplateDetail template(UUID id) {
    var me = member();
    return jdbc.sql("""
            select t.id, t.name, t.description, t.spec::text, u.name, t.created_by
            from project_templates t join memberships m on m.id = t.created_by join users u on u.id = m.user_id where t.id = :id""")
        .param("id", id)
        .query((rs, n) -> new TemplateDetail(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), parse(rs.getString(4)), rs.getString(5),
            rs.getObject(6, UUID.class).equals(me) || manages(me)))
        .optional().orElseThrow(() -> ApiException.notFound("That template doesn't exist."));
  }

  /** Changes a saved template: its name, description, or its milestones and tasks. Absent fields stay as they are. */
  public TemplateDetail updateTemplate(UUID id, @Nullable String name, @Nullable String description, @Nullable TemplateSpec spec) {
    var current = template(id);
    if (!current.canEdit()) throw ApiException.forbidden("Only the template's author or a manager can change it.");
    String title = current.name();
    if (name != null) {
      title = name.strip();
      if (title.isEmpty() || title.length() > 120) throw ApiException.badRequest("invalid_name", "Give the template a name of up to 120 characters.");
      String taken = title;
      if (jdbc.sql("select id from project_templates where name = :n").param("n", taken).query(UUID.class).list().stream().anyMatch(t -> !t.equals(id)))
        throw ApiException.conflict("name_taken", "A template with that name already exists.");
    }
    var shape = spec == null ? current.spec() : checkSpec(spec);
    jdbc.sql("update project_templates set name = :n, description = :d, spec = cast(:s as jsonb) where id = :id")
        .param("id", id).param("n", title).param("d", description == null ? current.description() : description.strip())
        .param("s", json.writeValueAsString(shape)).update();
    audit.record("project_template.updated", "project_template", id, Map.of("name", title));
    return template(id);
  }

  /**
   * A template's shape has to make sense before it is saved: names and titles present, priorities 0 to 4, offsets
   * within ten years, and a subtask's parent an earlier task (so starting a project can create parents first).
   */
  private static TemplateSpec checkSpec(TemplateSpec spec) {
    var milestones = spec.milestones() == null ? List.<TemplateMilestone>of() : spec.milestones();
    var list = spec.tasks() == null ? List.<TemplateTask>of() : spec.tasks();
    if (milestones.size() > 100) throw ApiException.badRequest("too_big", "A template can hold up to 100 milestones.");
    if (list.size() > 500) throw ApiException.badRequest("too_big", "A template can hold up to 500 tasks.");
    var outM = new ArrayList<TemplateMilestone>();
    for (var m : milestones) {
      String n = m.name() == null ? "" : m.name().strip();
      if (n.isEmpty() || n.length() > 120) throw ApiException.badRequest("invalid_milestone", "Every milestone needs a name of up to 120 characters.");
      checkOffset(m.offsetDays());
      outM.add(new TemplateMilestone(n, m.description() == null ? "" : m.description().strip(), m.offsetDays()));
    }
    var outT = new ArrayList<TemplateTask>();
    for (int i = 0; i < list.size(); i++) {
      var t = list.get(i);
      String title = t.title() == null ? "" : t.title().strip();
      if (title.isEmpty() || title.length() > 300) throw ApiException.badRequest("invalid_task", "Every task needs a title of up to 300 characters.");
      if (t.priority() < 0 || t.priority() > 4) throw ApiException.badRequest("invalid_priority", "Priority is 0 (none) to 4 (urgent).");
      if (t.parent() != null && (t.parent() < 0 || t.parent() >= i))
        throw ApiException.badRequest("invalid_parent", "A subtask's parent has to be a task listed before it.");
      checkOffset(t.offsetDays());
      var labels = t.labels() == null ? List.<String>of() : t.labels().stream().map(String::strip).filter(l -> !l.isEmpty()).distinct().toList();
      if (labels.size() > 20 || labels.stream().anyMatch(l -> l.length() > 50)) throw ApiException.badRequest("invalid_labels", "Up to 20 tags of 50 characters.");
      outT.add(new TemplateTask(title, t.description() == null ? "" : t.description().strip(), t.priority(), labels, t.parent(), t.offsetDays()));
    }
    return new TemplateSpec(outM, outT);
  }

  private static void checkOffset(@Nullable Integer days) {
    if (days != null && Math.abs(days) > 3650) throw ApiException.badRequest("invalid_offset", "Keep dates within ten years of the project start.");
  }

  public void deleteTemplate(UUID id) {
    var me = member();
    var owner = jdbc.sql("select created_by from project_templates where id = :id").param("id", id).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That template doesn't exist."));
    if (!owner.equals(me) && !manages(me)) throw ApiException.forbidden("Only the template's author or a manager can delete it.");
    jdbc.sql("delete from project_templates where id = :id").param("id", id).update();
    audit.record("project_template.deleted", "project_template", id, Map.of());
  }

  /** Starts a project from a template. The caller becomes its owner, as with any new project. */
  public Projects.WorkProject instantiate(UUID templateId, String key, String name, @Nullable LocalDate startDate) {
    var me = member();
    var spec = parse(jdbc.sql("select spec::text from project_templates where id = :id").param("id", templateId).query(String.class)
        .optional().orElseThrow(() -> ApiException.notFound("That template doesn't exist.")));
    LocalDate start = startDate == null ? LocalDate.now() : startDate;
    var project = projects.create(key, name, null, null, null, start, null, null, null);
    for (var m : spec.milestones()) {
      plan.createMilestone(project.id(), m.name(), m.description(), m.offsetDays() == null ? null : start.plusDays(m.offsetDays()));
    }
    var created = new ArrayList<UUID>();
    for (var t : spec.tasks()) {
      UUID parent = t.parent() == null || t.parent() >= created.size() ? null : created.get(t.parent());
      var made = tasks.create(project.id(), t.title(), parent, t.description(), null, t.priority(), null,
          t.offsetDays() == null ? null : start.plusDays(t.offsetDays()), t.labels(), null);
      created.add(made.id());
    }
    audit.record("project.from_template", "project", project.id(), Map.of("templateId", templateId.toString()));
    return projects.get(project.id());
  }
}
