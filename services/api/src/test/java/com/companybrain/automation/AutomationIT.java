package com.companybrain.automation;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

/** The workflow builder: triggers, conditions, actions, approvals, webhooks both ways, run history (ADR 0023). */
@TestPropertySource(properties = "cb.automation.allow-private-webhooks=true")
class AutomationIT extends IntegrationTest {
  @Autowired Automation automation;
  @Autowired TenantDirectory tenants;

  /** A step of a graph. Exits are given as name, target pairs, e.g. "yes", "a1". */
  private static Map<String, Object> step(String id, String type, Map<String, Object> config, String... exits) {
    var m = new LinkedHashMap<String, Object>(Map.of("id", id, "type", type, "config", config));
    for (int i = 0; i + 1 < exits.length; i += 2) m.put(exits[i], exits[i + 1]);
    return m;
  }

  @SafeVarargs
  private static Map<String, Object> graph(String start, Map<String, Object>... steps) {
    return Map.of("start", start, "steps", List.of(steps));
  }

  private int runDue(String slug, Instant at) {
    var tenant = tenants.findBySlug(slug).orElseThrow().id();
    return TenantContext.callAs(tenant, () -> automation.runDue(at));
  }

  private static long titled(Browser who, String project, String prefix) {
    var tasks = who.get("/api/v1/work/projects/" + project + "/tasks").body();
    long n = 0;
    for (var t : tasks) if (t.path("title").asString().startsWith(prefix)) n++;
    return n;
  }
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static Map<String, Object> rule(String name, String trigger, List<Map<String, Object>> conditions, List<Map<String, Object>> actions) {
    return Map.of("name", name, "trigger", trigger, "conditions", conditions, "actions", actions);
  }

