package com.companybrain.integrations;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** A stand-in for Google, GitHub, Slack and a Teams webhook, on one local port. Nothing here talks to a real provider. */
final class StandIn {
  static final JsonMapper JSON = JsonMapper.builder().build();
  final HttpServer server;
  final String base;
  /** Every request: "METHOD /path" plus the body. */
  final List<String> requests = new CopyOnWriteArrayList<>();
  final List<String> tokenGrants = new CopyOnWriteArrayList<>();
  /** The client id each token call came with. */
  final List<String> tokenClients = new CopyOnWriteArrayList<>();
  /** Grants withdrawn: "provider:token". */
  final List<String> revoked = new CopyOnWriteArrayList<>();
  final List<String> slackPosts = new CopyOnWriteArrayList<>();
  final List<String> teamsPosts = new CopyOnWriteArrayList<>();
  /** The outside calendar: id → {summary, start, end, etag}. */
  final Map<String, String[]> calendar = new LinkedHashMap<>();
  /** Outside events written as Google JSON (repeating, all-day, changed dates): id → the item without id and etag. */
  final Map<String, String> rawItems = new LinkedHashMap<>();
  /** A series' dates, as returned by its instances call: series id → a JSON array of items. */
  final Map<String, String> instances = new LinkedHashMap<>();
  /** The last body sent for each outside id (new or changed). */
  final Map<String, String> bodies = new LinkedHashMap<>();
  volatile boolean failCalendar;
  private int seq = 0;

