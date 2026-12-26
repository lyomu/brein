package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Release gate "audit coverage for sensitive operations" (blueprint 15.2): people, money, access
 * and data-leaving actions must each leave a row in the audit log, naming who did what.
 */
class AuditCoverageIT extends IntegrationTest {
  private static final String OPS = "/api/v1/operations";

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private List<String> actions(Workspace ws) throws SQLException {
    UUID tenant = UUID.fromString(ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
    var out = new ArrayList<String>();
    try (var c = ownerConnection(); var s = c.prepareStatement("select action from audit_log where tenant_id = ?")) {
      s.setObject(1, tenant);
      try (var rs = s.executeQuery()) {
        while (rs.next()) out.add(rs.getString(1));
      }
    }
    return out;
  }

  @Test
  void sensitiveActionsLeaveAnAuditRow() throws SQLException {
    var ws = signUp("audit");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String kofiId = membershipOf(kofi);
    String owner = membershipOf(ws.owner());

    // Access: a role change and a deactivation
    ws.owner().put("/api/v1/members/" + kofiId + "/role", Map.of("role", "manager"));
    ws.owner().put("/api/v1/members/" + kofiId + "/role", Map.of("role", "member"));

    // People: offboarding started, leave decided
    ws.owner().post(OPS + "/lifecycle", Map.of("personId", kofiId, "kind", "offboarding"));
    ws.owner().post(OPS + "/leave/types", Map.of("name", "Annual", "daysPerYear", 10));
    String type = ws.owner().get(OPS + "/leave/types").body().get(0).path("id").asString();
    String leave = kofi.post(OPS + "/leave", Map.of("typeId", type, "from", "2031-03-03", "to", "2031-03-04")).text("id");
    ws.owner().post(OPS + "/leave/" + leave + "/decision", Map.of("approve", true));

    // Money: a budget, an expense decided and paid, an asset handed out
    ws.owner().post(OPS + "/budgets", Map.of("name", "Tools", "year", 2031, "amountCents", 500000));
    String budget = ws.owner().get(OPS + "/budgets").body().get(0).path("id").asString();
    String expense = kofi.post(OPS + "/expenses", Map.of("budgetId", budget, "amountCents", 4000, "category", "Software")).text("id");
    ws.owner().post(OPS + "/expenses/" + expense + "/decision", Map.of("approve", true));
    ws.owner().post(OPS + "/expenses/" + expense + "/paid", Map.of());
    ws.owner().post(OPS + "/assets", Map.of("name", "Laptop", "tag", "LT-1"));
    String asset = ws.owner().get(OPS + "/assets").body().get(0).path("id").asString();
    ws.owner().put(OPS + "/assets/" + asset, Map.of("personId", kofiId));
    ws.owner().put(OPS + "/assets/" + asset + "/condition", Map.of("condition", "fair"));
    String licence = ws.owner().post(OPS + "/licences", Map.of("name", "Slack", "seats", 2)).body().get(0).path("id").asString();
    ws.owner().post(OPS + "/licences/" + licence + "/seats", Map.of("personId", kofiId));
    ws.owner().post(OPS + "/people/" + kofiId + "/equipment/return", Map.of());
    ws.owner().delete(OPS + "/licences/" + licence);

    // Service desk: a request worked
    var form = new java.util.HashMap<String, Object>();
    form.put("name", "Access");
    form.put("category", "it");
    form.put("fields", List.of(Map.of("key", "what", "label", "What", "type", "text", "required", true, "options", List.of())));
    form.put("published", true);
    String formId = ws.owner().post(OPS + "/forms", form).text("id");
    String request = kofi.post(OPS + "/forms/" + formId + "/submit", Map.of("data", Map.of("what", "VPN"))).text("id");
    ws.owner().patch(OPS + "/requests/" + request, Map.of("status", "resolved"));

    // Data leaving the workspace
    ws.owner().getForText("/api/v1/governance/export/workspace");

    assertThat(actions(ws)).contains(
        "member.role_changed", "lifecycle.offboarding_started", "leave.approved",
        "governance.workspace_exported", "budget.created", "expense.approved", "expense.paid", "asset.assigned", "request.resolved",
        "asset.added", "asset.condition", "licence.added", "licence.seat_given", "licence.seat_taken", "assets.returned", "licence.deleted");
    assertThat(owner).isNotBlank();
  }

  @Test
  void everyRowNamesItsActor() throws SQLException {
    var ws = signUp("audit-actor");
    ws.owner().post("/api/v1/departments", Map.of("name", "Finance"));
    UUID tenant = UUID.fromString(ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
    try (var c = ownerConnection(); var s = c.prepareStatement(
        "select count(*) from audit_log where tenant_id = ? and actor_type = 'user' and actor_id is null")) {
      s.setObject(1, tenant);
      try (var rs = s.executeQuery()) {
        rs.next();
        assertThat(rs.getInt(1)).as("audit rows without an actor").isZero();
      }
    }
  }

  @Test
  void theAuditLogCanBeFilteredPagedAndIsForAuditReadersOnly() {
    var ws = signUp("audit-read");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    ws.owner().post("/api/v1/departments", Map.of("name", "Finance"));
    ws.owner().post("/api/v1/departments", Map.of("name", "People"));
    var all = ws.owner().get("/api/v1/audit?limit=500").body();
    assertThat(all.size()).isGreaterThanOrEqualTo(3);
    var onlyDepartments = ws.owner().get("/api/v1/audit?action=department.").body();
    assertThat(onlyDepartments).hasSize(2);
    for (var row : onlyDepartments) assertThat(row.path("action").asString()).startsWith("department.");
    // A % in the filter is text, not a wildcard
    assertThat(ws.owner().get("/api/v1/audit?action=%25").body()).isEmpty();
    assertThat(ws.owner().get("/api/v1/audit?actor=amara").body().size()).isGreaterThanOrEqualTo(2);
    assertThat(ws.owner().get("/api/v1/audit?actor=nobody-called-this").body()).isEmpty();
    // Paging back: ask for rows older than the newest one
    String newest = all.get(0).path("occurredAt").asString();
    var older = ws.owner().get("/api/v1/audit?limit=500&before=" + java.net.URLEncoder.encode(newest, java.nio.charset.StandardCharsets.UTF_8)).body();
    assertThat(older.size()).isLessThan(all.size());
    assertThat(kofi.get("/api/v1/audit").status()).isEqualTo(403);
  }
}
