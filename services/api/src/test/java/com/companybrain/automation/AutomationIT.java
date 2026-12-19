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
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** The workflow builder: triggers, conditions, actions, approvals, webhooks both ways, run history (ADR 0023). */
@TestPropertySource(properties = "cb.automation.allow-private-webhooks=true")
class AutomationIT extends IntegrationTest {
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
    return HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/webhooks/automation/" + ruleId + "/" + token))
        .header("X-Forwarded-Host", host).header("content-type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(),
        HttpResponse.BodyHandlers.discarding()).statusCode();
  }

  @Test
  void webhookAddressesMustBeHttpAddresses() {
    var ws = signUp("auto-ssrf");
    assertThat(ws.owner().post("/api/v1/automation/rules", rule("bad", "task.created", List.of(), List.of(Map.of("type", "webhook", "url", "ftp://example.com/x")))).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/automation/rules", rule("bad", "task.created", List.of(), List.of(Map.of("type", "webhook", "url", "not a url")))).status()).isEqualTo(400);
  }
}