  StandIn() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    base = "http://127.0.0.1:" + server.getAddress().getPort();
    server.createContext("/", this::handle);
    server.start();
  }

  private static String body(HttpExchange x) throws IOException {
    return new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
  }

  private static void send(HttpExchange x, int status, String json) throws IOException {
    byte[] b = json.getBytes(StandardCharsets.UTF_8);
    x.getResponseHeaders().add("Content-Type", "application/json");
    x.sendResponseHeaders(status, b.length == 0 ? -1 : b.length);
    if (b.length > 0) x.getResponseBody().write(b);
    x.close();
  }

  private static Map<String, String> form(String body) {
    var m = new LinkedHashMap<String, String>();
    for (String pair : body.split("&")) {
      int i = pair.indexOf('=');
      if (i > 0) m.put(URLDecoder.decode(pair.substring(0, i), StandardCharsets.UTF_8), URLDecoder.decode(pair.substring(i + 1), StandardCharsets.UTF_8));
    }
    return m;
  }

  synchronized String put(String id, String summary, String start, String end) {
    if (id == null) id = "ext-" + (++seq);
    calendar.put(id, new String[] {summary, start, end, "etag-" + (++seq)});
    return id;
  }

  private String items() {
    var out = new ArrayList<String>();
    rawItems.forEach((id, json) -> out.add("{\"id\":\"" + id + "\",\"etag\":\"etag-raw-" + id + "-" + json.hashCode() + "\"," + json.substring(json.indexOf('{') + 1)));
    calendar.forEach((id, e) -> out.add("{\"id\":\"" + id + "\",\"summary\":\"" + e[0] + "\",\"etag\":\"" + e[3] + "\",\"status\":\"confirmed\",\"start\":{\"dateTime\":\"" + e[1]
        + "\"},\"end\":{\"dateTime\":\"" + e[2] + "\"}}"));
    return "{\"items\":[" + String.join(",", out) + "]}";
  }

  private void handle(HttpExchange x) throws IOException {
    String path = x.getRequestURI().getPath();
    String method = x.getRequestMethod();
    String body = body(x);
    requests.add(method + " " + path + " " + body);
    String auth = x.getRequestHeaders().getFirst("Authorization");
    boolean authed = auth != null && (auth.equals("Bearer at-1") || auth.equals("Bearer at-2") || auth.equals("Bearer xoxb-test") || auth.equals("Bearer gh-1"));
    if (path.endsWith("/token")) {
      var f = form(body);
      tokenGrants.add(f.get("grant_type") + ":" + f.getOrDefault("code", f.getOrDefault("refresh_token", "")) + ":" + (f.containsKey("code_verifier") ? "pkce" : "nopkce"));
      tokenClients.add(f.getOrDefault("client_id", "") + ":" + f.getOrDefault("client_secret", ""));
      if ("refresh_token".equals(f.get("grant_type"))) {
        send(x, 200, "{\"access_token\":\"at-2\",\"expires_in\":3600}");
      } else if ("bad-code".equals(f.get("code"))) {
        send(x, 400, "{\"error\":\"invalid_grant\"}");
      } else if (path.startsWith("/slack")) {
        send(x, 200, "{\"ok\":true,\"access_token\":\"xoxb-test\",\"scope\":\"chat:write,commands\"}");
      } else if (path.startsWith("/github")) {
        send(x, 200, "{\"access_token\":\"gh-1\",\"scope\":\"read:user,repo\"}");
      } else if ("limited-code".equals(f.get("code"))) {
        send(x, 200, "{\"access_token\":\"at-1\",\"refresh_token\":\"rt-1\",\"expires_in\":3600,\"scope\":\"openid email\"}");
      } else {
        send(x, 200, "{\"access_token\":\"at-1\",\"refresh_token\":\"rt-1\",\"expires_in\":3600,\"scope\":\"openid email https://www.googleapis.com/auth/calendar\"}");
      }
      return;
    }
    if (path.equals("/google/revoke")) {
      revoked.add("google:" + form(body).get("token"));
      send(x, 200, "{}");
      return;
    }
    if (method.equals("DELETE") && path.startsWith("/github/applications/") && path.endsWith("/grant")) {
      String pair = auth == null || !auth.startsWith("Basic ") ? "" : new String(java.util.Base64.getDecoder().decode(auth.substring(6)), java.nio.charset.StandardCharsets.UTF_8);
      revoked.add("github:" + JSON.readTree(body).path("access_token").asString() + ":" + pair);
      send(x, 204, "");
      return;
    }
    if (path.startsWith("/teams-hook")) {
      teamsPosts.add(body);
      send(x, 200, "{}");
      return;
    }
    if (!authed) {
      send(x, 401, "{\"error\":\"unauthorised\"}");
      return;
    }
    if (path.equals("/google/oauth2/v3/userinfo")) {
      send(x, 200, "{\"email\":\"amara@example.test\"}");
    } else if (path.startsWith("/google/calendar/v3/calendars/primary/events")) {
      if (failCalendar) {
        send(x, 500, "{\"error\":\"boom\"}");
        return;
      }
      String id = path.length() > "/google/calendar/v3/calendars/primary/events/".length() ? path.substring("/google/calendar/v3/calendars/primary/events/".length()) : null;
      if (id != null && id.endsWith("/instances")) {
        send(x, 200, "{\"items\":" + instances.getOrDefault(id.substring(0, id.length() - "/instances".length()), "[]") + "}");
        return;
      }
      JsonNode j = body.isBlank() ? null : JSON.readTree(body);
      switch (method) {
        case "GET" -> send(x, 200, items());
        case "POST" -> {
          String nid = put(null, j.path("summary").asString(), j.path("start").path("dateTime").asString(j.path("start").path("date").asString("")),
              j.path("end").path("dateTime").asString(j.path("end").path("date").asString("")));
          bodies.put(nid, body);
          send(x, 200, "{\"id\":\"" + nid + "\",\"etag\":\"" + calendar.get(nid)[3] + "\"}");
        }
        case "PATCH" -> {
          put(id, j.path("summary").asString(), j.path("start").path("dateTime").asString(j.path("start").path("date").asString("")),
              j.path("end").path("dateTime").asString(j.path("end").path("date").asString("")));
          bodies.put(id, body);
          send(x, 200, "{\"id\":\"" + id + "\",\"etag\":\"" + calendar.get(id)[3] + "\"}");
        }
        case "DELETE" -> {
          calendar.remove(id);
          rawItems.remove(id);
          send(x, 204, "");
        }
        default -> send(x, 405, "{}");
      }
    } else if (path.equals("/github/user")) {
      send(x, 200, "{\"login\":\"amara-okafor\"}");
    } else if (path.equals("/github/user/repos")) {
      send(x, 200, "[{\"name\":\"site\"},{\"name\":\"api\"}]");
    } else if (path.equals("/slack/auth.revoke")) {
      revoked.add("slack:" + auth.substring("Bearer ".length()));
      send(x, 200, "{\"ok\":true,\"revoked\":true}");
    } else if (path.equals("/slack/auth.test")) {
      send(x, 200, "{\"ok\":true,\"team\":\"Okafor Studio\"}");
    } else if (path.equals("/slack/chat.postMessage")) {
      slackPosts.add(body);
      send(x, 200, "{\"ok\":true}");
    } else {
      send(x, 404, "{}");
    }
  }

  void stop() {
    server.stop(0);
  }
}
