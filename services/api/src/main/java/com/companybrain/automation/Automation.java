package com.companybrain.automation;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Workflows: when something happens (trigger), walk a graph of steps: check conditions, do actions,
 * ask someone to approve, or wait. Each workflow keeps its versions; a run finishes on the version it
 * started with (ADR 0042). Workflows are managed by people who manage the organisation. Actions run
 * with the rights of whoever caused the trigger, or for a schedule the manager who published it; a
 * workflow never grants more access. Outgoing webhooks are sent after the transaction commits (ADR 0023).
 */
@Service
@Transactional
public class Automation {
  static final int MAX_DEPTH = 3;
  static final int MAX_ACTIONS = 10;
  /** Steps one run may take, counting every step it passes through. */
  static final int MAX_RUN_STEPS = 100;
  static final Duration MAX_WAIT = Duration.ofDays(30);
  static final List<String> TRIGGERS = List.of("task.created", "task.status_changed", "request.created", "webhook.received", "schedule");
  static final List<String> OPS = List.of("eq", "ne", "contains", "gt", "lt");
  private static final ThreadLocal<Integer> DEPTH = ThreadLocal.withInitial(() -> 0);
  static final JsonMapper JSON = JsonMapper.builder().build();
  private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
  private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() { };

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Notifications notifications;
  private final AuditLog audit;
  private final UrlGuard urls;
  private final RunLog runLog;
  private final List<ActionHandler> handlers;
  private final TransactionTemplate tx;

