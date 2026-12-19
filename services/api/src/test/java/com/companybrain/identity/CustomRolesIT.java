package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Custom roles, temporary access and access requests (ADR 0033). */
class CustomRolesIT extends IntegrationTest {
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void aCustomRoleCarriesOnlyChosenPermissionsAndCannotBeUsedToClimb() {
    var ws = signUp("cr-roles");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var made = ws.owner().post("/api/v1/access/roles", Map.of("name", "Auditor", "description", "Reads the audit log", "permissions", List.of("audit.read", "members.view")));
    assertThat(made.status()).isEqualTo(201);
    assertThat(made.body().path("key").asString()).isEqualTo("custom-auditor");
    assertThat(ws.owner().post("/api/v1/access/roles", Map.of("name", "Auditor", "permissions", List.of("audit.read"))).status()).isEqualTo(409);
    assertThat(ws.owner().post("/api/v1/access/roles", Map.of("name", "Bad", "permissions", List.of("nope"))).status()).isEqualTo(400);
    assertThat(kofi.post("/api/v1/access/roles", Map.of("name", "Mine", "permissions", List.of("members.view"))).status()).isEqualTo(403);

    // a member with the custom role can read the audit log; a plain member cannot
    assertThat(kofi.get("/api/v1/audit").status()).isIn(403, 404);
    assertThat(ws.owner().put("/api/v1/members/" + membershipOf(kofi) + "/role", Map.of("role", "custom-auditor")).status()).isIn(200, 204);
    assertThat(kofi.get("/api/v1/audit").status()).isEqualTo(200);

    // can't delete a role that is in use; can delete an unused one
    assertThat(ws.owner().delete("/api/v1/access/roles/custom-auditor").status()).isEqualTo(409);
    ws.owner().post("/api/v1/access/roles", Map.of("name", "Spare", "permissions", List.of("members.view")));
    assertThat(ws.owner().delete("/api/v1/access/roles/custom-spare").status()).isEqualTo(204);
    assertThat(ws.owner().delete("/api/v1/access/roles/admin").status()).isEqualTo(400);
  }

  @Test
  void temporaryAccessWorksUntilItExpiresAndRequestsNeedAnApprover() throws Exception {
    var ws = signUp("cr-temp");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String kofiId = membershipOf(kofi);

    // a request, answered by the owner, becomes a temporary role
    assertThat(kofi.post("/api/v1/access/requests", Map.of("roleKey", "owner", "days", 3, "reason", "x")).status()).isEqualTo(400);
    var req = kofi.post("/api/v1/access/requests", Map.of("roleKey", "admin", "days", 3, "reason", "Covering for Priya while she is away"));
    assertThat(req.status()).isEqualTo(201);
    String id = req.text("id");
    assertThat(kofi.post("/api/v1/access/requests", Map.of("roleKey", "admin", "days", 3, "reason", "again")).status()).isEqualTo(409);
    assertThat(zed.get("/api/v1/access/requests").body()).isEmpty(); // not visible to others
    assertThat(kofi.post("/api/v1/access/requests/" + id + "/decision", Map.of("approve", true)).status()).isEqualTo(403); // can't answer own
    assertThat(kofi.get("/api/v1/audit").status()).isIn(403, 404);
    assertThat(ws.owner().post("/api/v1/access/requests/" + id + "/decision", Map.of("approve", true, "note", "ok")).body().path("status").asString()).isEqualTo("approved");
    assertThat(kofi.get("/api/v1/audit").status()).isEqualTo(200);
    assertThat(ws.owner().post("/api/v1/access/requests/" + id + "/decision", Map.of("approve", false)).status()).isEqualTo(409);
    assertThat(ws.owner().get("/api/v1/access/temporary").body().toString()).contains("Admin");

    // when the time runs out the access stops at once, with no job needed
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update role_assignments set expires_at = now() - interval '1 minute' where principal_id = '" + kofiId + "' and expires_at is not null");
    }
    assertThat(kofi.get("/api/v1/audit").status()).isIn(403, 404);
    assertThat(ws.owner().get("/api/v1/access/temporary").body()).isEmpty();

    // a denied request gives nothing; a direct grant can be revoked; guests can't hold roles
    var second = kofi.post("/api/v1/access/requests", Map.of("roleKey", "manager", "days", 1, "reason", "Need to see reports")).text("id");
    assertThat(ws.owner().post("/api/v1/access/requests/" + second + "/decision", Map.of("approve", false, "note", "Not now")).body().path("status").asString()).isEqualTo("denied");
    var grant = ws.owner().post("/api/v1/access/temporary", Map.of("membershipId", kofiId, "roleKey", "admin", "days", 2));
    assertThat(grant.status()).isEqualTo(201);
    assertThat(zed.post("/api/v1/access/temporary", Map.of("membershipId", kofiId, "roleKey", "admin", "days", 2)).status()).isEqualTo(403);
    assertThat(ws.owner().delete("/api/v1/access/temporary/" + grant.text("id")).status()).isEqualTo(204);
    assertThat(kofi.get("/api/v1/audit").status()).isIn(403, 404);
  }

  @Test
  void anApproverCannotHandOutMorePowerThanTheyHave() {
    var ws = signUp("cr-climb");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    // Kofi can manage roles but nothing else
    ws.owner().post("/api/v1/access/roles", Map.of("name", "Role keeper", "permissions", List.of("roles.manage", "members.view")));
    ws.owner().put("/api/v1/members/" + membershipOf(kofi) + "/role", Map.of("role", "custom-role-keeper"));
    var id = zed.post("/api/v1/access/requests", Map.of("roleKey", "admin", "days", 1, "reason", "please")).text("id");
    assertThat(kofi.post("/api/v1/access/requests/" + id + "/decision", Map.of("approve", true)).status()).isEqualTo(403);
    assertThat(kofi.post("/api/v1/access/roles", Map.of("name", "Sneaky", "permissions", List.of("org.manage"))).status()).isEqualTo(403);
    assertThat(kofi.post("/api/v1/access/temporary", Map.of("membershipId", membershipOf(zed), "roleKey", "owner", "days", 1)).status()).isEqualTo(403);
  }
}
