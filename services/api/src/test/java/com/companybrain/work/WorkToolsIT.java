package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;

/** Checklists, custom fields, repeating tasks, bulk changes, engineering planning and git webhooks (ADR 0022). */
class WorkToolsIT extends IntegrationTest {
  private static String project(Browser who, String key) {
    return who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
  }

  private static String task(Browser who, String projectId, String title) {
    return who.post("/api/v1/work/projects/" + projectId + "/tasks", Map.of("title", title)).text("id");
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static void viewerOnly(Browser owner, String projectId) {
    owner.put("/api/v1/work/projects/" + projectId + "/sharing", Map.of("workspaceAccess", "viewer",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"))));
  }

  @Test
  void aChecklistCanBeTickedByEditorsOnly() {
    var ws = signUp("tools-check");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "CHK");
    String t = task(ws.owner(), p, "Launch");
    var list = ws.owner().post("/api/v1/work/tasks/" + t + "/checklist", Map.of("text", "Write copy")).body();
    String item = list.get(0).path("id").asString();
    assertThat(ws.owner().patch("/api/v1/work/checklist/" + item, Map.of("done", true)).body().get(0).path("done").asBoolean()).isTrue();
    viewerOnly(ws.owner(), p);
    assertThat(kofi.get("/api/v1/work/tasks/" + t + "/checklist").status()).isEqualTo(200);
    assertThat(kofi.patch("/api/v1/work/checklist/" + item, Map.of("done", false)).status()).isEqualTo(403);
  }

  @Test
  void customFieldsAreCheckedByType() {
    var ws = signUp("tools-fields");
    String p = project(ws.owner(), "FLD");
    String t = task(ws.owner(), p, "Item");
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/fields", Map.of("name", "Cost", "type", "number")).status()).isEqualTo(201);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/fields", Map.of("name", "Cost", "type", "number")).status()).isEqualTo(409);
    ws.owner().post("/api/v1/work/projects/" + p + "/fields", Map.of("name", "Region", "type", "select", "options", List.of("EU", "US")));
    var fields = ws.owner().get("/api/v1/work/tasks/" + t + "/fields").body();
    String cost = fields.get(0).path("fieldId").asString();
    String region = fields.get(1).path("fieldId").asString();
    assertThat(ws.owner().put("/api/v1/work/tasks/" + t + "/fields/" + cost, Map.of("value", "abc")).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/work/tasks/" + t + "/fields/" + cost, Map.of("value", "12.5")).body().get(0).path("value").asString()).isEqualTo("12.5");
    assertThat(ws.owner().put("/api/v1/work/tasks/" + t + "/fields/" + region, Map.of("value", "APAC")).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/work/tasks/" + t + "/fields/" + region, Map.of("value", "EU")).status()).isEqualTo(200);
  }

  @Test
  void finishingARepeatingTaskCreatesTheNextOne() {
    var ws = signUp("tools-repeat");
    String p = project(ws.owner(), "REP");
    String t = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Weekly report", "dueDate", "2026-03-02")).text("id");
    assertThat(ws.owner().put("/api/v1/work/tasks/" + t + "/repeat", Map.of("freq", "weekly", "interval", 1)).body().path("freq").asString()).isEqualTo("weekly");
    ws.owner().post("/api/v1/work/tasks/" + t + "/checklist", Map.of("text", "Gather numbers"));
    ws.owner().patch("/api/v1/work/tasks/" + t, Map.of("status", "done"));
    var tasks = ws.owner().get("/api/v1/work/projects/" + p + "/tasks").body();
    assertThat(tasks).hasSize(2);
    var next = tasks.get(1);
    assertThat(next.path("title").asString()).isEqualTo("Weekly report");
    assertThat(next.path("dueDate").asString()).isEqualTo("2026-03-09");
    assertThat(next.path("statusKind").asString()).isNotEqualTo("completed");
    assertThat(ws.owner().get("/api/v1/work/tasks/" + next.path("id").asString() + "/checklist").body()).hasSize(1);
    // the finished one no longer repeats, so reopening and finishing again doesn't multiply it
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t + "/repeat").body().path("freq").asString()).isEqualTo("none");
    assertThat(ws.owner().put("/api/v1/work/tasks/" + t + "/repeat", Map.of("freq", "yearly", "interval", 1)).status()).isEqualTo(400);
  }

