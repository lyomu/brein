package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/**
 * The human-written table the endpoint sweeps cannot supply: for each sensitive endpoint, which
 * kinds of person may use it (release gate p6-03). A role gaining access it should not have, or
 * losing access it needs, fails here. Letters: O owner, A admin, M manager, P plain member, G guest.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PermissionMatrixIT extends IntegrationTest {
  private final Map<Character, Browser> people = new LinkedHashMap<>();

  @BeforeAll
  void everyKindOfPerson() {
    var ws = signUp("matrix");
    people.put('O', ws.owner());
    people.put('A', invite(ws, "a@" + ws.slug() + ".example.com", "member", "admin"));
    people.put('M', invite(ws, "m@" + ws.slug() + ".example.com", "member", "manager"));
    people.put('P', invite(ws, "p@" + ws.slug() + ".example.com", "member", null));
    people.put('G', invite(ws, "g@" + ws.slug() + ".example.com", "guest", null));
  }

  /** Method, path, and the people allowed through (anyone else must be refused with 403 or 404). */
  private record Rule(String method, String path, String allowed, String emptyFor) {}

  private static Rule r(String method, String path, String allowed) {
    return new Rule(method, path, allowed, "");
  }

  /** Allowed through, but the people in emptyFor must get an empty answer (a list with nothing in it). */
  private static Rule r(String method, String path, String allowed, String emptyFor) {
    return new Rule(method, path, allowed, emptyFor);
  }

  private static final List<Rule> RULES = List.of(
      // people and structure
      r("GET", "/api/v1/members", "OAMP"),
      r("GET", "/api/v1/invitations", "OAM"),
      r("GET", "/api/v1/audit", "OA"),
      // roles and access
      r("GET", "/api/v1/access/roles", "OAMP"),
      r("GET", "/api/v1/access/temporary", "O"),
      r("GET", "/api/v1/access/sso", "O"),
      r("GET", "/api/v1/access/scim-tokens", "O"),
      // data, retention, export
      r("GET", "/api/v1/governance/policy", "OAM"),
      r("GET", "/api/v1/governance/export/workspace", "O"),
      // money and customers
      r("GET", "/api/v1/billing", "OAM"),
      r("GET", "/api/v1/business/vendors", "OAMP"),
      r("GET", "/api/v1/business/crm/leads", "OA"),
      // AI administration
      r("GET", "/api/v1/ai/usage", "OA"),
      r("GET", "/api/v1/ai/budget", "OA"),
      // integrations
      r("GET", "/api/v1/integrations/mcp", "OAM"),
      // people operations and money in operations
      r("GET", "/api/v1/operations/leave/types", "OAMPG", "G"),
      r("GET", "/api/v1/operations/budgets", "OAMPG", "G"),
      // platform console is never reachable with a workspace session
      r("GET", "/api/v1/platform/operations", ""));

  @Test
  void eachSensitiveEndpointIsOpenToExactlyTheRolesIntended() {
    var observed = new ArrayList<String>();
    var wrong = new ArrayList<String>();
    for (var rule : RULES) {
      var line = new StringBuilder(rule.path() + " ");
      for (var p : people.entrySet()) {
        var res = p.getValue().raw(rule.method(), rule.path(), null);
        int status = res.status();
        if (status < 400 && rule.emptyFor().indexOf(p.getKey()) >= 0 && !res.text().strip().matches("\\[\\s*]|\\{\\s*}")) {
          wrong.add(rule.path() + " as " + p.getKey() + " should be empty but returned data");
        }
        boolean through = status < 400;
        line.append(p.getKey()).append('=').append(status).append(' ');
        boolean shouldBe = rule.allowed().indexOf(p.getKey()) >= 0;
        if (through != shouldBe || (!through && status != 403 && status != 404)) {
          wrong.add(rule.method() + " " + rule.path() + " as " + p.getKey() + ": " + status + (shouldBe ? " (should be allowed)" : " (should be refused)"));
        }
      }
      observed.add(line.toString());
    }
    System.out.println("PERMISSION MATRIX\n" + String.join("\n", observed));
    assertThat(wrong).isEmpty();
  }

  @Test
  void writesNeedTheirPermissionToo() {
    // A plain member and a guest can neither structure the organisation nor change anyone's access.
    for (char who : new char[] {'P', 'G'}) {
      var b = people.get(who);
      assertThat(b.post("/api/v1/departments", Map.of("name", "Nope")).status()).as("departments as " + who).isIn(403, 404);
      assertThat(b.post("/api/v1/invitations", Map.of("email", "x@example.com")).status()).as("invite as " + who).isIn(403, 404);
      assertThat(b.post("/api/v1/access/roles", Map.of("key", "x", "name", "X", "permissions", List.of("audit.read"))).status())
          .as("custom role as " + who).isIn(403, 404);
      assertThat(b.post("/api/v1/business/vendors", Map.of("name", "Acme")).status()).as("vendor as " + who).isIn(403, 404);
      assertThat(b.post("/api/v1/governance/retention/run", Map.of()).status()).as("retention as " + who).isIn(403, 404);
    }
    // A manager organises people but cannot touch roles, money or customers.
    var m = people.get('M');
    assertThat(m.post("/api/v1/departments", Map.of("name", "Ops")).status()).isEqualTo(201);
    assertThat(m.post("/api/v1/access/roles", Map.of("key", "x", "name", "X", "permissions", List.of("audit.read"))).status()).isIn(403, 404);
    assertThat(m.post("/api/v1/business/vendors", Map.of("name", "Acme")).status()).isIn(403, 404);
  }
}
