package com.companybrain.integrations;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** HubSpot, Salesforce, Figma, Zoom and Dropbox through the shared integration framework, against one stand-in server (ADR 0034). Not run against the real providers. */
class EcosystemAdaptersIT extends IntegrationTest {
  private static final List<String> TOKEN_AUTH = new CopyOnWriteArrayList<>();
  private static final Map<String, String> API_AUTH = new ConcurrentHashMap<>();
  private static final HttpServer SERVER = start();
  private static final List<String> PROVIDERS = List.of("hubspot", "salesforce", "figma", "zoom", "dropbox");

  private static HttpServer start() {
    try {
      var s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      s.createContext("/", x -> {
        String path = x.getRequestURI().getPath();
        String query = x.getRequestURI().getQuery();
        String body = new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        String provider = path.split("/")[1];
        String auth = x.getRequestHeaders().getFirst("Authorization");
        String out;
        if (path.endsWith("/token")) {
          TOKEN_AUTH.add(provider + "|" + (auth == null ? "none" : auth.startsWith("Basic ") ? "basic" : auth) + "|" + (body.contains("client_id") ? "form-id" : "no-form-id"));
          out = "{\"access_token\":\"tok-" + provider + "\",\"refresh_token\":\"r-" + provider + "\",\"expires_in\":3600}";
        } else {
          API_AUTH.put(provider, auth == null ? "none" : auth);
          out = switch (path) {
            case "/hubspot/account-info/v3/details" -> "{\"portalId\":4242}";
            case "/hubspot/crm/v3/objects/contacts" -> "{\"results\":[{\"id\":\"1\"}]}";
            case "/salesforce/services/oauth2/userinfo" -> "{\"name\":\"Priya Raman\",\"organization_id\":\"00Dxx\"}";
            case "/figma/v1/me" -> "{\"handle\":\"priya\",\"email\":\"priya@example.test\"}";
            case "/zoom/users/me" -> "{\"email\":\"priya@example.test\"}";
            case "/zoom/users/me/meetings" -> "{\"meetings\":[{\"id\":1},{\"id\":2}]}";
            case "/dropbox/users/get_current_account" -> "{\"name\":{\"display_name\":\"Priya Raman\"}}";
            case "/dropbox/files/list_folder" -> "{\"entries\":[{\"name\":\"a\"}]}";
            default -> "{}";
          };
          if (path.equals("/dropbox/users/get_current_account") && !body.isEmpty()) out = "{\"error\":\"body not allowed\"}";
        }
        byte[] b = out.getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().add("Content-Type", "application/json");
        x.sendResponseHeaders(200, b.length);
        x.getResponseBody().write(b);
        x.close();
      });
      s.start();
      return s;
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  @DynamicPropertySource
  static void providers(DynamicPropertyRegistry r) {
    String base = "http://127.0.0.1:" + SERVER.getAddress().getPort();
    for (String p : PROVIDERS) {
      String k = "cb.integrations.providers." + p + ".";
      r.add(k + "client-id", () -> "test-client");
      r.add(k + "client-secret", () -> "test-secret");
      r.add(k + "auth-url", () -> base + "/" + p + "/authorize");
      r.add(k + "token-url", () -> base + "/" + p + "/token");
      r.add(k + "api-base", () -> base + "/" + p);
    }
  }

  @AfterAll
  static void stop() {
    SERVER.stop(0);
  }

  private String connect(Browser who, String provider) {
    String url = who.post("/api/v1/integrations/" + provider + "/connect", Map.of()).text("url");
    String state = java.util.regex.Pattern.compile("[?&]state=([^&]+)").matcher(url).results().findFirst().orElseThrow().group(1);
    who.get("/api/v1/integrations/callback/" + provider + "?code=good-code&state=" + state);
    assertThat(who.lastLocation()).contains("connected=" + provider);
    for (var p : who.get("/api/v1/integrations").body()) {
      if (p.path("id").asString().equals(provider) && p.path("connections").size() > 0) return p.path("connections").get(0).path("id").asString();
    }
    throw new AssertionError("not connected");
  }

  @Test
  void eachProviderSignsInNamesTheAccountAndChecksItsScope() {
    var ws = signUp("eco");
    for (String p : PROVIDERS) connect(ws.owner(), p);
    var shown = ws.owner().get("/api/v1/integrations").body().toString();
    assertThat(shown).contains("HubSpot account 4242").contains("Priya Raman (00Dxx)").contains("priya").contains("priya@example.test").doesNotContain("tok-hubspot");
    // Zoom and Figma trade the code with Basic auth and nothing in the form; the others use the form.
    assertThat(TOKEN_AUTH).contains("zoom|basic|no-form-id", "figma|basic|no-form-id", "hubspot|none|form-id", "dropbox|none|form-id", "salesforce|none|form-id");
    assertThat(API_AUTH).containsEntry("zoom", "Bearer tok-zoom").containsEntry("dropbox", "Bearer tok-dropbox");
    // "Sync now" on a non-calendar provider runs its check.
    for (var p : ws.owner().get("/api/v1/integrations").body()) {
      if (p.path("id").asString().equals("hubspot") || p.path("id").asString().equals("zoom") || p.path("id").asString().equals("dropbox")) {
        String id = p.path("connections").get(0).path("id").asString();
        var r = ws.owner().post("/api/v1/integrations/" + id + "/sync", Map.of());
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body().toString()).containsAnyOf("Can read contacts", "upcoming meetings", "top level");
      }
    }
  }
}