  @Test
  void bulkChangesSkipWhatYouCannotEdit() {
    var ws = signUp("tools-bulk");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String open = project(ws.owner(), "OPN");
    String locked = project(ws.owner(), "LCK");
    viewerOnly(ws.owner(), locked);
    String a = task(ws.owner(), open, "A");
    String b = task(ws.owner(), open, "B");
    String c = task(ws.owner(), locked, "C");
    var res = kofi.post("/api/v1/work/tasks/bulk", Map.of("taskIds", List.of(a, b, c), "priority", 3, "addLabel", "urgent")).body();
    assertThat(res.path("changed").asInt()).isEqualTo(2);
    assertThat(res.path("skipped").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + a).body().path("priority").asInt()).isEqualTo(3);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + a).body().path("labels").get(0).asString()).isEqualTo("urgent");
    assertThat(ws.owner().get("/api/v1/work/tasks/" + c).body().path("priority").asInt()).isZero();
    var del = ws.owner().post("/api/v1/work/tasks/bulk", Map.of("taskIds", List.of(a, b), "delete", true)).body();
    assertThat(del.path("changed").asInt()).isEqualTo(2);
  }

  @Test
  void epicsSprintsReleasesAndBugsOrganiseTheBacklog() {
    var ws = signUp("tools-eng");
    String p = project(ws.owner(), "ENG");
    String epic = task(ws.owner(), p, "Payments");
    String bug = task(ws.owner(), p, "Checkout crashes");
    ws.owner().patch("/api/v1/work/tasks/" + epic + "/classify", Map.of("kind", "epic"));
    ws.owner().patch("/api/v1/work/tasks/" + bug + "/classify", Map.of("kind", "bug", "severity", "high", "epicId", epic));
    assertThat(ws.owner().patch("/api/v1/work/tasks/" + bug + "/classify", Map.of("severity", "meh")).status()).isEqualTo(400);
    var sprints = ws.owner().post("/api/v1/work/projects/" + p + "/sprints", Map.of("name", "Sprint 1", "goal", "Stabilise")).body();
    String sprint = sprints.path("sprints").get(0).path("id").asString();
    ws.owner().put("/api/v1/work/tasks/" + bug + "/sprint", Map.of("id", sprint));
    assertThat(ws.owner().patch("/api/v1/work/sprints/" + sprint, Map.of("status", "active")).status()).isEqualTo(200);
    var second = ws.owner().post("/api/v1/work/projects/" + p + "/sprints", Map.of("name", "Sprint 2")).body().path("sprints").get(1).path("id").asString();
    assertThat(ws.owner().patch("/api/v1/work/sprints/" + second, Map.of("status", "active")).status()).isEqualTo(409);
    var rel = ws.owner().post("/api/v1/work/projects/" + p + "/releases", Map.of("name", "v1.0")).body().path("releases").get(0).path("id").asString();
    ws.owner().put("/api/v1/work/tasks/" + bug + "/release", Map.of("id", rel));
    // finishing the sprint returns unfinished work to the backlog
    ws.owner().patch("/api/v1/work/sprints/" + sprint, Map.of("status", "completed"));
    var backlog = ws.owner().get("/api/v1/work/projects/" + p + "/backlog").body();
    var item = backlog.path("items").get(1);
    assertThat(item.path("kind").asString()).isEqualTo("bug");
    assertThat(item.path("epicKey").asString()).isEqualTo("ENG-1");
    assertThat(item.path("sprintId").isNull()).isTrue();
    assertThat(item.path("releaseId").asString()).isEqualTo(rel);
    assertThat(ws.owner().post("/api/v1/work/releases/" + rel + "/release", Map.of()).body().path("releases").get(0).path("status").asString()).isEqualTo("released");
  }

  private int webhook(String host, String repoId, String body, Map<String, String> headers) throws Exception {
    var req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + com.companybrain.support.Browser.pathFor(com.companybrain.support.Browser.companyOf(host), "/api/v1/webhooks/git/" + repoId, false)))
        .header("X-Forwarded-Host", com.companybrain.support.Browser.hostFor(host)).header("content-type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body));
    headers.forEach(req::header);
    return HttpClient.newHttpClient().send(req.build(), HttpResponse.BodyHandlers.ofString()).statusCode();
  }

  private static String sign(String secret, String body) throws Exception {
    var mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return "sha256=" + HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
  }

  @Test
  void signedGithubAndGitlabWebhooksLinkPullRequestsToTasks() throws Exception {
    var ws = signUp("tools-git");
    String p = project(ws.owner(), "GIT");
    String t = task(ws.owner(), p, "Fix login");
    var gh = ws.owner().post("/api/v1/work/projects/" + p + "/repos", Map.of("provider", "github", "repo", "acme/app"));
    assertThat(gh.status()).isEqualTo(201);
    String secret = gh.text("secret");
    assertThat(ws.owner().get("/api/v1/work/projects/" + p + "/repos").body().get(0).path("secret").isNull()).isTrue();
    String body = "{\"pull_request\":{\"html_url\":\"https://github.com/acme/app/pull/7\",\"title\":\"GIT-1 fix login\",\"state\":\"open\",\"merged\":false,\"head\":{\"ref\":\"git-1-login\"}}}";
    assertThat(webhook(ws.host(), gh.text("id"), body, Map.of("X-GitHub-Event", "pull_request", "X-Hub-Signature-256", "sha256=" + "0".repeat(64)))).isEqualTo(403);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t + "/code").body()).isEmpty();
    assertThat(webhook(ws.host(), gh.text("id"), body, Map.of("X-GitHub-Event", "pull_request", "X-Hub-Signature-256", sign(secret, body)))).isEqualTo(200);
    var links = ws.owner().get("/api/v1/work/tasks/" + t + "/code").body();
    assertThat(links).hasSize(1);
    assertThat(links.get(0).path("state").asString()).isEqualTo("open");
    String merged = body.replace("\"merged\":false", "\"merged\":true").replace("\"open\"", "\"closed\"");
    webhook(ws.host(), gh.text("id"), merged, Map.of("X-GitHub-Event", "pull_request", "X-Hub-Signature-256", sign(secret, merged)));
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t + "/code").body().get(0).path("state").asString()).isEqualTo("merged");

    var gl = ws.owner().post("/api/v1/work/projects/" + p + "/repos", Map.of("provider", "gitlab", "repo", "acme/app"));
    String mr = "{\"object_attributes\":{\"url\":\"https://gitlab.com/acme/app/-/merge_requests/3\",\"title\":\"GIT-1 again\",\"state\":\"opened\",\"source_branch\":\"x\"}}";
    assertThat(webhook(ws.host(), gl.text("id"), mr, Map.of("X-Gitlab-Event", "Merge Request Hook", "X-Gitlab-Token", "wrong"))).isEqualTo(403);
    assertThat(webhook(ws.host(), gl.text("id"), mr, Map.of("X-Gitlab-Event", "Merge Request Hook", "X-Gitlab-Token", gl.text("secret")))).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/work/tasks/" + t + "/code").body()).hasSize(2);
    // another workspace's host can't use this repository id
    var other = signUp("tools-git2");
    assertThat(webhook(other.host(), gh.text("id"), body, Map.of("X-GitHub-Event", "pull_request", "X-Hub-Signature-256", sign(secret, body)))).isEqualTo(403);
  }
}
