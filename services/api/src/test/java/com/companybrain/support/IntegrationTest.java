package com.companybrain.support;

import java.sql.DriverManager;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Runs the real API against real Postgres (with pgvector) and Redis in throwaway containers.
 * Postgres is set up like production: migrations run as the owner, the API connects as a
 * separate non-owner role, so row-level security is genuinely in force.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "cb.trust-forwarded-host=true",
    "cb.events.publisher-enabled=false",
    "cb.agents.worker-enabled=false",
    "cb.event-reminders.worker-enabled=false",
    "cb.calendar-sync.worker-enabled=false",
    "cb.automation.worker-enabled=false",
    "cb.knowledge.worker-enabled=false",
    "cb.wiki.reminder-worker-enabled=false",
    "cb.alerts.worker-enabled=false",
    "cb.access.worker-enabled=false",
    "cb.reports.worker-enabled=false",
    "cb.briefings.worker-enabled=false",
    "cb.reminders.worker-enabled=false",
    "cb.service-desk.worker-enabled=false",
    "cb.fx.worker-enabled=false",
    "cb.transcripts.worker-enabled=false",
    "spring.mail.host=127.0.0.1",
    "spring.mail.port=1",
})
public abstract class IntegrationTest {
  static final String APP_USER = "cb_app";
  static final String APP_PASSWORD = "cb_app_test_password";

  static final String PLATFORM_USER = "cb_platform";
  static final String PLATFORM_PASSWORD = "cb_platform_test_password";

  @SuppressWarnings("resource")
  static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(
      DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"))
      .withDatabaseName("companybrain").withUsername("cb_owner").withPassword("cb_owner_test_password")
      // Every distinct test configuration keeps its own cached app context and connection pool; the default 100 runs out.
      .withCommand("postgres", "-c", "max_connections=500");

  @SuppressWarnings("resource")
  static final GenericContainer<?> REDIS = new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379);

  static {
    POSTGRES.start();
    REDIS.start();
    try (var c = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        var s = c.createStatement()) {
      s.execute("create role " + APP_USER + " login password '" + APP_PASSWORD + "'");
      s.execute("create role " + PLATFORM_USER + " login password '" + PLATFORM_PASSWORD + "'");
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry r) {
    r.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    r.add("spring.datasource.username", () -> APP_USER);
    r.add("spring.datasource.password", () -> APP_PASSWORD);
    r.add("spring.flyway.user", POSTGRES::getUsername);
    r.add("spring.flyway.password", POSTGRES::getPassword);
    r.add("spring.flyway.placeholders.app_role", () -> APP_USER);
    r.add("spring.flyway.placeholders.platform_role", () -> PLATFORM_USER);
    r.add("spring.flyway.placeholders.signup_open", () -> "true");
    r.add("cb.platform.database-user", () -> PLATFORM_USER);
    r.add("cb.platform.database-password", () -> PLATFORM_PASSWORD);
    r.add("spring.data.redis.url", () -> "redis://" + REDIS.getHost() + ":" + REDIS.getMappedPort(6379));
  }

  @LocalServerPort
  protected int port;

  @Autowired
  protected StringRedisTemplate redis;

  @BeforeEach
  void clearThrottles() {
    var keys = redis.keys("cb:login-fail:*");
    if (keys != null && !keys.isEmpty()) redis.delete(keys);
  }

  /** Every operation in the published API contract, as {method, path template}. */
  protected java.util.List<String[]> contractOperations() {
    try {
      var res = java.net.http.HttpClient.newHttpClient().send(
          java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:" + port + "/v3/api-docs")).build(),
          java.net.http.HttpResponse.BodyHandlers.ofString());
      var paths = tools.jackson.databind.json.JsonMapper.builder().build().readTree(res.body()).path("paths");
      var operations = new java.util.ArrayList<String[]>();
      for (var e : paths.properties()) {
        for (var m : e.getValue().properties()) {
          String method = m.getKey().toUpperCase();
          if (java.util.List.of("GET", "POST", "PUT", "PATCH", "DELETE").contains(method)) operations.add(new String[] {method, e.getKey()});
        }
      }
      if (operations.size() <= 300) throw new AssertionError("only " + operations.size() + " operations in the contract");
      return operations;
    } catch (java.io.IOException e) {
      throw new java.io.UncheckedIOException(e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(e);
    }
  }

  /** A new browser with its own cookies, talking to the API as if through the given host. */
  protected Browser browser(String host) {
    return new Browser(port, host);
  }

  /** A browser that really uses the host given, even a company's old address, which {@link #browser} maps to the shared address. */
  protected Browser browserOnHost(String host) {
    return new Browser(port, host).literal();
  }

  /** Opens a raw connection as the API's database role (subject to row-level security). */
  protected java.sql.Connection appConnection() throws java.sql.SQLException {
    return DriverManager.getConnection(POSTGRES.getJdbcUrl(), APP_USER, APP_PASSWORD);
  }

  /** Opens a raw connection as the platform console's database role. */
  protected java.sql.Connection platformConnection() throws java.sql.SQLException {
    return DriverManager.getConnection(POSTGRES.getJdbcUrl(), PLATFORM_USER, PLATFORM_PASSWORD);
  }

  /** Opens a raw connection as the owner (bypasses row-level security; for test setup only). */
  protected java.sql.Connection ownerConnection() throws java.sql.SQLException {
    return DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
  }

  public record Workspace(String slug, String host, String email, String password, Browser owner) {}

  /** Signs up a new workspace on the bare domain and follows the hand-off to the shared address, with the new company open. */
  protected Workspace signUp(String prefix) {
    String slug = unique(prefix);
    String email = "owner@" + slug + ".example.com";
    String password = "correct horse battery staple";
    var res = browser("localhost").post("/api/v1/auth/signup", java.util.Map.of(
        "organisationName", "Org " + slug, "subdomain", slug, "name", "Amara Okafor", "email", email, "password", password));
    if (res.status() != 201) throw new AssertionError("sign-up failed: " + res);
    String token = res.text("url").replaceAll(".*handoff=([^&]+).*", "$1");
    String host = slug + ".localhost:3000";
    var owner = browser(host);
    var done = owner.post("/api/v1/auth/handoff", java.util.Map.of("token", token));
    if (done.status() != 200) throw new AssertionError("hand-off failed: " + done);
    return new Workspace(slug, host, email, password, owner);
  }

  /** Invites someone into the workspace and accepts as them; returns their signed-in browser. */
  protected Browser invite(Workspace ws, String email, String kind, String role) {
    var body = new java.util.HashMap<String, Object>();
    body.put("email", email);
    body.put("kind", kind);
    if (role != null) body.put("role", role);
    var created = ws.owner().post("/api/v1/invitations", body);
    if (created.status() != 201) throw new AssertionError("invite failed: " + created);
    String token = created.text("link").replaceAll(".*/invite/", "");
    var person = browser(ws.host());
    var accepted = person.post("/api/v1/invitations/" + token + "/accept",
        java.util.Map.of("name", "Kofi Mensah", "password", "another long password"));
    if (accepted.status() != 200) throw new AssertionError("accept failed: " + accepted);
    return person;
  }

  protected static String totpNow(String secret) {
    try {
      long step = System.currentTimeMillis() / 1000 / 30;
      return new dev.samstevens.totp.code.DefaultCodeGenerator(dev.samstevens.totp.code.HashingAlgorithm.SHA1, 6)
          .generate(secret, step);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  protected static String unique(String prefix) {
    return prefix + Long.toString(System.nanoTime() % 1_000_000_000L, 36);
  }
}
