package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;

class MemberAdministrationIT extends IntegrationTest {
  static final String INVITED_PASSWORD = "another long password";

  private String membershipOf(Workspace ws, String email) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("email").asString().equals(email)) return m.path("membershipId").asString();
    }
    throw new AssertionError("no member " + email);
  }

  private java.util.List<String> rolesOf(Workspace ws, String membershipId) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("membershipId").asString().equals(membershipId)) {
        var out = new java.util.ArrayList<String>();
        m.path("roles").forEach(r -> out.add(r.asString()));
        return out;
      }
    }
    throw new AssertionError("no member " + membershipId);
  }

  @Test
  void ownersChangeRolesAndAdminsCannotMakeOwners() {
    var ws = signUp("roles");
    String adminEmail = "admin@" + ws.slug() + ".example.com";
    var admin = invite(ws, adminEmail, "member", "admin");
    String memberEmail = "m@" + ws.slug() + ".example.com";
    invite(ws, memberEmail, "member", null);
    String member = membershipOf(ws, memberEmail);
    String owner = membershipOf(ws, ws.email());

    assertThat(admin.put("/api/v1/members/" + member + "/role", Map.of("role", "manager")).status()).isEqualTo(204);
    assertThat(rolesOf(ws, member)).containsExactly("manager");
    assertThat(admin.put("/api/v1/members/" + member + "/role", Map.of("role", "owner")).status()).isEqualTo(403);
    assertThat(admin.put("/api/v1/members/" + owner + "/role", Map.of("role", "member")).status()).isEqualTo(403);
    assertThat(ws.owner().put("/api/v1/members/" + owner + "/role", Map.of("role", "member")).text("code")).isEqualTo("self");
    assertThat(ws.owner().put("/api/v1/members/" + member + "/role", Map.of("role", "wizard")).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/members/" + member + "/role", Map.of("role", "owner")).status()).isEqualTo(204);
    assertThat(rolesOf(ws, member)).containsExactly("owner");
  }

  @Test
  void plainMembersCannotAdministerAnyone() {
    var ws = signUp("noadmin");
    String aEmail = "a@" + ws.slug() + ".example.com";
    var a = invite(ws, aEmail, "member", null);
    String bEmail = "b@" + ws.slug() + ".example.com";
    invite(ws, bEmail, "member", null);
    String b = membershipOf(ws, bEmail);
    assertThat(a.put("/api/v1/members/" + b + "/role", Map.of("role", "admin")).status()).isEqualTo(403);
    assertThat(a.post("/api/v1/members/" + b + "/deactivate", Map.of()).status()).isEqualTo(403);
  }

  @Test
  void guestsCannotHoldRoles() {
    var ws = signUp("guestrole");
    invite(ws, "visitor@elsewhere.example.com", "guest", null);
    String guest = membershipOf(ws, "visitor@elsewhere.example.com");
    assertThat(ws.owner().put("/api/v1/members/" + guest + "/role", Map.of("role", "admin")).text("code")).isEqualTo("guest");
  }

  @Test
  void deactivatingEndsSessionsAndBlocksSignInUntilReactivated() {
    var ws = signUp("deact");
    String email = "leaver@" + ws.slug() + ".example.com";
    var leaver = invite(ws, email, "member", null);
    String id = membershipOf(ws, email);
    assertThat(leaver.get("/api/v1/auth/me").status()).isEqualTo(200);

    assertThat(ws.owner().post("/api/v1/members/" + id + "/deactivate", Map.of()).status()).isEqualTo(204);
    assertThat(leaver.get("/api/v1/auth/me").status()).isEqualTo(404);
    // The password signs the person in, but the company they were removed from doesn't open (ADR 0052).
    var signIn = browser(ws.host()).post("/api/v1/auth/login", Map.of("email", email, "password", INVITED_PASSWORD));
    assertThat(signIn.status()).isEqualTo(404);

    assertThat(ws.owner().post("/api/v1/members/" + id + "/reactivate", Map.of()).status()).isEqualTo(204);
    assertThat(browser(ws.host()).post("/api/v1/auth/login", Map.of("email", email, "password", INVITED_PASSWORD)).status())
        .isEqualTo(200);
  }

  @Test
  void onlyOwnersDeactivateOwnersAndNobodyDeactivatesThemselves() {
    var ws = signUp("deactowner");
    String adminEmail = "admin@" + ws.slug() + ".example.com";
    var admin = invite(ws, adminEmail, "member", "admin");
    String owner = membershipOf(ws, ws.email());
    assertThat(admin.post("/api/v1/members/" + owner + "/deactivate", Map.of()).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/members/" + owner + "/deactivate", Map.of()).text("code")).isEqualTo("self");
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
  }
}