  @Test
  void aRuleCreatesAFollowUpTaskWhenAConditionHolds() {
    var ws = signUp("auto-task");
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "AUT", "name", "Automation")).text("id");
    var made = ws.owner().post("/api/v1/automation/rules", rule("Follow up done bugs", "task.status_changed",
        List.of(Map.of("field", "statusKind", "op", "eq", "value", "completed"), Map.of("field", "title", "op", "contains", "value", "bug")),
        List.of(Map.of("type", "create_task", "projectId", p, "title", "Verify {{key}}", "dueInDays", 2))));
    assertThat(made.status()).isEqualTo(201);
    String bug = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Fix bug in login")).text("id");
    String other = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Write docs")).text("id");
    ws.owner().patch("/api/v1/work/tasks/" + other, Map.of("status", "done")); // title doesn't match
    assertThat(ws.owner().get("/api/v1/work/projects/" + p + "/tasks").body()).hasSize(2);
    ws.owner().patch("/api/v1/work/tasks/" + bug, Map.of("status", "done"));
    var tasks = ws.owner().get("/api/v1/work/projects/" + p + "/tasks").body();
    assertThat(tasks).hasSize(3);
    assertThat(tasks.toString()).contains("Verify AUT-1");
    var runs = ws.owner().get("/api/v1/automation/runs?ruleId=" + made.text("id")).body();
    assertThat(runs.toString()).contains("Created AUT-3").contains("Conditions did not match");
  }

  @Test
  void aTaskActionNeverGivesMoreAccessThanThePersonHas() {
    var ws = signUp("auto-limit");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String open = ws.owner().post("/api/v1/work/projects", Map.of("key", "OPN", "name", "Open")).text("id");
    String locked = ws.owner().post("/api/v1/work/projects", Map.of("key", "LCK", "name", "Locked")).text("id");
    ws.owner().put("/api/v1/work/projects/" + locked + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    String id = ws.owner().post("/api/v1/automation/rules", rule("Copy to locked", "task.created", List.of(),
        List.of(Map.of("type", "create_task", "projectId", locked, "title", "Mirror {{key}}")))).text("id");
    kofi.post("/api/v1/work/projects/" + open + "/tasks", Map.of("title", "Kofi's task"));
    assertThat(ws.owner().get("/api/v1/work/projects/" + locked + "/tasks").body()).isEmpty();
    assertThat(ws.owner().get("/api/v1/automation/runs?ruleId=" + id).body().toString()).contains("Refused");
  }

  @Test
  void onlyManagersChangeRulesAndSeeHistory() {
    var ws = signUp("auto-perm");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.post("/api/v1/automation/rules", rule("x", "task.created", List.of(), List.of(Map.of("type", "notify", "membershipId", membershipOf(kofi))))).status()).isEqualTo(403);
    assertThat(kofi.get("/api/v1/automation/rules").status()).isEqualTo(403);
    assertThat(kofi.get("/api/v1/automation/runs").status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/automation/rules", rule("bad", "task.created", List.of(), List.of(Map.of("type", "nope")))).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/automation/rules", rule("bad", "task.created", List.of(Map.of("field", "x", "op", "like")),
        List.of(Map.of("type", "notify", "membershipId", membershipOf(kofi))))).status()).isEqualTo(400);
  }

  @Test
  void anApprovalPausesTheRunUntilTheApproverDecides() {
    var ws = signUp("auto-approve");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "APR", "name", "Approvals")).text("id");
    String rid = ws.owner().post("/api/v1/automation/rules", rule("Approve big work", "task.created", List.of(Map.of("field", "priority", "op", "gt", "value", "2")),
        List.of(Map.of("type", "approval", "approverId", membershipOf(kofi), "title", "Approve {{key}}?"),
            Map.of("type", "create_task", "projectId", p, "title", "Kick off {{key}}")))).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Big", "priority", 4));
    assertThat(ws.owner().get("/api/v1/work/projects/" + p + "/tasks").body()).hasSize(1); // paused
    var pending = kofi.get("/api/v1/automation/approvals").body();
    assertThat(pending).hasSize(1);
    assertThat(pending.get(0).path("title").asString()).isEqualTo("Approve APR-1?");
    String approval = pending.get(0).path("id").asString();
    assertThat(ws.owner().post("/api/v1/automation/approvals/" + approval, Map.of("approve", true)).status()).isEqualTo(404); // not the approver
    assertThat(kofi.post("/api/v1/automation/approvals/" + approval, Map.of("approve", true)).status()).isEqualTo(200);
    assertThat(kofi.post("/api/v1/automation/approvals/" + approval, Map.of("approve", true)).status()).isEqualTo(409);
    assertThat(ws.owner().get("/api/v1/work/projects/" + p + "/tasks").body()).hasSize(2); // resumed
    assertThat(ws.owner().get("/api/v1/automation/runs?ruleId=" + rid).body().toString()).contains("\"status\":\"succeeded\"");
    // a rejected approval ends the run
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Big 2", "priority", 4));
    var second = kofi.get("/api/v1/automation/approvals").body().get(0);
    kofi.post("/api/v1/automation/approvals/" + second.path("id").asString(), Map.of("approve", false, "comment", "No"));
    assertThat(ws.owner().get("/api/v1/automation/runs?ruleId=" + rid).body().toString()).contains("\"status\":\"rejected\"");
  }

  @Test
  void aGraphBranchesWaitsAndFollowsARejectedApproval() {
    var ws = signUp("auto-graph");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String owner = membershipOf(ws.owner());
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "GRF", "name", "Graph")).text("id");
    var made = ws.owner().post("/api/v1/automation/rules", Map.of("name", "Big work", "trigger", "task.created", "draft", true, "graph", graph("c",
        step("c", "condition", Map.of("conditions", List.of(Map.of("field", "title", "op", "contains", "value", "Big")), "label", "Is it big"), "yes", "ap", "no", "small"),
        step("ap", "approval", Map.of("approverId", membershipOf(kofi), "title", "Approve {{key}}?"), "next", "w", "rejected", "no"),
        step("w", "wait", Map.of("amount", 2, "unit", "hours"), "next", "go"),
        step("go", "action", Map.of("type", "create_task", "projectId", p, "title", "Kick off {{key}}")),
        step("small", "action", Map.of("type", "notify", "membershipId", owner, "message", "Small one: {{key}}")),
        step("no", "action", Map.of("type", "notify", "membershipId", owner, "message", "Said no to {{key}}")))));
    assertThat(made.status()).isEqualTo(201);
    String id = made.text("id");
    assertThat(made.body().path("enabled").asBoolean()).isFalse();
    assertThat(made.body().path("publishedVersion").isNull()).isTrue();

    // a draft never runs, and can't be turned on before it is published
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Big launch"));
    assertThat(ws.owner().get("/api/v1/automation/runs?ruleId=" + id).body()).isEmpty();
    assertThat(ws.owner().patch("/api/v1/automation/rules/" + id, Map.of("enabled", true)).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/automation/rules/" + id + "/publish", Map.of()).body().path("publishedVersion").asInt()).isEqualTo(1);
    assertThat(ws.owner().patch("/api/v1/automation/rules/" + id, Map.of("enabled", true)).status()).isEqualTo(200);

    // the "no" branch
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Tiny fix"));
    assertThat(ws.owner().get("/api/v1/notifications").body().toString()).contains("Small one: GRF-2");

    // approved, then waits two hours before acting
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Big rebuild"));
    var approval = kofi.get("/api/v1/automation/approvals").body().get(0);
    assertThat(approval.path("title").asString()).isEqualTo("Approve GRF-3?");
    kofi.post("/api/v1/automation/approvals/" + approval.path("id").asString(), Map.of("approve", true));
    var waiting = ws.owner().get("/api/v1/automation/runs?ruleId=" + id).body().get(0);
    assertThat(waiting.path("status").asString()).isEqualTo("waiting");
    assertThat(waiting.path("wakeAt").isNull()).isFalse();
    assertThat(titled(ws.owner(), p, "Kick off")).isZero();
    assertThat(runDue(ws.slug(), Instant.now().plus(Duration.ofMinutes(30)))).isZero(); // not yet
    assertThat(runDue(ws.slug(), Instant.now().plus(Duration.ofHours(3)))).isEqualTo(1);
    assertThat(titled(ws.owner(), p, "Kick off GRF-3")).isEqualTo(1);
    var done = ws.owner().get("/api/v1/automation/runs?ruleId=" + id).body();
    String finished = null;
    for (var r : done) if (r.path("log").toString().contains("Finished waiting")) finished = r.path("status").asString();
    assertThat(finished).isEqualTo("succeeded");
    assertThat(runDue(ws.slug(), Instant.now().plus(Duration.ofHours(3)))).isZero(); // woken once

    // rejected goes down its own arrow instead of ending the run
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Big gamble"));
    String second = null;
    for (var a : kofi.get("/api/v1/automation/approvals").body()) if ("pending".equals(a.path("status").asString())) second = a.path("id").asString();
    kofi.post("/api/v1/automation/approvals/" + second, Map.of("approve", false, "comment", "Too risky"));
    assertThat(ws.owner().get("/api/v1/notifications").body().toString()).contains("Said no to GRF-");
  }

  @Test
  void aRunFinishesOnTheVersionItStartedWithAndWaitingRunsCanBeStopped() {
    var ws = signUp("auto-version");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "VER", "name", "Versions")).text("id");
    String id = ws.owner().post("/api/v1/automation/rules", Map.of("name", "Versioned", "trigger", "task.created", "graph", graph("c",
        step("c", "condition", Map.of("conditions", List.of(Map.of("field", "title", "op", "eq", "value", "Go"))), "yes", "ap"),
        step("ap", "approval", Map.of("approverId", membershipOf(kofi), "title", "OK?"), "next", "t"),
        step("t", "action", Map.of("type", "create_task", "projectId", p, "title", "First {{key}}"))))).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Go"));

    var draft = ws.owner().put("/api/v1/automation/rules/" + id + "/draft", Map.of("graph", graph("c",
        step("c", "condition", Map.of("conditions", List.of(Map.of("field", "title", "op", "eq", "value", "Go"))), "yes", "ap"),
        step("ap", "approval", Map.of("approverId", membershipOf(kofi), "title", "OK?"), "next", "t"),
        step("t", "action", Map.of("type", "create_task", "projectId", p, "title", "Second {{key}}")))));
    assertThat(draft.body().path("version").asInt()).isEqualTo(2);
    assertThat(draft.body().path("problems")).isEmpty();
    assertThat(ws.owner().post("/api/v1/automation/rules/" + id + "/publish", Map.of()).body().path("publishedVersion").asInt()).isEqualTo(2);

    kofi.post("/api/v1/automation/approvals/" + kofi.get("/api/v1/automation/approvals").body().get(0).path("id").asString(), Map.of("approve", true));
    assertThat(titled(ws.owner(), p, "First VER-1")).isEqualTo(1);
    assertThat(titled(ws.owner(), p, "Second")).isZero();

    var versions = ws.owner().get("/api/v1/automation/rules/" + id + "/versions").body();
    assertThat(versions.get(0).path("status").asString()).isEqualTo("published");
    assertThat(versions.get(1).path("status").asString()).isEqualTo("retired");
    assertThat(ws.owner().post("/api/v1/automation/rules/" + id + "/versions/1/restore", Map.of()).body().path("version").asInt()).isEqualTo(3);
    assertThat(ws.owner().get("/api/v1/automation/rules/" + id).body().path("draftVersion").asInt()).isEqualTo(3);
    assertThat(ws.owner().delete("/api/v1/automation/rules/" + id + "/draft").status()).isEqualTo(204);

    // a waiting run can be stopped, and its approval closes
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Go"));
    String run = ws.owner().get("/api/v1/automation/runs?ruleId=" + id).body().get(0).path("id").asString();
    assertThat(kofi.post("/api/v1/automation/runs/" + run + "/cancel", Map.of()).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/automation/runs/" + run + "/cancel", Map.of()).body().path("status").asString()).isEqualTo("cancelled");
    assertThat(kofi.get("/api/v1/automation/approvals").body().toString()).doesNotContain("\"pending\"");
    assertThat(ws.owner().post("/api/v1/automation/runs/" + run + "/cancel", Map.of()).status()).isEqualTo(409);
  }

  @Test
  void brokenGraphsAreSavedAsDraftsButNeverPublished() {
    var ws = signUp("auto-broken");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String owner = membershipOf(ws.owner());
    var loop = graph("a", step("a", "action", Map.of("type", "notify", "membershipId", owner), "next", "b"),
        step("b", "action", Map.of("type", "notify", "membershipId", owner), "next", "a"));
    assertThat(ws.owner().post("/api/v1/automation/rules", Map.of("name", "Loop", "trigger", "task.created", "graph", loop)).status()).isEqualTo(400);
    String id = ws.owner().post("/api/v1/automation/rules", Map.of("name", "Loop", "trigger", "task.created", "graph", loop, "draft", true)).text("id");
    var view = ws.owner().get("/api/v1/automation/rules/" + id + "/graph").body();
    assertThat(view.path("status").asString()).isEqualTo("draft");
    assertThat(view.path("problems").toString()).contains("loop");
    assertThat(ws.owner().post("/api/v1/automation/rules/" + id + "/publish", Map.of()).status()).isEqualTo(400);
    var badWait = graph("w", step("w", "wait", Map.of("amount", 40, "unit", "days")));
    assertThat(ws.owner().put("/api/v1/automation/rules/" + id + "/draft", Map.of("graph", badWait)).body().path("problems").toString()).contains("30 days");
    assertThat(ws.owner().get("/api/v1/automation/catalog").body().path("actions").toString()).contains("create_task");
    assertThat(kofi.get("/api/v1/automation/catalog").status()).isEqualTo(403);
    assertThat(kofi.put("/api/v1/automation/rules/" + id + "/draft", Map.of("graph", loop)).status()).isEqualTo(403);
  }

  @Test
  void aScheduledWorkflowRunsOncePerTimeAsThePersonWhoPublishedIt() {
    var ws = signUp("auto-sched");
    String owner = membershipOf(ws.owner());
    var made = ws.owner().post("/api/v1/automation/rules", Map.of("name", "Morning", "trigger", "schedule",
        "schedule", Map.of("frequency", "daily", "time", "09:00", "timeZone", "Europe/London"),
        "graph", graph("n", step("n", "action", Map.of("type", "notify", "membershipId", owner, "message", "Good morning")))));
    assertThat(made.status()).isEqualTo(201);
    String id = made.text("id");
    Instant first = Instant.parse(made.body().path("nextRunAt").asString());
    assertThat(first).isAfter(Instant.now());
    assertThat(ws.owner().post("/api/v1/automation/rules", Map.of("name", "No time", "trigger", "schedule",
        "graph", graph("n", step("n", "action", Map.of("type", "notify", "membershipId", owner))))).status()).isEqualTo(400);

    Instant at = first.plus(Duration.ofMinutes(1));
    assertThat(runDue(ws.slug(), at)).isEqualTo(1);
    assertThat(runDue(ws.slug(), at)).isZero(); // the same time never runs twice
    var runs = ws.owner().get("/api/v1/automation/runs?ruleId=" + id).body();
    assertThat(runs).hasSize(1);
    assertThat(runs.get(0).path("status").asString()).isEqualTo("succeeded");
    assertThat(ws.owner().get("/api/v1/notifications").body().toString()).contains("Good morning");
    Instant next = Instant.parse(ws.owner().get("/api/v1/automation/rules/" + id).body().path("nextRunAt").asString());
    assertThat(next).isAfter(at);

    // trying it by hand
    assertThat(ws.owner().post("/api/v1/automation/rules/" + id + "/run", Map.of()).body().path("status").asString()).isEqualTo("succeeded");
    // turned off, it isn't planned
    assertThat(ws.owner().patch("/api/v1/automation/rules/" + id, Map.of("enabled", false)).body().path("nextRunAt").isNull()).isTrue();
  }

  @Test
  void outgoingWebhooksAreSentAfterCommitAndIncomingOnesNeedTheirToken() throws Exception {
    var received = new CopyOnWriteArrayList<String>();
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/hook", ex -> {
      received.add(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
      ex.sendResponseHeaders(204, -1);
      ex.close();
    });
    server.start();
    try {
      var ws = signUp("auto-hook");
      String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "HOK", "name", "Hooks")).text("id");
      String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/hook";
      String rid = ws.owner().post("/api/v1/automation/rules", rule("Ping", "task.created", List.of(), List.of(Map.of("type", "webhook", "url", url)))).text("id");
      ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Ping me"));
      for (int i = 0; i < 50 && received.isEmpty(); i++) Thread.sleep(100);
      assertThat(received).hasSize(1);
      assertThat(received.get(0)).contains("HOK-1");
      for (int i = 0; i < 30; i++) {
        if (ws.owner().get("/api/v1/automation/runs?ruleId=" + rid).body().get(0).path("log").toString().contains("answered 204")) break;
        Thread.sleep(100);
      }
      assertThat(ws.owner().get("/api/v1/automation/runs?ruleId=" + rid).body().get(0).path("log").toString()).contains("answered 204");

      var incoming = ws.owner().post("/api/v1/automation/rules", rule("From outside", "webhook.received", List.of(Map.of("field", "kind", "op", "eq", "value", "deploy")),
          List.of(Map.of("type", "create_task", "projectId", p, "title", "Deployed"))));
      String id = incoming.text("id");
      String token = incoming.text("webhookToken");
      assertThat(token).isNotBlank();
      assertThat(post(ws.host(), id, "wrong", "{\"kind\":\"deploy\"}")).isEqualTo(403);
      assertThat(post(ws.host(), id, token, "{\"kind\":\"deploy\"}")).isEqualTo(200);
      // no person caused it, so the task action refuses and says why
      assertThat(ws.owner().get("/api/v1/automation/runs?ruleId=" + id).body().get(0).path("status").asString()).isEqualTo("failed");
    } finally {
      server.stop(0);
    }
  }

  private int post(String host, String ruleId, String token, String body) throws Exception {
    return HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + com.companybrain.support.Browser.pathFor(com.companybrain.support.Browser.companyOf(host), "/api/v1/webhooks/automation/" + ruleId + "/" + token, false)))
        .header("X-Forwarded-Host", com.companybrain.support.Browser.hostFor(host)).header("content-type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(),
        HttpResponse.BodyHandlers.discarding()).statusCode();
  }

  @Test
  void webhookAddressesMustBeHttpAddresses() {
    var ws = signUp("auto-ssrf");
    assertThat(ws.owner().post("/api/v1/automation/rules", rule("bad", "task.created", List.of(), List.of(Map.of("type", "webhook", "url", "ftp://example.com/x")))).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/automation/rules", rule("bad", "task.created", List.of(), List.of(Map.of("type", "webhook", "url", "not a url")))).status()).isEqualTo(400);
  }
}
