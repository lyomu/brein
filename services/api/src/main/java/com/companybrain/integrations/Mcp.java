package com.companybrain.integrations;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.automation.UrlGuard;
import com.companybrain.identity.SecretBox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * MCP servers a workspace has connected (ADR 0034). A manager adds a server, asks it which tools it has,
 * and switches on the ones agents may use. An agent can then <em>propose</em> a call; a person approves it
 * (the tool is a change-kind tool, so it never runs on the model's say-so). The server is called only
 * from here, through the same address check as outgoing webhooks, outside any database transaction, and
 * whatever it returns is handed back as data, shortened and wrapped, never as instructions.
 */
@Service
public class Mcp {
  static final int MAX_RESULT = 4000;
  private static final String PROTOCOL = "2025-03-26";

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final PermissionService permissions;
  private final SecretBox box;
  private final UrlGuard urls;
  private final AuditLog audit;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
  private final JsonMapper json = JsonMapper.builder().build();

  Mcp(JdbcClient jdbc, TransactionTemplate tx, PermissionService permissions, SecretBox box, UrlGuard urls, AuditLog audit) {
    this.jdbc = jdbc;
    this.tx = tx;
    this.permissions = permissions;
    this.box = box;
    this.urls = urls;
    this.audit = audit;
  }

  public record McpToolInfo(String name, String description) {}

  public record McpServer(UUID id, String name, String url, boolean enabled, boolean hasToken, List<McpToolInfo> tools, List<String> allowed, @Nullable String lastError) {}

  private UUID manager() {
    var u = CurrentUser.require();
    if (!u.isTenantUser() || !permissions.tenantPermissions(Principal.membership(u.membershipId())).contains(Permissions.ORG_MANAGE)) throw ApiException.forbidden("Only people who manage the workspace can do that.");
    return u.membershipId();
  }

  private record Row(UUID id, String name, String url, @Nullable String token, boolean enabled, String discovered, List<String> allowed, @Nullable String error) {}

  private List<Row> rows(@Nullable UUID only) {
    return jdbc.sql("select id, name, url, token, enabled, discovered::text, allowed_tools, last_error from mcp_servers where (cast(? as uuid) is null or id = ?) order by name").params(only, only)
        .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5), rs.getString(6),
            List.of((String[]) rs.getArray(7).getArray()), rs.getString(8))).list();
  }

  private McpServer view(Row r) {
    var tools = new ArrayList<McpToolInfo>();
    for (JsonNode t : json.readTree(r.discovered())) tools.add(new McpToolInfo(t.path("name").asString(""), t.path("description").asString("")));
    return new McpServer(r.id(), r.name(), r.url(), r.enabled(), r.token() != null, tools, r.allowed(), r.error());
  }

  public List<McpServer> list() {
    manager();
    return tx.execute(s -> rows(null).stream().map(this::view).toList());
  }

  public McpServer add(String name, String url, @Nullable String token) {
    UUID me = manager();
    urls.check(url);
    if (name == null || !name.matches("[a-z0-9_-]{1,40}")) throw ApiException.badRequest("bad_name", "Name it with lowercase letters, numbers, - or _ (up to 40).");
    UUID id = UUID.randomUUID();
    try {
      tx.executeWithoutResult(s -> {
        jdbc.sql("insert into mcp_servers (id, tenant_id, name, url, token, created_by) values (?, ?, ?, ?, ?, ?)")
            .params(id, TenantContext.require(), name, url.strip(), token == null || token.isBlank() ? null : box.seal(token.strip()), me).update();
        audit.record("mcp.added", "mcp_server", id, Map.of("name", name));
      });
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("name_exists", "A server with that name is already connected.");
    }
    return get(id);
  }

  private McpServer get(UUID id) {
    return tx.execute(s -> rows(id).stream().findFirst().map(this::view).orElseThrow(() -> ApiException.notFound("That server doesn't exist.")));
  }

  public void delete(UUID id) {
    manager();
    tx.executeWithoutResult(s -> {
      if (jdbc.sql("delete from mcp_servers where id = ?").param(id).update() == 0) throw ApiException.notFound("That server doesn't exist.");
      audit.record("mcp.removed", "mcp_server", id, Map.of());
    });
  }

  public McpServer setEnabled(UUID id, boolean enabled) {
    manager();
    tx.executeWithoutResult(s -> {
      if (jdbc.sql("update mcp_servers set enabled = ? where id = ?").params(enabled, id).update() == 0) throw ApiException.notFound("That server doesn't exist.");
      audit.record("mcp." + (enabled ? "enabled" : "disabled"), "mcp_server", id, Map.of());
    });
    return get(id);
  }

  /** Asks the server for its tools. The list is stored; none is switched on by discovery. */
  public McpServer discover(UUID id) {
    manager();
    var r = tx.execute(s -> rows(id).stream().findFirst().orElseThrow(() -> ApiException.notFound("That server doesn't exist.")));
    String error = null;
    String tools = "[]";
    try {
      JsonNode res = rpc(r, "tools/list", Map.of());
      var keep = new ArrayList<Map<String, String>>();
      for (JsonNode t : res.path("tools")) keep.add(Map.of("name", t.path("name").asString(""), "description", cut(t.path("description").asString(""), 300)));
      tools = json.writeValueAsString(keep);
    } catch (ApiException e) {
      error = e.getMessage();
    }
    String t = tools;
    String err = error;
    tx.executeWithoutResult(s -> {
      jdbc.sql("update mcp_servers set discovered = cast(? as jsonb), last_error = ?, allowed_tools = (select coalesce(array_agg(a), '{}') from unnest(allowed_tools) a where cast(? as jsonb) @> jsonb_build_array(jsonb_build_object('name', a)) or cast(? as text) is not null) where id = ?")
          .params(t, err, t, err, id).update();
    });
    return get(id);
  }

  public McpServer setAllowed(UUID id, List<String> tools) {
    manager();
    var r = tx.execute(s -> rows(id).stream().findFirst().orElseThrow(() -> ApiException.notFound("That server doesn't exist.")));
    var known = view(r).tools().stream().map(McpToolInfo::name).toList();
    for (String t : tools) if (!known.contains(t)) throw ApiException.badRequest("unknown_tool", "The server has not listed a tool called " + t + ". Discover its tools first.");
    tx.executeWithoutResult(s -> {
      jdbc.sql("update mcp_servers set allowed_tools = ? where id = ?").params(tools.toArray(new String[0]), id).update();
      audit.record("mcp.tools_set", "mcp_server", id, Map.of("tools", String.join(",", tools)));
    });
    return get(id);
  }

  /** Calls one allowed tool. Used by the agent tool after a person has approved the call. */
  public String call(String server, String tool, Map<String, Object> arguments) {
    var r = tx.execute(s -> rows(null).stream().filter(x -> x.name().equals(server)).findFirst().orElse(null));
    if (r == null || !r.enabled()) throw ApiException.notFound("No connected server is called " + server + ", or it is switched off.");
    if (!r.allowed().contains(tool)) throw ApiException.forbidden("A manager has not allowed " + tool + " on " + server + ".");
    JsonNode res = rpc(r, "tools/call", Map.of("name", tool, "arguments", arguments == null ? Map.of() : arguments));
    var text = new StringBuilder();
    for (JsonNode c : res.path("content")) if ("text".equals(c.path("type").asString("text"))) text.append(c.path("text").asString("")).append('\n');
    String out = cut(text.toString().strip(), MAX_RESULT);
    boolean failed = res.path("isError").asBoolean(false);
    tx.executeWithoutResult(s -> audit.record("mcp.called", "mcp_server", r.id(), Map.of("server", server, "tool", tool, "failed", failed)));
    return "<tool_result source=\"mcp:" + server + "\" tool=\"" + tool + "\">\n" + (res.path("isError").asBoolean(false) ? "The tool reported an error:\n" : "") + out + "\n</tool_result>";
  }

  private static String cut(String s, int max) {
    return s.length() <= max ? s : s.substring(0, max) + "…";
  }

  // ---- the protocol: JSON-RPC over HTTP (Streamable HTTP), initialise first, then the call ------------------------

  private JsonNode rpc(Row r, String method, Object params) {
    URI uri = urls.check(r.url());
    String token = r.token() == null ? null : box.open(r.token());
    try {
      var init = post(uri, token, null, Map.of("jsonrpc", "2.0", "id", 1, "method", "initialize", "params", Map.of("protocolVersion", PROTOCOL, "capabilities", Map.of(), "clientInfo", Map.of("name", "company-brain", "version", "1"))));
      String session = init.getKey();
      post(uri, token, session, Map.of("jsonrpc", "2.0", "method", "notifications/initialized"));
      var res = post(uri, token, session, Map.of("jsonrpc", "2.0", "id", 2, "method", method, "params", params)).getValue();
      if (res.has("error")) throw ApiException.conflict("mcp_error", "The server refused: " + cut(res.path("error").path("message").asString("error"), 200));
      return res.path("result");
    } catch (IOException e) {
      throw ApiException.conflict("mcp_unreachable", "The server could not be reached.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw ApiException.conflict("mcp_unreachable", "The call was interrupted.");
    }
  }

  private Map.Entry<String, JsonNode> post(URI uri, @Nullable String token, @Nullable String session, Map<String, Object> body) throws IOException, InterruptedException {
    var b = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(20)).header("Content-Type", "application/json").header("Accept", "application/json, text/event-stream");
    if (token != null) b.header("Authorization", "Bearer " + token);
    if (session != null) b.header("Mcp-Session-Id", session);
    var res = http.send(b.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(), HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() / 100 != 2) throw ApiException.conflict("mcp_unreachable", "The server answered " + res.statusCode() + ".");
    String sid = res.headers().firstValue("Mcp-Session-Id").orElse(session);
    String text = res.body() == null ? "" : res.body();
    if (text.isBlank()) return Map.entry(sid == null ? "" : sid, json.createObjectNode());
    String type = res.headers().firstValue("Content-Type").orElse("");
    if (type.contains("text/event-stream")) {
      for (String line : text.split("\n")) {
        if (line.startsWith("data:")) {
          JsonNode n = json.readTree(line.substring(5).strip());
          if (n.has("result") || n.has("error")) return Map.entry(sid == null ? "" : sid, n);
        }
      }
      return Map.entry(sid == null ? "" : sid, json.createObjectNode());
    }
    return Map.entry(sid == null ? "" : sid, json.readTree(text));
  }
}
