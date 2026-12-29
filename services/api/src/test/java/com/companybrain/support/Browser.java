package com.companybrain.support;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.LinkedHashMap;
import java.util.Map;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A minimal browser stand-in: keeps its own cookies, sends the CSRF header the way the web app
 * does, and addresses a host via X-Forwarded-Host (as the web app's proxy does).
 *
 * <p>Companies live at app.&lt;domain&gt;/w/&lt;company&gt; (ADR 0052). A browser made for "acme.localhost:3000" is a
 * browser on the shared address with acme open: it talks to app.localhost:3000, sends company calls to
 * /api/v1/w/acme/..., leaves account calls (sign-in, opening a company, ...) where they are, and after a sign-in
 * opens acme the way the web app does. Moving it to another company's name ({@link #on}) is how the tests replay a
 * session in a company it doesn't belong to. After {@code /support/enter} it is a support session, on /api/v1/s/acme.
 */
public class Browser {
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).build();
  private final int port;
  private String host;
  private final Map<String, String> cookies = new LinkedHashMap<>();
  private String lastLocation;

  /** The Location header of the last answer, if it had one (a redirect). */
  public String lastLocation() {
    return lastLocation;
  }

  public record Response(int status, JsonNode body) {
    public String text(String field) {
      return body.path(field).asString();
    }
  }

  private String[] extraHeader;
  private boolean support;
  private boolean literal;

  /** The shared address every company uses. */
  public static final String APP = "app.localhost:3000";

  private static final java.util.regex.Pattern COMPANY_HOST = java.util.regex.Pattern.compile("^([a-z0-9][a-z0-9-]*)\\.localhost(:\\d+)?$");

  private static final java.util.List<String> ACCOUNT = java.util.List.of(
      "/api/v1/auth/login", "/api/v1/auth/logout", "/api/v1/auth/account", "/api/v1/auth/open", "/api/v1/auth/csrf",
      "/api/v1/auth/mfa/verify", "/api/v1/auth/signup", "/api/v1/auth/handoff", "/api/v1/auth/password/forgot",
      "/api/v1/auth/subdomains/", "/api/v1/auth/sso/discover", "/api/v1/public/", "/api/v1/platform/", "/api/v1/export-links/");

  Browser(int port, String host) {
    this.port = port;
    this.host = host;
  }

  /** Sends every request to the host as given: no mapping to the shared address. */
  Browser literal() {
    this.literal = true;
    return this;
  }

  public Browser on(String newHost) {
    this.host = newHost;
    return this;
  }

  /** The company a host name stands for in these tests ("acme.localhost:3000" -> acme), or null. */
  public static String companyOf(String host) {
    var m = COMPANY_HOST.matcher(host == null ? "" : host);
    if (!m.matches() || m.group(1).equals("app") || m.group(1).equals("admin")) return null;
    return m.group(1);
  }

  /** Where a call the tests address to a company's name really goes on the shared address. */
  public static String pathFor(String company, String path, boolean support) {
    if (company == null || !path.startsWith("/api/v1/")) return path;
    String bare = path.split("\\?", 2)[0];
    if (!path.startsWith("/api/v1/public/events/")
        && ACCOUNT.stream().anyMatch(p -> bare.equals(p) || bare.startsWith(p.endsWith("/") ? p : p + "/"))) return path;
    return "/api/v1/" + (support ? "s/" : "w/") + company + path.substring("/api/v1".length());
  }

  /** The host header a call really carries: the shared address for a company's name. */
  public static String hostFor(String host) {
    return companyOf(host) == null ? host : APP;
  }

  public String cookie(String name) {
    return cookies.get(name);
  }

  public Response get(String path) {
    return send("GET", path, null);
  }

  public Response post(String path, Object body) {
    return send("POST", path, body);
  }

  /** A POST that also sends one extra header, such as Idempotency-Key. */
  public Response postWithHeader(String path, Object body, String header, String value) {
    this.extraHeader = new String[] {header, value};
    return send("POST", path, body);
  }

  /** Sends one extra header with the next request, whatever its method. */
  public Browser withHeader(String header, String value) {
    this.extraHeader = new String[] {header, value};
    return this;
  }

  public Response put(String path, Object body) {
    return send("PUT", path, body);
  }

  public Response patch(String path, Object body) {
    return send("PATCH", path, body);
  }

  public Response delete(String path) {
    return send("DELETE", path, null);
  }

  public Response delete(String path, Object body) {
    return send("DELETE", path, body);
  }

  /** A POST whose answer is not JSON (a server-sent event stream): the status and the raw text. */
  public record RawResponse(int status, String text) {}

  public RawResponse postForText(String path, Object body) {
    var res = exchange("POST", path, body);
    return new RawResponse(res.statusCode(), res.body());
  }

  /** Any method, any answer: just the status and the raw text. Used by sweeps over every endpoint. */
  public RawResponse raw(String method, String path, Object body) {
    var res = exchange(method, path, body);
    return new RawResponse(res.statusCode(), res.body());
  }

  public RawResponse getForText(String path) {
    var res = exchange("GET", path, null);
    return new RawResponse(res.statusCode(), res.body());
  }

  public record BytesResponse(int status, byte[] bytes) {}

  /** A file sent as multipart/form-data, as a browser's file upload does. Pass it as the body of {@link #post}. */
  public record Multipart(String field, String fileName, String contentType, byte[] bytes) {}

  /** A GET whose answer is binary (a file download). */
  public BytesResponse getForBytes(String path) {
    try {
      String company = literal ? null : companyOf(host);
      var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + pathFor(company, path, support)))
          .header("X-Forwarded-Host", company == null ? host : APP).GET();
      if (!cookies.isEmpty()) {
        builder.header("Cookie", String.join("; ", cookies.entrySet().stream().map(e -> e.getKey() + "=" + e.getValue()).toList()));
      }
      var res = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
      return new BytesResponse(res.statusCode(), res.body());
    } catch (java.io.IOException | InterruptedException e) {
      throw new IllegalStateException(e);
    }
  }

  private Response send(String method, String path, Object body) {
    var res = exchange(method, path, body);
    try {
      JsonNode json = res.body() == null || res.body().isBlank() ? JSON.createObjectNode() : JSON.readTree(res.body());
      return new Response(res.statusCode(), json);
    } catch (RuntimeException e) {
      throw new IllegalStateException("Not JSON: " + res.body(), e);
    }
  }

  private HttpResponse<String> exchange(String method, String path, Object body) {
    String company = literal ? null : companyOf(host);
    if (company != null && path.startsWith("/api/v1/support/enter")) support = true;
    String[] extra = extraHeader;
    var res = call(method, pathFor(company, path, support), body);
    if (company == null || res.statusCode() != 200 || !method.equals("POST")) return res;
    // Signing in names no company; the web app then opens the one the person came for. So does this browser.
    boolean signedIn = switch (path) {
      case "/api/v1/auth/login", "/api/v1/auth/mfa/verify", "/api/v1/auth/handoff" -> true;
      default -> path.matches("^/api/v1/invitations/[^/]+/accept$");
    };
    if (!signedIn || res.body().contains("\"mfaRequired\":true")) return res;
    // The same browser opens the company, so a one-off header (such as the client's address) goes with it too.
    extraHeader = extra;
    var opened = call("POST", "/api/v1/auth/open", java.util.Map.of("slug", company));
    return opened.statusCode() == 200 ? res : opened;
  }

  private HttpResponse<String> call(String method, String path, Object body) {
    try {
      String[] extra = extraHeader;
      extraHeader = null;
      if (!method.equals("GET") && !cookies.containsKey("XSRF-TOKEN")) call("GET", "/api/v1/auth/csrf", null);
      var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
          .header("X-Forwarded-Host", literal ? host : hostFor(host))
          .header("Accept", "application/json");
      if (!cookies.isEmpty()) {
        builder.header("Cookie", String.join("; ", cookies.entrySet().stream().map(e -> e.getKey() + "=" + e.getValue()).toList()));
      }
      if (cookies.containsKey("XSRF-TOKEN")) builder.header("X-XSRF-TOKEN", cookies.get("XSRF-TOKEN"));
      if (extra != null) builder.header(extra[0], extra[1]);
      if (body instanceof Multipart file) {
        String boundary = "----cb" + System.nanoTime();
        var out = new java.io.ByteArrayOutputStream();
        out.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + file.field() + "\"; filename=\"" + file.fileName()
            + "\"\r\nContent-Type: " + file.contentType() + "\r\n\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        out.writeBytes(file.bytes());
        out.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        builder.header("Content-Type", "multipart/form-data; boundary=" + boundary);
        builder.method(method, HttpRequest.BodyPublishers.ofByteArray(out.toByteArray()));
      } else if (body instanceof byte[] raw) {
        builder.header("Content-Type", "application/octet-stream");
        builder.method(method, HttpRequest.BodyPublishers.ofByteArray(raw));
      } else if (body != null) {
        builder.header("Content-Type", "application/json");
        builder.method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
      } else {
        builder.method(method, HttpRequest.BodyPublishers.noBody());
      }
      var res = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString());
      lastLocation = res.headers().firstValue("Location").orElse(null);
      for (String setCookie : res.headers().allValues("Set-Cookie")) {
        String pair = setCookie.split(";", 2)[0];
        int eq = pair.indexOf('=');
        String name = pair.substring(0, eq).trim();
        String value = pair.substring(eq + 1).trim();
        boolean expired = setCookie.toLowerCase().contains("max-age=0") || value.isEmpty();
        if (expired) cookies.remove(name); else cookies.put(name, value);
      }
      return res;
    } catch (java.io.IOException | InterruptedException e) {
      throw new IllegalStateException(e);
    }
  }
}