  Automation(JdbcClient jdbc, PermissionService permissions, Notifications notifications, AuditLog audit, UrlGuard urls, RunLog runLog,
      List<ActionHandler> handlers, PlatformTransactionManager txManager) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.notifications = notifications;
    this.audit = audit;
    this.urls = urls;
    this.runLog = runLog;
    this.handlers = handlers;
    this.tx = new TransactionTemplate(txManager);
    this.tx.setPropagationBehavior(TransactionTemplate.PROPAGATION_REQUIRES_NEW);
  }

  public record Rule(UUID id, String name, boolean enabled,
      @Schema(allowableValues = {"task.created", "task.status_changed", "request.created", "webhook.received", "schedule"}) String trigger,
      List<Map<String, Object>> conditions, List<Map<String, Object>> actions, @Nullable String webhookToken,
      @Nullable Integer publishedVersion, @Nullable Integer draftVersion, @Nullable Schedules.Schedule schedule, @Nullable Instant nextRunAt,
      int stepCount, @Nullable Instant lastRunAt, @Nullable String lastRunStatus) {}

  public record Run(UUID id, UUID ruleId, String ruleName, String trigger,
      @Schema(allowableValues = {"succeeded", "failed", "waiting", "rejected", "skipped", "cancelled"}) String status,
      List<String> log, Instant startedAt, @Nullable Instant finishedAt, @Nullable Integer version, @Nullable Instant wakeAt) {}

  public record Approval(UUID id, UUID runId, String title, String ruleName, @Schema(allowableValues = {"pending", "approved", "rejected"}) String status,
      String comment, Instant createdAt) {}

  public record Version(int version, @Schema(allowableValues = {"draft", "published", "retired"}) String status, String createdByName, Instant createdAt,
      @Nullable Instant publishedAt) {}

  public record GraphView(@Nullable Integer version, @Schema(allowableValues = {"draft", "published", "retired", "legacy"}) String status, Graph graph,
      List<Graph.Problem> problems) {}

  public record TriggerInfo(String id, String label, List<String> fields) {}

  public record Catalog(List<TriggerInfo> triggers, List<String> actions) {}

  private boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  private SessionUser requireManager() {
    var me = CurrentUser.require();
    if (!manages(me.membershipId())) throw ApiException.forbidden("Only people who manage the organisation can change workflows.");
    return me;
  }

  // ---- What can be built ---------------------------------------------------------------------

  private static final List<String> TASK_FIELDS = List.of("taskId", "projectId", "key", "title", "status", "statusKind", "priority", "assigneeId");

  @Transactional(readOnly = true)
  public Catalog catalog() {
    requireManager();
    var actions = new ArrayList<String>(List.of("notify", "webhook"));
    handlers.stream().map(ActionHandler::type).sorted().forEach(actions::add);
    var changed = new ArrayList<>(TASK_FIELDS);
    changed.add("fromStatus");
    return new Catalog(List.of(
        new TriggerInfo("task.created", "A task is created", TASK_FIELDS),
        new TriggerInfo("task.status_changed", "A task changes status", changed),
        new TriggerInfo("request.created", "A service request is sent", List.of("requestId", "formId", "formName", "category", "requesterId", "title", "priority")),
        new TriggerInfo("webhook.received", "An outside system calls the workflow", List.of()),
        new TriggerInfo("schedule", "On a schedule", List.of("scheduledFor"))), actions);
  }

  // ---- Workflows ---------------------------------------------------------------------------

  private static final String RULE_SELECT = """
      select r.id, r.name, r.enabled, r.trigger_type, r.conditions, r.actions, r.webhook_token, r.published_version,
             (select v.version from automation_rule_versions v where v.rule_id = r.id and v.status = 'draft'),
             r.schedule, r.next_run_at,
             coalesce((select jsonb_array_length(v.graph -> 'steps') from automation_rule_versions v where v.rule_id = r.id and v.version = r.published_version),
                      jsonb_array_length(r.actions) + case when jsonb_array_length(r.conditions) > 0 then 1 else 0 end),
             lr.started_at, lr.status
      from automation_rules r
      left join lateral (select started_at, status from automation_runs ru where ru.rule_id = r.id order by started_at desc limit 1) lr on true""";

  private Rule rule(java.sql.ResultSet rs) throws java.sql.SQLException {
    var next = rs.getObject(11, OffsetDateTime.class);
    var last = rs.getObject(13, OffsetDateTime.class);
    String schedule = rs.getString(10);
    return new Rule(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getString(4), parse(rs.getString(5)), parse(rs.getString(6)),
        rs.getString(7), (Integer) rs.getObject(8), (Integer) rs.getObject(9), schedule == null ? null : JSON.readValue(schedule, Schedules.Schedule.class),
        next == null ? null : next.toInstant(), rs.getInt(12), last == null ? null : last.toInstant(), rs.getString(14));
  }

  @Transactional(readOnly = true)
  public List<Rule> rules() {
    requireManager();
    return jdbc.sql(RULE_SELECT + " order by lower(r.name)").query((rs, n) -> rule(rs)).list();
  }

  @Transactional(readOnly = true)
  public Rule get(UUID id) {
    requireManager();
    return find(id);
  }

  private static List<Map<String, Object>> parse(String json) {
    return JSON.readValue(json, new TypeReference<List<Map<String, Object>>>() { });
  }

  /**
   * Makes a workflow. Give either the old shape (conditions and actions) or a graph; it is published
   * as version 1 straight away. With {@code draft} the graph is only saved, and the workflow stays off
   * until it is published.
   */
  public Rule create(String name, String trigger, @Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions, boolean enabled,
      @Nullable Graph graph, @Nullable Schedules.Schedule schedule, boolean draft) {
    var me = requireManager();
    checkName(name);
    checkTrigger(trigger, schedule);
    Graph g;
    if (graph != null) {
      g = graph;
    } else {
      checkLegacy(conditions, actions);
      g = Graph.fromRule(conditions == null ? List.of() : conditions, actions);
    }
    if (!draft) failOn(problems(g));
    UUID id = UUID.randomUUID();
    String token = "webhook.received".equals(trigger) ? token() : null;
    jdbc.sql("""
        insert into automation_rules (id, tenant_id, name, enabled, trigger_type, conditions, actions, webhook_token, created_by, schedule, run_as)
        values (?, ?, ?, ?, ?, cast(? as jsonb), cast(? as jsonb), ?, ?, cast(? as jsonb), ?)""")
        .params(id, TenantContext.require(), name.strip(), enabled && !draft, trigger, JSON.writeValueAsString(graph == null && conditions != null ? conditions : List.of()),
            JSON.writeValueAsString(graph == null ? actions : List.of()), token, me.membershipId(), schedule == null ? null : JSON.writeValueAsString(schedule), me.membershipId())
        .update();
    insertVersion(id, 1, g, draft ? "draft" : "published", me.membershipId());
    if (!draft) jdbc.sql("update automation_rules set published_version = 1 where id = ?").param(id).update();
    plan(id);
    audit.record("automation.rule_created", "automation_rule", id, Map.of("name", name));
    return find(id);
  }

  public Rule update(UUID id, @Nullable String name, @Nullable Boolean enabled, @Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions,
      @Nullable String trigger, @Nullable Schedules.Schedule schedule) {
    var me = requireManager();
    var current = find(id);
    if (name != null) checkName(name);
    String newTrigger = trigger == null ? current.trigger() : trigger;
    var newSchedule = schedule == null ? current.schedule() : schedule;
    if (trigger != null || schedule != null) checkTrigger(newTrigger, newSchedule);
    if (Boolean.TRUE.equals(enabled) && current.publishedVersion() == null && !legacy(id)) {
      throw ApiException.badRequest("not_published", "Publish the workflow before turning it on.");
    }
    if (conditions != null || actions != null) {
      var conds = conditions == null ? current.conditions() : conditions;
      var acts = actions == null ? current.actions() : actions;
      checkLegacy(conds, acts);
      snapshotLegacy(id, current, me.membershipId());
      var g = Graph.fromRule(conds, acts);
      failOn(problems(g));
      int v = nextVersion(id);
      retirePublished(id);
      insertVersion(id, v, g, "published", me.membershipId());
      jdbc.sql("update automation_rules set conditions = cast(? as jsonb), actions = cast(? as jsonb), published_version = ?, run_as = ? where id = ?")
          .params(JSON.writeValueAsString(conds), JSON.writeValueAsString(acts), v, me.membershipId(), id).update();
    }
    String token = current.webhookToken();
    if ("webhook.received".equals(newTrigger) && token == null) token = token();
    jdbc.sql("update automation_rules set name = ?, enabled = ?, trigger_type = ?, schedule = cast(? as jsonb), webhook_token = ? where id = ?")
        .params(name == null ? current.name() : name.strip(), enabled == null ? current.enabled() : enabled, newTrigger,
            "schedule".equals(newTrigger) && newSchedule != null ? JSON.writeValueAsString(newSchedule) : null, "webhook.received".equals(newTrigger) ? token : null, id).update();
    plan(id);
    audit.record("automation.rule_changed", "automation_rule", id, Map.of());
    return find(id);
  }

  public void delete(UUID id) {
    requireManager();
    find(id);
    jdbc.sql("delete from automation_rules where id = ?").param(id).update();
    audit.record("automation.rule_deleted", "automation_rule", id, Map.of());
  }

  private Rule find(UUID id) {
    return jdbc.sql(RULE_SELECT + " where r.id = ?").param(id).query((rs, n) -> rule(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("That workflow doesn't exist."));
  }

  /** Sets when a scheduled workflow next runs, or clears it. */
  private void plan(UUID id) {
    var r = find(id);
    Instant next = r.enabled() && "schedule".equals(r.trigger()) && r.schedule() != null && r.publishedVersion() != null ? Schedules.next(r.schedule(), Instant.now()) : null;
    jdbc.sql("update automation_rules set next_run_at = ? where id = ?").params(next == null ? null : next.atOffset(ZoneOffset.UTC), id).update();
  }

  private static void checkName(String name) {
    if (name == null || name.isBlank() || name.strip().length() > 120) throw ApiException.badRequest("bad_name", "Name the workflow in under 120 characters.");
  }

  private static void checkTrigger(String trigger, @Nullable Schedules.Schedule schedule) {
    if (!TRIGGERS.contains(trigger)) throw ApiException.badRequest("bad_trigger", "Unknown trigger.");
    if ("schedule".equals(trigger)) Schedules.check(schedule);
  }

  private void checkLegacy(@Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions) {
    if (conditions != null) checkConditions(conditions);
    if (actions == null || actions.isEmpty() || actions.size() > MAX_ACTIONS) throw ApiException.badRequest("bad_actions", "Add 1 to " + MAX_ACTIONS + " actions.");
    for (var a : actions) {
      if ("approval".equals(a.get("type"))) checkApproval(a);
      else checkAction(a);
    }
  }

  private static void checkConditions(List<?> conditions) {
    for (var o : conditions) {
      if (!(o instanceof Map<?, ?> c) || !(c.get("field") instanceof String f) || f.isBlank() || !OPS.contains(c.get("op"))) {
        throw ApiException.badRequest("bad_condition", "A condition needs a field and eq, ne, contains, gt or lt.");
      }
    }
  }

  private void checkAction(Map<String, Object> a) {
    String type = String.valueOf(a.get("type"));
    switch (type) {
      case "notify" -> {
        if (!(a.get("membershipId") instanceof String) && !(a.get("payloadField") instanceof String)) throw ApiException.badRequest("bad_action", "Say who to notify.");
      }
      case "webhook" -> urls.check(String.valueOf(a.get("url")));
      default -> {
        if (handlers.stream().noneMatch(h -> h.type().equals(type))) throw ApiException.badRequest("bad_action", "Unknown action \"" + type + "\".");
      }
    }
  }

  private void checkApproval(Map<String, Object> a) {
    if (!(a.get("approverId") instanceof String s) || jdbc.sql("select count(*) from memberships where id::text = ? and status = 'active'").param(s).query(Integer.class).single() == 0) {
      throw ApiException.badRequest("bad_action", "Choose who approves.");
    }
  }

  private static Duration waitFor(Map<String, Object> config) {
    long amount = config.get("amount") instanceof Number n ? n.longValue() : 0;
    String unit = String.valueOf(config.get("unit"));
    if (amount < 1) throw ApiException.badRequest("bad_wait", "Wait at least one minute.");
    var d = switch (unit) {
      case "minutes" -> Duration.ofMinutes(amount);
      case "hours" -> Duration.ofHours(amount);
      case "days" -> Duration.ofDays(amount);
      default -> throw ApiException.badRequest("bad_wait", "Wait in minutes, hours or days.");
    };
    if (d.compareTo(MAX_WAIT) > 0) throw ApiException.badRequest("bad_wait", "Wait at most 30 days.");
    return d;
  }

  /** Everything that stops a graph from being published: its shape, then each step's settings. */
  List<Graph.Problem> problems(Graph g) {
    var out = new ArrayList<>(g.shapeProblems());
    for (var s : g.steps()) {
      var config = s.config() == null ? Map.<String, Object>of() : s.config();
      try {
        switch (s.type()) {
          case "condition" -> {
            if (!(config.get("conditions") instanceof List<?> l) || l.isEmpty()) throw ApiException.badRequest("bad_condition", "Add something to check.");
            checkConditions(l);
            if (s.yes() == null && s.no() == null) throw ApiException.badRequest("bad_condition", "Connect what happens next.");
          }
          case "action" -> checkAction(config);
          case "approval" -> checkApproval(config);
          case "wait" -> waitFor(config);
          default -> { }
        }
      } catch (ApiException e) {
        out.add(new Graph.Problem(s.id(), e.getMessage()));
      }
    }
    return out;
  }

  private static void failOn(List<Graph.Problem> problems) {
    if (problems.isEmpty()) return;
    String first = problems.getFirst().message();
    throw ApiException.badRequest("bad_graph", problems.size() == 1 ? first : "Fix " + problems.size() + " problems first. " + first);
  }

  private static String token() {
    byte[] b = new byte[24];
    new SecureRandom().nextBytes(b);
    return HexFormat.of().formatHex(b);
  }

  // ---- Versions ----------------------------------------------------------------------------

  private void insertVersion(UUID ruleId, int version, Graph g, String status, UUID by) {
    jdbc.sql("""
        insert into automation_rule_versions (id, tenant_id, rule_id, version, graph, status, created_by, published_at)
        values (?, ?, ?, ?, cast(? as jsonb), ?, ?, case when ? = 'published' then now() end)""")
        .params(UUID.randomUUID(), TenantContext.require(), ruleId, version, JSON.writeValueAsString(g), status, by, status).update();
  }

  private int nextVersion(UUID ruleId) {
    return jdbc.sql("select coalesce(max(version), 0) + 1 from automation_rule_versions where rule_id = ?").param(ruleId).query(Integer.class).single();
  }

  private void retirePublished(UUID ruleId) {
    jdbc.sql("update automation_rule_versions set status = 'retired' where rule_id = ? and status = 'published'").param(ruleId).update();
  }

  /** A rule from before versions: true when it has none and runs from its conditions and actions. */
  private boolean legacy(UUID ruleId) {
    return jdbc.sql("select count(*) from automation_rule_versions where rule_id = ?").param(ruleId).query(Integer.class).single() == 0;
  }

  /** Before the first change to a rule from before versions, keeps what it was as version 1, so paused runs can finish on it. */
  private void snapshotLegacy(UUID ruleId, Rule current, UUID by) {
    if (!legacy(ruleId)) return;
    insertVersion(ruleId, 1, Graph.fromRule(current.conditions(), current.actions()), "published", by);
    jdbc.sql("update automation_rules set published_version = 1 where id = ?").param(ruleId).update();
  }

  private Graph readGraph(String json) {
    return JSON.readValue(json, Graph.class);
  }

  /** The graph a run uses: its version, or for a rule from before versions its conditions and actions. Null when there is nothing to run. */
  private @Nullable Graph graphFor(UUID ruleId, @Nullable Integer version) {
    if (version == null) {
      var v1 = jdbc.sql("select graph from automation_rule_versions where rule_id = ? and version = 1").param(ruleId).query(String.class).optional();
      if (v1.isPresent()) return readGraph(v1.get());
      return jdbc.sql("select conditions, actions from automation_rules where id = ?").param(ruleId)
          .query((rs, n) -> Graph.fromRule(parse(rs.getString(1)), parse(rs.getString(2)))).optional().orElse(null);
    }
    return jdbc.sql("select graph from automation_rule_versions where rule_id = ? and version = ?").params(ruleId, version).query(String.class).optional().map(this::readGraph).orElse(null);
  }

  @Transactional(readOnly = true)
  public List<Version> versions(UUID ruleId) {
    requireManager();
    find(ruleId);
    return jdbc.sql("""
        select v.version, v.status, u.name, v.created_at, v.published_at from automation_rule_versions v
        join memberships m on m.id = v.created_by join users u on u.id = m.user_id where v.rule_id = ? order by v.version desc""").param(ruleId)
        .query((rs, n) -> new Version(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class).toInstant(),
            Optional.ofNullable(rs.getObject(5, OffsetDateTime.class)).map(OffsetDateTime::toInstant).orElse(null))).list();
  }

  /** The graph to edit: the draft if there is one, otherwise the published version (or a chosen one). */
  @Transactional(readOnly = true)
  public GraphView graph(UUID ruleId, @Nullable Integer version) {
    requireManager();
    var r = find(ruleId);
    Integer v = version != null ? version : r.draftVersion() != null ? r.draftVersion() : r.publishedVersion();
    if (v == null) {
      var g = Graph.fromRule(r.conditions(), r.actions());
      return new GraphView(null, "legacy", g, problems(g));
    }
    var row = jdbc.sql("select graph, status from automation_rule_versions where rule_id = ? and version = ?").params(ruleId, v)
        .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2)}).optional().orElseThrow(() -> ApiException.notFound("That version doesn't exist."));
    var g = readGraph((String) row[0]);
    return new GraphView(v, (String) row[1], g, problems(g));
  }

  /** Saves the graph being edited without changing what runs. Problems are reported, not refused. */
  public GraphView saveDraft(UUID ruleId, Graph g) {
    var me = requireManager();
    var r = find(ruleId);
    if (g.steps().size() > Graph.MAX_STEPS) throw ApiException.badRequest("bad_graph", "A workflow can have at most " + Graph.MAX_STEPS + " steps.");
    snapshotLegacy(ruleId, r, me.membershipId());
    var draft = find(ruleId).draftVersion();
    if (draft != null) {
      jdbc.sql("update automation_rule_versions set graph = cast(? as jsonb), created_by = ?, created_at = now() where rule_id = ? and version = ?")
          .params(JSON.writeValueAsString(g), me.membershipId(), ruleId, draft).update();
    } else {
      draft = nextVersion(ruleId);
      insertVersion(ruleId, draft, g, "draft", me.membershipId());
    }
    return new GraphView(draft, "draft", g, problems(g));
  }

  public void discardDraft(UUID ruleId) {
    requireManager();
    find(ruleId);
    jdbc.sql("delete from automation_rule_versions where rule_id = ? and status = 'draft'").param(ruleId).update();
  }

  /** Copies an earlier version into the draft, to look at or publish again. */
  public GraphView restore(UUID ruleId, int version) {
    var view = graph(ruleId, version);
    return saveDraft(ruleId, view.graph());
  }

  /** Makes the draft the version that runs. New runs use it; runs already going finish on the version they started with. */
  public Rule publish(UUID ruleId) {
    var me = requireManager();
    var r = find(ruleId);
    if (r.draftVersion() == null) throw ApiException.badRequest("no_draft", "There are no changes to publish.");
    failOn(problems(graph(ruleId, r.draftVersion()).graph()));
    retirePublished(ruleId);
    jdbc.sql("update automation_rule_versions set status = 'published', published_at = now() where rule_id = ? and version = ?").params(ruleId, r.draftVersion()).update();
    jdbc.sql("update automation_rules set published_version = ?, run_as = ? where id = ?").params(r.draftVersion(), me.membershipId(), ruleId).update();
    plan(ruleId);
    audit.record("automation.rule_published", "automation_rule", ruleId, Map.of("version", r.draftVersion()));
    return find(ruleId);
  }

  // ---- Firing ------------------------------------------------------------------------------

  /** Called by other modules when something happens. Starts every enabled workflow for the trigger. */
  public void fire(String trigger, Map<String, Object> payload) {
    if (DEPTH.get() >= MAX_DEPTH) return;
    var rules = jdbc.sql("select id, published_version from automation_rules where enabled and trigger_type = ?").param(trigger)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2)}).list();
    DEPTH.set(DEPTH.get() + 1);
    try {
      for (var r : rules) start((UUID) r[0], (Integer) r[1], payload, null);
    } finally {
      DEPTH.set(DEPTH.get() - 1);
    }
  }

  /** An outside system calls a workflow's webhook. The token in the address is the proof. */
  public int fireWebhook(UUID ruleId, String token, Map<String, Object> body) {
    var r = jdbc.sql("select webhook_token, enabled, published_version from automation_rules where id = ? and trigger_type = 'webhook.received'").param(ruleId)
        .query((rs, n) -> new Object[] {rs.getString(1), rs.getBoolean(2), rs.getObject(3)}).optional().orElseThrow(() -> ApiException.forbidden("The webhook isn't valid."));
    if (r[0] == null || !MessageDigest.isEqual(((String) r[0]).getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8))) {
      throw ApiException.forbidden("The webhook isn't valid.");
    }
    if (!(Boolean) r[1]) return 0;
    return start(ruleId, (Integer) r[2], body, null) == null ? 0 : 1;
  }

  /** A manager runs a workflow by hand, as themselves, to try it. */
  public Run runNow(UUID ruleId, @Nullable Map<String, Object> payload) {
    requireManager();
    var r = find(ruleId);
    if (r.publishedVersion() == null && !legacy(ruleId)) throw ApiException.badRequest("not_published", "Publish the workflow before running it.");
    var data = new HashMap<String, Object>(payload == null ? Map.of() : payload);
    if ("schedule".equals(r.trigger())) data.putIfAbsent("scheduledFor", Instant.now().toString());
    UUID run = start(ruleId, r.publishedVersion(), data, null);
    return runs(ruleId).stream().filter(x -> x.id().equals(run)).findFirst().orElseThrow();
  }

  /**
   * Starts a run and walks it as far as it goes now. With a slot (a scheduled time) a second start for
   * the same slot does nothing. Returns the run, or null when there was nothing to run.
   */
  private @Nullable UUID start(UUID ruleId, @Nullable Integer version, Map<String, Object> payload, @Nullable Instant slot) {
    if (version == null && !legacy(ruleId)) return null; // only a draft so far
    var g = graphFor(ruleId, version);
    if (g == null || g.start() == null) return null;
    UUID runId = UUID.randomUUID();
    UUID actor = CurrentUser.get().map(SessionUser::membershipId).orElse(null);
    String trigger = jdbc.sql("select trigger_type from automation_rules where id = ?").param(ruleId).query(String.class).single();
    int made = jdbc.sql("""
        insert into automation_runs (id, tenant_id, rule_id, trigger_type, payload, status, actor_id, version, slot)
        values (?, ?, ?, ?, cast(? as jsonb), 'waiting', ?, ?, ?) on conflict (rule_id, slot) where slot is not null do nothing""")
        .params(runId, TenantContext.require(), ruleId, trigger, JSON.writeValueAsString(payload), actor, version, slot == null ? null : slot.atOffset(ZoneOffset.UTC)).update();
    if (made == 0) return null;
    advance(runId, g, g.start(), payload, 0, false);
    return runId;
  }

  /**
   * Walks the graph from a step until the run ends or has to wait (for an approval or for time).
   * {@code acted} says whether anything has happened yet: a run that stops at its first check before
   * doing anything is "skipped", as rules always were.
   */
  private void advance(UUID runId, Graph g, @Nullable String from, Map<String, Object> payload, int stepsSoFar, boolean acted) {
    var log = new ArrayList<String>();
    String at = from;
    int steps = stepsSoFar;
    while (at != null) {
      if (++steps > MAX_RUN_STEPS) {
        log.add("Stopped after " + MAX_RUN_STEPS + " steps");
        finish(runId, "failed", log, steps);
        return;
      }
      var s = g.step(at);
      if (s == null) {
        log.add("A step is missing, so the run stopped");
        finish(runId, "failed", log, steps);
        return;
      }
      var config = s.config() == null ? Map.<String, Object>of() : s.config();
      switch (s.type()) {
        case "condition" -> {
          @SuppressWarnings("unchecked") var conds = config.get("conditions") instanceof List<?> l ? (List<Map<String, Object>>) l : List.<Map<String, Object>>of();
          boolean ok = matches(conds, payload, "any".equals(config.get("match")));
          String next = ok ? s.yes() : s.no();
          if (next == null && !acted && !ok) {
            log.add("Conditions did not match");
            finish(runId, "skipped", log, steps);
            return;
          }
          log.add("Checked " + label(s) + ": " + (ok ? "yes" : "no"));
          at = next;
        }
        case "action" -> {
          acted = true;
          String type = String.valueOf(config.get("type"));
          try {
            String line = act(runId, type, config, payload);
            log.add(line);
            if (line.contains("Refused")) {
              finish(runId, "failed", log, steps);
              return;
            }
          } catch (RuntimeException e) {
            log.add(type + " failed: " + (e instanceof ApiException ? e.getMessage() : "something went wrong"));
            finish(runId, "failed", log, steps);
            return;
          }
          at = s.next();
        }
        case "approval" -> {
          log.add(approval(runId, s, payload));
          pause(runId, log, steps, s.id(), null);
          return;
        }
        case "wait" -> {
          Instant until = Instant.now().plus(waitFor(config));
          log.add("Waiting until " + until.truncatedTo(java.time.temporal.ChronoUnit.MINUTES));
          pause(runId, log, steps, s.next(), until);
          return;
        }
        default -> {
          log.add("Unknown step, so the run stopped");
          finish(runId, "failed", log, steps);
          return;
        }
      }
    }
    finish(runId, "succeeded", log, steps);
  }

  private static String label(Graph.Step s) {
    return s.config() != null && s.config().get("label") instanceof String l && !l.isBlank() ? "“" + l.strip() + "”" : "the conditions";
  }

  private String act(UUID runId, String type, Map<String, Object> config, Map<String, Object> payload) {
    return switch (type) {
      case "notify" -> notify(config, payload);
      case "webhook" -> webhook(runId, config, payload);
      default -> {
        var h = handlers.stream().filter(x -> x.type().equals(type)).findFirst().orElseThrow(() -> new IllegalStateException("Unknown action " + type));
        yield type + ": " + h.run(config, payload);
      }
    };
  }

  private void pause(UUID runId, List<String> log, int steps, @Nullable String node, @Nullable Instant wakeAt) {
    jdbc.sql("update automation_runs set status = 'waiting', log = log || cast(? as jsonb), steps = ?, current_node = ?, wake_at = ?, finished_at = null where id = ?")
        .params(JSON.writeValueAsString(log), steps, node, wakeAt == null ? null : wakeAt.atOffset(ZoneOffset.UTC), runId).update();
  }

  private void finish(UUID runId, String status, List<String> log, int steps) {
    jdbc.sql("update automation_runs set status = ?, log = log || cast(? as jsonb), steps = ?, current_node = null, wake_at = null, finished_at = now() where id = ?")
        .params(status, JSON.writeValueAsString(log), steps, runId).update();
  }

  static boolean matches(List<Map<String, Object>> conditions, Map<String, Object> payload) {
    return matches(conditions, payload, false);
  }

  /** All conditions must hold, or with {@code any} at least one (an empty list always holds). */
  static boolean matches(List<Map<String, Object>> conditions, Map<String, Object> payload, boolean any) {
    if (conditions.isEmpty()) return true;
    for (var c : conditions) {
      boolean ok = holds(c, payload);
      if (any && ok) return true;
      if (!any && !ok) return false;
    }
    return !any;
  }

  private static boolean holds(Map<String, Object> c, Map<String, Object> payload) {
    Object actual = payload.get(String.valueOf(c.get("field")));
    String have = actual == null ? "" : String.valueOf(actual);
    String want = c.get("value") == null ? "" : String.valueOf(c.get("value"));
    return switch (String.valueOf(c.get("op"))) {
      case "eq" -> have.equalsIgnoreCase(want);
      case "ne" -> !have.equalsIgnoreCase(want);
      case "contains" -> have.toLowerCase().contains(want.toLowerCase());
      case "gt" -> number(have) > number(want);
      case "lt" -> number(have) < number(want);
      default -> false;
    };
  }

  private static double number(String s) {
    try {
      return Double.parseDouble(s);
    } catch (NumberFormatException e) {
      return Double.NaN;
    }
  }

  /** Fills {{field}} in a text from the payload. */
  static String fill(String template, Map<String, Object> payload) {
    String out = template == null ? "" : template;
    for (var e : payload.entrySet()) out = out.replace("{{" + e.getKey() + "}}", String.valueOf(e.getValue()));
    return out;
  }

  private String notify(Map<String, Object> a, Map<String, Object> payload) {
    String id = a.get("membershipId") instanceof String s ? s : String.valueOf(payload.get(String.valueOf(a.get("payloadField"))));
    UUID target;
    try {
      target = UUID.fromString(id);
    } catch (IllegalArgumentException e) {
      return "Nobody to notify";
    }
    notifications.notify(target, NotificationType.AUTOMATION_NOTICE, fill(String.valueOf(a.getOrDefault("message", "A workflow ran")), payload), null,
        a.get("link") instanceof String l ? l : null, null);
    return "Notified " + target;
  }

  private String webhook(UUID runId, Map<String, Object> a, Map<String, Object> payload) {
    var uri = urls.check(String.valueOf(a.get("url")));
    UUID tenant = TenantContext.require();
    String body = JSON.writeValueAsString(payload);
    Runnable send = () -> CompletableFuture.runAsync(() -> {
      String result;
      try {
        var res = HTTP.send(HttpRequest.newBuilder(urls.check(uri.toString())).timeout(Duration.ofSeconds(10)).header("content-type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.discarding());
        result = "Webhook answered " + res.statusCode();
      } catch (Exception e) {
        result = "Webhook failed: " + e.getClass().getSimpleName();
      }
      String line = result;
      TenantContext.callAs(tenant, () -> {
        runLog.append(runId, line);
        return null;
      });
    });
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          send.run();
        }
      });
    } else {
      send.run();
    }
    return "Webhook to " + uri.getHost() + " queued";
  }

  private String approval(UUID runId, Graph.Step s, Map<String, Object> payload) {
    UUID approver = UUID.fromString(String.valueOf(s.config().get("approverId")));
    String title = fill(String.valueOf(s.config().getOrDefault("title", "Approval needed")), payload);
    jdbc.sql("insert into automation_approvals (id, tenant_id, run_id, approver_id, title, node_id) values (?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), runId, approver, title, s.id()).update();
    notifications.notify(approver, NotificationType.APPROVAL_REQUESTED, title, null, "/operations/workflows?tab=approvals", CurrentUser.get().map(SessionUser::membershipId).orElse(null));
    return "Waiting for approval from " + approver;
  }

  // ---- Approvals ---------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Approval> myApprovals() {
    var me = CurrentUser.require();
    return jdbc.sql("""
            select a.id, a.run_id, a.title, r.name, a.status, a.comment, a.created_at from automation_approvals a
            join automation_runs ru on ru.id = a.run_id join automation_rules r on r.id = ru.rule_id
            where a.approver_id = ? order by (a.status = 'pending') desc, a.created_at desc limit 100""").param(me.membershipId())
        .query((rs, n) -> new Approval(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getString(6), rs.getObject(7, OffsetDateTime.class).toInstant())).list();
  }

  private record Paused(UUID ruleId, @Nullable Integer version, Map<String, Object> payload, @Nullable String node, int nextAction, int steps, String status,
      @Nullable UUID actor) {}

  private Paused paused(UUID runId) {
    return jdbc.sql("select rule_id, version, payload, current_node, next_action, steps, status, actor_id from automation_runs where id = ?").param(runId)
        .query((rs, n) -> new Paused(rs.getObject(1, UUID.class), (Integer) rs.getObject(2), JSON.readValue(rs.getString(3), MAP), rs.getString(4), rs.getInt(5),
            rs.getInt(6), rs.getString(7), rs.getObject(8, UUID.class))).single();
  }

  public Approval decide(UUID approvalId, boolean approve, @Nullable String comment) {
    var me = CurrentUser.require();
    var row = jdbc.sql("select run_id, approver_id, status, node_id from automation_approvals where id = ?").param(approvalId)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)}).optional()
        .orElseThrow(() -> ApiException.notFound("That approval doesn't exist."));
    if (!me.membershipId().equals(row[1])) throw ApiException.notFound("That approval doesn't exist.");
    if (!"pending".equals(row[2])) throw ApiException.conflict("already_decided", "This was already decided.");
    jdbc.sql("update automation_approvals set status = ?, comment = ?, decided_at = now() where id = ?")
        .params(approve ? "approved" : "rejected", comment == null ? "" : comment.strip(), approvalId).update();
    UUID runId = (UUID) row[0];
    var p = paused(runId);
    if ("waiting".equals(p.status())) {
      var g = graphFor(p.ruleId(), p.version());
      // a run paused before graphs knows only the index of the action after the approval
      String node = row[3] != null ? (String) row[3] : p.node() != null ? p.node() : "a" + (p.nextAction() - 1);
      var step = g == null ? null : g.step(node);
      String line = (approve ? "Approved by " : "Rejected by ") + me.name() + (comment == null || comment.isBlank() ? "" : ": " + comment.strip());
      if (step == null) {
        finish(runId, "failed", List.of(line, "The workflow changed, so the run stopped"), p.steps());
      } else if (approve || step.rejected() != null) {
        jdbc.sql("update automation_runs set log = log || cast(? as jsonb) where id = ?").params(JSON.writeValueAsString(List.of(line)), runId).update();
        advance(runId, g, approve ? step.next() : step.rejected(), new HashMap<>(p.payload()), p.steps(), true);
      } else {
        finish(runId, "rejected", List.of(line), p.steps());
      }
    }
    return myApprovals().stream().filter(a -> a.id().equals(approvalId)).findFirst().orElseThrow();
  }

  /** Stops a run that is waiting. Its open approvals are closed. */
  public Run cancel(UUID runId) {
    var me = requireManager();
    var p = jdbc.sql("select status, rule_id, steps from automation_runs where id = ?").param(runId).query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getInt(3)})
        .optional().orElseThrow(() -> ApiException.notFound("That run doesn't exist."));
    if (!"waiting".equals(p[0])) throw ApiException.conflict("not_waiting", "Only a waiting run can be stopped.");
    jdbc.sql("update automation_approvals set status = 'rejected', comment = 'The run was stopped', decided_at = now() where run_id = ? and status = 'pending'").param(runId).update();
    finish(runId, "cancelled", List.of("Stopped by " + me.name()), (Integer) p[2]);
    audit.record("automation.run_cancelled", "automation_run", runId, Map.of());
    return runs((UUID) p[1]).stream().filter(r -> r.id().equals(runId)).findFirst().orElseThrow();
  }

  // ---- Scheduled and waiting work ------------------------------------------------------------

  /**
   * For the worker, inside one workspace: wakes runs whose wait is over and starts scheduled
   * workflows that are due. Each piece of work has its own transaction, so one failure stops nothing
   * else. A scheduled time is claimed once in the database, so it never runs twice. Returns how many
   * runs moved on.
   */
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public int runDue(Instant now) {
    int moved = 0;
    var waking = tx.execute(s -> jdbc.sql("select id from automation_runs where status = 'waiting' and wake_at <= ? order by wake_at limit 200")
        .param(now.atOffset(ZoneOffset.UTC)).query(UUID.class).list());
    for (UUID id : waking) {
      Boolean ok = tx.execute(s -> {
        int claimed = jdbc.sql("update automation_runs set wake_at = null where id = ? and status = 'waiting' and wake_at <= ?").params(id, now.atOffset(ZoneOffset.UTC)).update();
        if (claimed == 0) return false;
        var p = paused(id);
        var g = graphFor(p.ruleId(), p.version());
        if (g == null) {
          finish(id, "failed", List.of("The workflow is gone, so the run stopped"), p.steps());
          return true;
        }
        var done = actingAs(p.actor(), () -> {
          jdbc.sql("update automation_runs set log = log || '[\"Finished waiting\"]'::jsonb where id = ?").param(id).update();
          advance(id, g, p.node(), new HashMap<>(p.payload()), p.steps(), true);
          return true;
        });
        if (done == null) finish(id, "failed", List.of("The person this run acts for is no longer an active member"), p.steps());
        return true;
      });
      if (Boolean.TRUE.equals(ok)) moved++;
    }
    var due = tx.execute(s -> jdbc.sql("""
        select id, published_version, schedule, next_run_at, run_as from automation_rules
        where enabled and trigger_type = 'schedule' and next_run_at <= ? order by next_run_at limit 200""").param(now.atOffset(ZoneOffset.UTC))
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getObject(5, UUID.class)}).list());
    for (var r : due) {
      Boolean ok = tx.execute(s -> {
        UUID ruleId = (UUID) r[0];
        Instant slot = (Instant) r[3];
        var schedule = JSON.readValue((String) r[2], Schedules.Schedule.class);
        jdbc.sql("update automation_rules set next_run_at = ? where id = ? and next_run_at = ?")
            .params(Schedules.next(schedule, now).atOffset(ZoneOffset.UTC), ruleId, slot.atOffset(ZoneOffset.UTC)).update();
        UUID actor = (UUID) r[4];
        if (actor == null || !manages(actor)) {
          refuseSlot(ruleId, (Integer) r[1], slot, "The person who published this workflow no longer manages the workspace, so it didn't run");
          return true;
        }
        var started = actingAs(actor, () -> start(ruleId, (Integer) r[1], new HashMap<>(Map.of("scheduledFor", slot.toString())), slot));
        if (started == null && actingAs(actor, () -> true) == null) {
          refuseSlot(ruleId, (Integer) r[1], slot, "The person who published this workflow is no longer an active member, so it didn't run");
        }
        return started != null;
      });
      if (Boolean.TRUE.equals(ok)) moved++;
    }
    return moved;
  }

  /** Records a scheduled time that could not run, once, so the history says why. */
  private void refuseSlot(UUID ruleId, @Nullable Integer version, Instant slot, String why) {
    jdbc.sql("""
        insert into automation_runs (id, tenant_id, rule_id, trigger_type, payload, status, version, slot, log, finished_at)
        values (?, ?, ?, 'schedule', '{}', 'failed', ?, ?, cast(? as jsonb), now()) on conflict (rule_id, slot) where slot is not null do nothing""")
        .params(UUID.randomUUID(), TenantContext.require(), ruleId, version, slot.atOffset(ZoneOffset.UTC), JSON.writeValueAsString(List.of(why))).update();
  }

  /** Runs work as a member, with their access and nothing else; with nobody, as no one. Returns null if the member is no longer active. */
  @Nullable
  private <T> T actingAs(@Nullable UUID membershipId, Supplier<T> work) {
    SessionUser user = null;
    if (membershipId != null) {
      user = jdbc.sql("""
          select m.user_id, u.name, u.email from memberships m join users u on u.id = m.user_id
          where m.id = ? and m.status = 'active' and m.kind = 'member'""").param(membershipId)
          .query((rs, n) -> SessionUser.tenantUser(rs.getObject(1, UUID.class), TenantContext.require(), membershipId, rs.getString(2), rs.getString(3))).optional().orElse(null);
      if (user == null) return null;
    }
    var previous = SecurityContextHolder.getContext();
    var context = SecurityContextHolder.createEmptyContext();
    if (user != null) context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(user, null, List.of()));
    SecurityContextHolder.setContext(context);
    try {
      return work.get();
    } finally {
      SecurityContextHolder.setContext(previous);
    }
  }

  // ---- History -----------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Run> runs(@Nullable UUID ruleId) {
    requireManager();
    return jdbc.sql("""
            select ru.id, ru.rule_id, r.name, ru.trigger_type, ru.status, ru.log, ru.started_at, ru.finished_at, ru.version, ru.wake_at from automation_runs ru
            join automation_rules r on r.id = ru.rule_id where (cast(:rule as uuid) is null or ru.rule_id = cast(:rule as uuid))
            order by ru.started_at desc limit 100""").param("rule", ruleId)
        .query((rs, n) -> new Run(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
            parseLog(rs.getString(6)), rs.getObject(7, OffsetDateTime.class).toInstant(), instant(rs.getObject(8, OffsetDateTime.class)), (Integer) rs.getObject(9),
            instant(rs.getObject(10, OffsetDateTime.class)))).list();
  }

  private static @Nullable Instant instant(@Nullable OffsetDateTime t) {
    return t == null ? null : t.toInstant();
  }

  private static List<String> parseLog(String json) {
    return JSON.readValue(json, new TypeReference<List<String>>() { });
  }

  /** Used by tests to wait for an outgoing webhook's answer. */
  Optional<Run> latest(UUID ruleId) {
    return runs(ruleId).stream().findFirst();
  }
}
