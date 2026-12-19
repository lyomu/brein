package com.companybrain.work;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * GitHub and GitLab links on tasks (ADR 0022). A project owner connects a repository and gets a
 * webhook secret (shown once). Pull requests, commits and branches whose title or branch name
 * mention a task key (ENG-12) are linked to that task, and their state follows the webhook.
 * Webhooks are verified (GitHub: HMAC-SHA256 signature; GitLab: secret token) before anything is read.
 */
@Service
@Transactional
public class CodeLinks {
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private final JdbcClient jdbc;
  private final ProjectAccess access;

  CodeLinks(JdbcClient jdbc, ProjectAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  public record Repo(UUID id, @Schema(allowableValues = {"github", "gitlab"}) String provider, String repo, @Nullable String secret) {}

  public record Link(UUID id, String provider, String kind, String url, String title, String state) {}

  @Transactional(readOnly = true)
  public List<Repo> repos(UUID projectId) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("select id, provider, repo from code_repos where project_id = ? order by repo").param(projectId)
        .query((rs, n) -> new Repo(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), null)).list();
  }

  /** Connects a repository. The secret is returned only here. */
  public Repo connect(UUID projectId, String provider, String repo) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.OWNER, false);
    if (!List.of("github", "gitlab").contains(provider)) throw ApiException.badRequest("bad_provider", "GitHub and GitLab are supported.");
    String r = repo == null ? "" : repo.strip();
    if (!r.matches("[\\w.-]+(/[\\w.-]+)+")) throw ApiException.badRequest("bad_repo", "Write the repository as owner/name.");
    byte[] bytes = new byte[24];
    new SecureRandom().nextBytes(bytes);
    String secret = HexFormat.of().formatHex(bytes);
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into code_repos (id, tenant_id, project_id, provider, repo, secret, created_by) values (?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), projectId, provider, r, secret, me.membershipId()).update();
    return new Repo(id, provider, r, secret);
  }

  public void disconnect(UUID repoId) {
    UUID project = jdbc.sql("select project_id from code_repos where id = ?").param(repoId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That repository isn't connected."));
    access.require(project, CurrentUser.require().membershipId(), ProjectAccess.OWNER, false);
    jdbc.sql("delete from code_repos where id = ?").param(repoId).update();
  }

  @Transactional(readOnly = true)
  public List<Link> forTask(UUID taskId) {
    UUID project = jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
    access.require(project, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("select id, provider, kind, url, title, state from code_links where task_id = ? order by created_at").param(taskId)
        .query((rs, n) -> new Link(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6))).list();
  }

  /** Adds a link by hand (a URL someone pastes). */
  public List<Link> addManual(UUID taskId, String url, @Nullable String title) {
    UUID project = jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
    access.require(project, CurrentUser.require().membershipId(), ProjectAccess.EDITOR, false);
    String provider = url.contains("gitlab") ? "gitlab" : "github";
    if (!url.startsWith("https://")) throw ApiException.badRequest("bad_url", "Paste a link that starts with https://.");
    String kind = url.contains("/pull/") || url.contains("/merge_requests/") ? "pull_request" : url.contains("/commit") ? "commit" : "branch";
    jdbc.sql("insert into code_links (id, tenant_id, task_id, provider, kind, url, title) values (?, ?, ?, ?, ?, ?, ?) on conflict (task_id, url) do nothing")
        .params(UUID.randomUUID(), TenantContext.require(), taskId, provider, kind, url, title == null ? "" : title.strip()).update();
    return forTask(taskId);
  }

  // ---- Webhooks (no signed-in person: the signature is the proof) ---------------------------

  /** Handles a webhook for a connected repository. Returns the number of task links created or updated. */
  public int handleWebhook(UUID repoId, String event, @Nullable String signature, @Nullable String token, byte[] body) {
    var repo = jdbc.sql("select r.provider, r.secret, p.key from code_repos r join projects p on p.id = r.project_id where r.id = ?").param(repoId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).optional()
        .orElseThrow(() -> ApiException.forbidden("The webhook isn't valid."));
    boolean ok = "github".equals(repo[0]) ? verifyGithub(repo[1], signature, body) : token != null && MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8), repo[1].getBytes(StandardCharsets.UTF_8));
    if (!ok) throw ApiException.forbidden("The webhook isn't valid.");
    JsonNode json;
    try {
      json = JSON.readTree(body);
    } catch (RuntimeException e) {
      throw ApiException.badRequest("bad_payload", "That isn't JSON.");
    }
    String kind;
    String url;
    String title;
    String state;
    String text;
    if ("github".equals(repo[0]) && "pull_request".equals(event)) {
      var pr = json.path("pull_request");
      kind = "pull_request";
      url = pr.path("html_url").asString("");
      title = pr.path("title").asString("");
      state = pr.path("merged").asBoolean(false) ? "merged" : "closed".equals(pr.path("state").asString()) ? "closed" : "open";
      text = title + " " + pr.path("head").path("ref").asString("");
    } else if ("gitlab".equals(repo[0]) && "Merge Request Hook".equals(event)) {
      var mr = json.path("object_attributes");
      kind = "pull_request";
      url = mr.path("url").asString("");
      title = mr.path("title").asString("");
      state = switch (mr.path("state").asString()) { case "merged" -> "merged"; case "closed" -> "closed"; default -> "open"; };
      text = title + " " + mr.path("source_branch").asString("");
    } else if ("push".equals(event) || "Push Hook".equals(event)) {
      int n = 0;
      for (JsonNode c : json.path("commits")) n += link(repoId, repo, "commit", c.path("url").asString(c.path("id").asString("")), c.path("message").asString(""), "open", c.path("message").asString(""));
      return n;
    } else {
      return 0;
    }
    return link(repoId, repo, kind, url, title, state, text);
  }

  private int link(UUID repoId, String[] repo, String kind, String url, String title, String state, String text) {
    if (url.isBlank() || !url.startsWith("https://")) return 0;
    var m = Pattern.compile("\\b" + Pattern.quote(repo[2]) + "-(\\d+)\\b", Pattern.CASE_INSENSITIVE).matcher(text);
    int count = 0;
    var seen = new java.util.HashSet<String>();
    while (m.find()) {
      if (!seen.add(m.group(1))) continue;
      var task = jdbc.sql("select t.id from tasks t join code_repos r on r.project_id = t.project_id where r.id = ? and t.number = ?")
          .params(repoId, Integer.parseInt(m.group(1))).query(UUID.class).optional();
      if (task.isEmpty()) continue;
      jdbc.sql("""
              insert into code_links (id, tenant_id, task_id, repo_id, provider, kind, url, title, state) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
              on conflict (task_id, url) do update set state = excluded.state, title = excluded.title, updated_at = now()""")
          .params(UUID.randomUUID(), TenantContext.require(), task.get(), repoId, repo[0], kind, url, title.length() > 300 ? title.substring(0, 300) : title, state).update();
      count++;
    }
    return count;
  }

  static boolean verifyGithub(String secret, @Nullable String signature, byte[] body) {
    if (signature == null || !signature.startsWith("sha256=")) return false;
    try {
      var mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      String expected = "sha256=" + HexFormat.of().formatHex(mac.doFinal(body));
      return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), signature.getBytes(StandardCharsets.UTF_8));
    } catch (java.security.GeneralSecurityException e) {
      return false;
    }
  }
}
