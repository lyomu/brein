package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Release gates that look at the whole system rather than one feature (blueprint 15.2):
 * database structure (tenant isolation, data integrity) and a sweep over every endpoint in the
 * published API contract (authentication, authorisation, no server errors).
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ReleaseGatesIT extends IntegrationTest {
  /** Endpoints that are public on purpose; each is checked separately below or has its own test. */
  private static final List<String> PUBLIC_PREFIXES = List.of(
      "/api/v1/auth/csrf", "/api/v1/auth/me", "/api/v1/auth/subdomains/", "/api/v1/auth/signup",
      "/api/v1/auth/login", "/api/v1/auth/handoff", "/api/v1/auth/logout", "/api/v1/auth/password/forgot",
      "/api/v1/auth/password/reset", "/api/v1/auth/sso/", "/api/v1/webhooks/", "/api/v1/scim/",
      "/api/v1/invitations/", "/api/v1/platform/auth/", "/api/v1/export-links/open", "/api/v1/public/",
      // A support session starts from the console's one-time link; without one it is refused (SupportAccessIT).
      "/api/v1/support/enter");

  private Workspace ws;
  private Browser guest;
  private final List<String[]> operations = new ArrayList<>();

  @BeforeAll
  void load() throws Exception {
    ws = signUp("gates");
    guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    var res = HttpClient.newHttpClient().send(
        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/v3/api-docs")).build(),
        HttpResponse.BodyHandlers.ofString());
    JsonNode paths = JsonMapper.builder().build().readTree(res.body()).path("paths");
    for (var e : paths.properties()) {
      for (var m : e.getValue().properties()) {
        String method = m.getKey().toUpperCase();
        if (List.of("GET", "POST", "PUT", "PATCH", "DELETE").contains(method)) {
          operations.add(new String[] {method, e.getKey()});
        }
      }
    }
    assertThat(operations.size()).as("operations in the contract").isGreaterThan(300);
  }

  private static String fill(String path) {
    return path.replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
  }

  private static boolean isPublic(String path) {
    return PUBLIC_PREFIXES.stream().anyMatch(path::startsWith);
  }

  // --- Tenant isolation and data integrity, in the database --------------------------------------

  @Test
  void everyTenantTableHasAnIsolationPolicyAndOnlyTheOwnerBypassesIt() throws SQLException {
    var problems = new ArrayList<String>();
    try (var c = ownerConnection(); var s = c.createStatement()) {
      try (var rs = s.executeQuery("""
          select c.relname from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
          where n.nspname = 'public' and c.relkind = 'r'
            and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'tenant_isolation')""")) {
        while (rs.next()) problems.add("no tenant_isolation policy on " + rs.getString(1));
      }
      try (var rs = s.executeQuery(
          "select rolname from pg_roles where rolname = 'cb_app' and (rolsuper or rolbypassrls)")) {
        while (rs.next()) problems.add("the API's database role can bypass row-level security");
      }
    }
    assertThat(problems).isEmpty();
  }

  @Test
  void everyLinkBetweenTenantTablesCarriesTheTenant() throws SQLException {
    // A foreign key that does not include tenant_id could point at another tenant's row.
    var problems = new ArrayList<String>();
    try (var c = ownerConnection(); var s = c.createStatement(); var rs = s.executeQuery("""
        select con.conrelid::regclass::text, con.conname
        from pg_constraint con
        where con.contype = 'f' and con.connamespace = 'public'::regnamespace
          and exists (select 1 from pg_attribute a where a.attrelid = con.conrelid and a.attname = 'tenant_id' and not a.attisdropped)
          and exists (select 1 from pg_attribute a where a.attrelid = con.confrelid and a.attname = 'tenant_id' and not a.attisdropped)
          and not exists (select 1 from pg_attribute a where a.attrelid = con.conrelid and a.attname = 'tenant_id'
                          and a.attnum = any (con.conkey))""")) {
      while (rs.next()) problems.add(rs.getString(1) + "." + rs.getString(2));
    }
    assertThat(problems).as("foreign keys between tenant tables that leave tenant_id out").isEmpty();
  }

  @Test
  void migrationsAllSucceededAndEveryConstraintIsValidated() throws SQLException {
    try (var c = ownerConnection(); var s = c.createStatement()) {
      try (var rs = s.executeQuery("select count(*) from flyway_schema_history where success = false")) {
        rs.next();
        assertThat(rs.getInt(1)).as("failed migrations").isZero();
      }
      try (var rs = s.executeQuery("select count(*) from pg_constraint where not convalidated")) {
        rs.next();
        assertThat(rs.getInt(1)).as("constraints added NOT VALID and never validated").isZero();
      }
      try (var rs = s.executeQuery("select count(*) from flyway_schema_history where version is not null")) {
        rs.next();
        assertThat(rs.getInt(1)).as("applied versioned migrations").isGreaterThanOrEqualTo(38);
      }
    }
  }

  // --- Authentication: nothing answers a stranger ---------------------------------------------------

  @Test
  void everyNonPublicEndpointRefusesAStranger() {
    var stranger = browser(ws.host());
    var open = new ArrayList<String>();
    for (var op : operations) {
      if (isPublic(op[1])) continue;
      var res = stranger.raw(op[0], fill(op[1]), op[0].equals("GET") || op[0].equals("DELETE") ? null : Map.of());
      if (res.status() != 401 && res.status() != 403) open.add(op[0] + " " + op[1] + " -> " + res.status());
    }
    assertThat(open).as("endpoints that answered someone who is not signed in").isEmpty();
  }

  @Test
  void publicWebhooksRejectUnsignedCalls() {
    var stranger = browser(ws.host());
    var open = new ArrayList<String>();
    for (var op : operations) {
      if (!op[1].startsWith("/api/v1/webhooks/") && !op[1].startsWith("/api/v1/scim/")) continue;
      var res = stranger.raw(op[0], fill(op[1]), Map.of());
      if (res.status() < 400 || res.status() >= 500) open.add(op[0] + " " + op[1] + " -> " + res.status());
    }
    assertThat(open).as("unsigned webhook or SCIM calls that were accepted or crashed").isEmpty();
  }

  @Test
  void aPlatformAdminEndpointIsNeverOpenToATenantOwner() {
    var open = new ArrayList<String>();
    for (var op : operations) {
      if (!op[1].startsWith("/api/v1/platform/") || op[1].startsWith("/api/v1/platform/auth/")) continue;
      var res = ws.owner().raw(op[0], fill(op[1]), op[0].equals("GET") || op[0].equals("DELETE") ? null : Map.of());
      if (res.status() != 401 && res.status() != 403) open.add(op[0] + " " + op[1] + " -> " + res.status());
    }
    assertThat(open).isEmpty();
  }

  // --- No server errors for a signed-in person, whoever they are ---------------------------------------

  @Test
  void ownerReadsNeverCrashTheServer() {
    var crashes = new ArrayList<String>();
    for (var op : operations) {
      if (!op[0].equals("GET") || isPublic(op[1]) || op[1].startsWith("/api/v1/platform/")) continue;
      var res = ws.owner().raw("GET", fill(op[1]), null);
      if (res.status() == 500) crashes.add(op[1] + " -> " + res.status());
    }
    assertThat(crashes).as("GET endpoints that returned a server error").isEmpty();
  }

  @Test
  void aGuestNeverGetsAServerErrorOrAnAdminList() {
    var crashes = new ArrayList<String>();
    for (var op : operations) {
      if (!op[0].equals("GET") || isPublic(op[1]) || op[1].startsWith("/api/v1/platform/")) continue;
      var res = guest.raw("GET", fill(op[1]), null);
      if (res.status() == 500) crashes.add(op[1] + " -> " + res.status());
    }
    assertThat(crashes).isEmpty();
    // Spot checks: administration and money are closed to a guest.
    for (var path : List.of("/api/v1/members", "/api/v1/audit", "/api/v1/billing", "/api/v1/business/vendors",
        "/api/v1/business/crm/leads", "/api/v1/ai/usage")) {
      var res = guest.raw("GET", path, null);
      assertThat(res.status()).as(path).isIn(403, 404);
    }
  }

  @Test
  void ownerWritesWithEmptyBodiesAreRefusedNotCrashed() {
    var crashes = new ArrayList<String>();
    for (var op : operations) {
      if (op[0].equals("GET") || isPublic(op[1]) || op[1].startsWith("/api/v1/platform/")) continue;
      // Destructive or session-ending calls are skipped: they would end the sweep, not test it.
      if (op[1].contains("/erasure") || op[1].contains("/delete") || op[1].endsWith("/deactivate")) continue;
      var res = ws.owner().raw(op[0], fill(op[1]), op[0].equals("DELETE") ? null : Map.of());
      if (res.status() == 500) crashes.add(op[0] + " " + op[1] + " -> " + res.status());
    }
    assertThat(crashes).as("writes that returned a server error on an empty or unknown request").isEmpty();
  }
}
