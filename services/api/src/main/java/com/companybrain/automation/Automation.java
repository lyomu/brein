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
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Rules: when something happens (trigger) and the conditions hold, do the actions in order. An
 * action can ask someone to approve, which pauses the run until they decide. Rules are managed by
 * people who manage the organisation. Actions run with the rights of whoever caused the trigger
 * (a task action needs that person to be allowed to make tasks); a rule never grants more access.
 * Outgoing webhooks are sent after the transaction commits, never inside it (ADR 0023).
 */
@Service
@Transactional
public class Automation {
  static final int MAX_DEPTH = 3;
  static final int MAX_ACTIONS = 10;
  static final List<String> TRIGGERS = List.of("task.created", "task.status_changed", "request.created", "webhook.received");
  private static final ThreadLocal<Integer> DEPTH = ThreadLocal.withInitial(() -> 0);
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Notifications notifications;
  private final AuditLog audit;
  private final UrlGuard urls;
  private final RunLog runLog;
  private final List<ActionHandler> handlers;

  Automation(JdbcClient jdbc, PermissionService permissions, Notifications notifications, AuditLog audit, UrlGuard urls, RunLog runLog,
      List<ActionHandler> handlers) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.notifications = notifications;
    this.audit = audit;
    this.urls = urls;
    this.runLog = runLog;
    this.handlers = handlers;
  }

  public record Rule(UUID id, String name, boolean enabled, @Schema(allowableValues = {"task.created", "task.status_changed", "request.created", "webhook.received"}) String trigger,
      List<Map<String, Object>> conditions, List<Map<String, Object>> actions, @Nullable String webhookToken) {}

  public record Run(UUID id, UUID ruleId, String ruleName, String trigger, @Schema(allowableValues = {"succeeded", "failed", "waiting", "rejected", "skipped"}) String status,
      List<String> log, Instant startedAt) {}

  public record Approval(UUID id, UUID runId, String title, String ruleName, @Schema(allowableValues = {"pending", "approved", "rejected"}) String status,
      String comment, Instant createdAt) {}

  private boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  private void requireManager() {
    if (!manages(CurrentUser.require().membershipId())) throw ApiException.forbidden("Only people who manage the organisation can change workflows.");
  }

  // ---- Rules -------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Rule> rules() {
    requireManager();
    return jdbc.sql("select id, name, enabled, trigger_type, conditions, actions, webhook_token from automation_rules order by lower(name)")
        .query((rs, n) -> rule(rs)).list();
  }

  private Rule rule(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Rule(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getString(4), parse(rs.getString(5)), parse(rs.getString(6)), rs.getString(7));
  }

  private static List<Map<String, Object>> parse(String json) {
    return JSON.readValue(json, new TypeReference<List<Map<String, Object>>>() { });
  }

  public Rule create(String name, String trigger, @Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions, boolean enabled) {
    requireManager();
    var me = CurrentUser.require();
    check(name, trigger, conditions, actions);
    UUID id = UUID.randomUUID();
    String token = "webhook.received".equals(trigger) ? token() : null;
    jdbc.sql("insert into automation_rules (id, tenant_id, name, enabled, trigger_type, conditions, actions, webhook_token, created_by) values (?, ?, ?, ?, ?, cast(? as jsonb), cast(? as jsonb), ?, ?)")
        .params(id, TenantContext.require(), name.strip(), enabled, trigger, JSON.writeValueAsString(conditions == null ? List.of() : conditions),
            JSON.writeValueAsString(actions == null ? List.of() : actions), token, me.membershipId()).update();
    audit.record("automation.rule_created", "automation_rule", id, Map.of("name", name));
    return find(id);
  }

  public Rule update(UUID id, @Nullable String name, @Nullable Boolean enabled, @Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions) {
    requireManager();
    var current = find(id);
    check(name == null ? current.name() : name, current.trigger(), conditions == null ? current.conditions() : conditions, actions == null ? current.actions() : actions);
    jdbc.sql("update automation_rules set name = ?, enabled = ?, conditions = cast(? as jsonb), actions = cast(? as jsonb) where id = ?")
        .params(name == null ? current.name() : name.strip(), enabled == null ? current.enabled() : enabled,
            JSON.writeValueAsString(conditions == null ? current.conditions() : conditions), JSON.writeValueAsString(actions == null ? current.actions() : actions), id).update();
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
    return jdbc.sql("select id, name, enabled, trigger_type, conditions, actions, webhook_token from automation_rules where id = ?").param(id)
        .query((rs, n) -> rule(rs)).optional().orElseThrow(() -> ApiException.notFound("That workflow doesn't exist."));
  }

  private void check(String name, String trigger, @Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions) {
    if (name == null || name.isBlank() || name.strip().length() > 120) throw ApiException.badRequest("bad_name", "Name the workflow in under 120 characters.");
    if (!TRIGGERS.contains(trigger)) throw ApiException.badRequest("bad_trigger", "Unknown trigger.");
    if (conditions != null) for (var c : conditions) {
      if (!(c.get("field") instanceof String) || !List.of("eq", "ne", "contains", "gt", "lt").contains(c.get("op"))) throw ApiException.badRequest("bad_condition", "A condition needs a field and eq, ne, contains, gt or lt.");
    }
    if (actions == null || actions.isEmpty() || actions.size() > MAX_ACTIONS) throw ApiException.badRequest("bad_actions", "Add 1 to " + MAX_ACTIONS + " actions.");
    for (var a : actions) {
      String type = String.valueOf(a.get("type"));
      switch (type) {
        case "notify" -> {
          if (!(a.get("membershipId") instanceof String) && !(a.get("payloadField") instanceof String)) throw ApiException.badRequest("bad_action", "Say who to notify.");
        }
        case "webhook" -> urls.check(String.valueOf(a.get("url")));
        case "approval" -> {
          if (!(a.get("approverId") instanceof String s) || jdbc.sql("select count(*) from memberships where id = cast(? as uuid) and status = 'active'").param(s).query(Integer.class).single() == 0) {
            throw ApiException.badRequest("bad_action", "Choose who approves.");
          }
        }
        default -> {
          if (handlers.stream().noneMatch(h -> h.type().equals(type))) throw ApiException.badRequest("bad_action", "Unknown action \"" + type + "\".");
        }
      }
    }
  }

  private static String token() {
    byte[] b = new byte[24];
    new SecureRandom().nextBytes(b);
    return HexFormat.of().formatHex(b);
  }

  // ---- Firing ------------------------------------------------------------------------------

  /** Called by other modules when something happens. Runs every enabled rule for the trigger whose conditions hold. */
  public void fire(String trigger, Map<String, Object> payload) {
    if (DEPTH.get() >= MAX_DEPTH) return;
    var rules = jdbc.sql("select id, name, enabled, trigger_type, conditions, actions, webhook_token from automation_rules where enabled and trigger_type = ?").param(trigger)
        .query((rs, n) -> rule(rs)).list();
    DEPTH.set(DEPTH.get() + 1);
    try {
      for (var r : rules) run(r, payload);
    } finally {
      DEPTH.set(DEPTH.get() - 1);
    }
  }

  /** An outside system calls a rule's webhook. The token in the address is the proof. */
  public int fireWebhook(UUID ruleId, String token, Map<String, Object> body) {
    var r = jdbc.sql("select id, name, enabled, trigger_type, conditions, actions, webhook_token from automation_rules where id = ? and trigger_type = 'webhook.received'").param(ruleId)
        .query((rs, n) -> rule(rs)).optional().orElseThrow(() -> ApiException.forbidden("The webhook isn't valid."));
    if (r.webhookToken() == null || !MessageDigest.isEqual(r.webhookToken().getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8))) {
      throw ApiException.forbidden("The webhook isn't valid.");
    }
    if (!r.enabled()) return 0;
    run(r, body);
    return 1;
  }

  private void run(Rule rule, Map<String, Object> payload) {
    UUID runId = UUID.randomUUID();
    UUID actor = CurrentUser.get().map(u -> u.membershipId()).orElse(null);
    boolean matched = matches(rule.conditions(), payload);
    jdbc.sql("insert into automation_runs (id, tenant_id, rule_id, trigger_type, payload, status, actor_id) values (?, ?, ?, ?, cast(? as jsonb), ?, ?)")
        .params(runId, TenantContext.require(), rule.id(), rule.trigger(), JSON.writeValueAsString(payload), matched ? "waiting" : "skipped", actor).update();
    if (!matched) {
      jdbc.sql("update automation_runs set finished_at = now(), log = '[\"Conditions did not match\"]' where id = ?").param(runId).update();
      return;
    }
    continueRun(runId, rule.actions(), 0, payload);
  }

  private void continueRun(UUID runId, List<Map<String, Object>> actions, int from, Map<String, Object> payload) {
    var log = new ArrayList<String>();
    for (int i = from; i < actions.size(); i++) {
      var a = actions.get(i);
      String type = String.valueOf(a.get("type"));
      try {
        switch (type) {
          case "notify" -> log.add(notify(a, payload));
          case "webhook" -> log.add(webhook(runId, a, payload));
          case "approval" -> {
            log.add(approval(runId, a, payload));
            finish(runId, "waiting", log, i + 1);
            return;
          }
          default -> {
            var h = handlers.stream().filter(x -> x.type().equals(type)).findFirst();
            if (h.isEmpty()) throw new IllegalStateException("Unknown action " + type);
            String line = h.get().run(a, payload);
            log.add(type + ": " + line);
            if (line.startsWith("Refused")) {
              finish(runId, "failed", log, i + 1);
              return;
            }
          }
        }
      } catch (RuntimeException e) {
        log.add(type + " failed: " + (e instanceof ApiException ? e.getMessage() : "something went wrong"));
        finish(runId, "failed", log, i + 1);
        return;
      }
    }
    finish(runId, "succeeded", log, actions.size());
  }

  private void finish(UUID runId, String status, List<String> log, int next) {
    jdbc.sql("update automation_runs set status = ?, log = log || cast(? as jsonb), next_action = ?, finished_at = case when ? = 'waiting' then null else now() end where id = ?")
        .params(status, JSON.writeValueAsString(log), next, status, runId).update();
  }

  static boolean matches(List<Map<String, Object>> conditions, Map<String, Object> payload) {
    for (var c : conditions) {
      Object actual = payload.get(String.valueOf(c.get("field")));
      String have = actual == null ? "" : String.valueOf(actual);
      String want = c.get("value") == null ? "" : String.valueOf(c.get("value"));
      boolean ok = switch (String.valueOf(c.get("op"))) {
        case "eq" -> have.equalsIgnoreCase(want);
        case "ne" -> !have.equalsIgnoreCase(want);
        case "contains" -> have.toLowerCase().contains(want.toLowerCase());
        case "gt" -> number(have) > number(want);
        case "lt" -> number(have) < number(want);
        default -> false;
      };
      if (!ok) return false;
    }
    return true;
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

  private String approval(UUID runId, Map<String, Object> a, Map<String, Object> payload) {
    UUID approver = UUID.fromString(String.valueOf(a.get("approverId")));
    String title = fill(String.valueOf(a.getOrDefault("title", "Approval needed")), payload);
    jdbc.sql("insert into automation_approvals (id, tenant_id, run_id, approver_id, title) values (?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), runId, approver, title).update();
    notifications.notify(approver, NotificationType.APPROVAL_REQUESTED, title, null, "/operations/automations", CurrentUser.get().map(u -> u.membershipId()).orElse(null));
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

  public Approval decide(UUID approvalId, boolean approve, @Nullable String comment) {
    var me = CurrentUser.require();
    var row = jdbc.sql("select run_id, approver_id, status from automation_approvals where id = ?").param(approvalId)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)}).optional()
        .orElseThrow(() -> ApiException.notFound("That approval doesn't exist."));
    if (!me.membershipId().equals(row[1])) throw ApiException.notFound("That approval doesn't exist.");
    if (!"pending".equals(row[2])) throw ApiException.conflict("already_decided", "This was already decided.");
    jdbc.sql("update automation_approvals set status = ?, comment = ?, decided_at = now() where id = ?")
        .params(approve ? "approved" : "rejected", comment == null ? "" : comment.strip(), approvalId).update();
    UUID runId = (UUID) row[0];
    var run = jdbc.sql("select r.actions, ru.payload, ru.next_action from automation_runs ru join automation_rules r on r.id = ru.rule_id where ru.id = ?").param(runId)
        .query((rs, n) -> new Object[] {parse(rs.getString(1)), JSON.readValue(rs.getString(2), new TypeReference<Map<String, Object>>() { }), rs.getInt(3)}).single();
    if (approve) {
      @SuppressWarnings("unchecked") var actions = (List<Map<String, Object>>) run[0];
      @SuppressWarnings("unchecked") var payload = (Map<String, Object>) run[1];
      jdbc.sql("update automation_runs set log = log || cast(? as jsonb) where id = ?").params(JSON.writeValueAsString(List.of("Approved by " + me.name())), runId).update();
      continueRun(runId, actions, (Integer) run[2], new HashMap<>(payload));
    } else {
      jdbc.sql("update automation_runs set status = 'rejected', finished_at = now(), log = log || cast(? as jsonb) where id = ?")
          .params(JSON.writeValueAsString(List.of("Rejected by " + me.name())), runId).update();
    }
    return myApprovals().stream().filter(a -> a.id().equals(approvalId)).findFirst().orElseThrow();
  }

  // ---- History -----------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Run> runs(@Nullable UUID ruleId) {
    requireManager();
    return jdbc.sql("""
            select ru.id, ru.rule_id, r.name, ru.trigger_type, ru.status, ru.log, ru.started_at from automation_runs ru
            join automation_rules r on r.id = ru.rule_id where (cast(:rule as uuid) is null or ru.rule_id = cast(:rule as uuid))
            order by ru.started_at desc limit 100""").param("rule", ruleId)
        .query((rs, n) -> new Run(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
            parseLog(rs.getString(6)), rs.getObject(7, OffsetDateTime.class).toInstant())).list();
  }

  private static List<String> parseLog(String json) {
    return JSON.readValue(json, new TypeReference<List<String>>() { });
  }

  /** Used by tests to wait for an outgoing webhook's answer. */
  Optional<Run> latest(UUID ruleId) {
    return runs(ruleId).stream().findFirst();
  }
}
