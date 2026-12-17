package com.companybrain.organisation;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;

class OrgStructureIT extends IntegrationTest {

  @Test
  void ownerBuildsDepartmentsAndTeams() {
    var ws = signUp("org");
    var eng = ws.owner().post("/api/v1/departments", Map.of("name", "Engineering"));
    assertThat(eng.status()).isEqualTo(201);
    var platform = ws.owner().post("/api/v1/departments", Map.of("name", "Platform", "parentId", eng.text("id")));
    assertThat(platform.status()).isEqualTo(201);
    var team = ws.owner().post("/api/v1/teams", Map.of("name", "Core API", "departmentId", platform.text("id")));
    assertThat(team.status()).isEqualTo(201);

    var me = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    assertThat(ws.owner().post("/api/v1/teams/" + team.text("id") + "/members", Map.of("membershipId", me)).status())
        .isIn(200, 201, 204);

    assertThat(ws.owner().get("/api/v1/departments").body().size()).isEqualTo(2);
    assertThat(ws.owner().get("/api/v1/teams").body().toString()).contains("Core API", me);
  }

  @Test
  void membersCantChangeTheStructure() {
    var ws = signUp("orgperm");
    var member = invite(ws, "m@" + ws.slug() + ".example.com", "member", null);
    assertThat(member.post("/api/v1/departments", Map.of("name", "Shadow IT")).status()).isEqualTo(403);
    assertThat(member.get("/api/v1/departments").status()).isEqualTo(200);
  }

  @Test
  void aManagerRoleGrantedOnADepartmentCarriesToItsChildrenOnly() throws Exception {
    var ws = signUp("scoped");
    var eng = ws.owner().post("/api/v1/departments", Map.of("name", "Engineering")).text("id");
    var sales = ws.owner().post("/api/v1/departments", Map.of("name", "Sales")).text("id");
    var person = invite(ws, "lead@" + ws.slug() + ".example.com", "guest", null);
    String membershipId = person.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    // Grant "manager" at the Engineering department directly in the database (no admin UI yet).
    try (var c = ownerConnection(); var s = c.prepareStatement("""
        insert into role_assignments (id, tenant_id, role_id, principal_type, principal_id, scope_type, scope_id)
        select gen_random_uuid(), r.tenant_id, r.id, 'membership', ?::uuid, 'department', ?::uuid
        from roles r join tenants t on t.id = r.tenant_id where t.slug = ? and r.key = 'manager'""")) {
      s.setString(1, membershipId);
      s.setString(2, eng);
      s.setString(3, ws.slug());
      assertThat(s.executeUpdate()).isEqualTo(1);
    }
    assertThat(person.post("/api/v1/departments", Map.of("name", "Platform", "parentId", eng)).status()).isEqualTo(201);
    assertThat(person.post("/api/v1/departments", Map.of("name", "Field", "parentId", sales)).status()).isEqualTo(403);
    assertThat(person.post("/api/v1/departments", Map.of("name", "Top level")).status()).isEqualTo(403);
  }
}
