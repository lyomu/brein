package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;

class InvitationIT extends IntegrationTest {

  @Test
  void invitedMemberJoinsWithTheMemberRole() {
    var ws = signUp("inv");
    var person = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var me = person.get("/api/v1/auth/me");
    assertThat(me.status()).isEqualTo(200);
    assertThat(me.body().path("roles").toString()).contains("member").doesNotContain("owner");
    assertThat(me.body().path("permissions").toString()).contains("members.view").doesNotContain("members.invite");
    // Members see the directory but can't invite.
    assertThat(person.get("/api/v1/members").body().size()).isEqualTo(2);
    assertThat(person.post("/api/v1/invitations", Map.of("email", "z@example.com")).status()).isEqualTo(403);
  }

  @Test
  void guestsGetNoRoleAndCantSeeTheDirectory() {
    var ws = signUp("guest");
    var guest = invite(ws, "guest@elsewhere.example.com", "guest", null);
    var me = guest.get("/api/v1/auth/me");
    assertThat(me.body().path("roles").size()).isZero();
    assertThat(me.body().path("user").path("kind").asString()).isEqualTo("guest");
    assertThat(guest.get("/api/v1/members").status()).isEqualTo(403);
  }

  @Test
  void invitationLinksWorkOnceAndOnlyInTheirWorkspace() {
    var ws = signUp("links");
    var other = signUp("elsewhere");
    var created = ws.owner().post("/api/v1/invitations", Map.of("email", "once@example.com"));
    String token = created.text("link").replaceAll(".*/invite/", "");
    // Another workspace's host can't even see it (row-level security scopes the lookup).
    assertThat(browser(other.host()).get("/api/v1/invitations/" + token + "/preview").status()).isEqualTo(404);
    var preview = browser(ws.host()).get("/api/v1/invitations/" + token + "/preview");
    assertThat(preview.status()).isEqualTo(200);
    assertThat(preview.text("email")).isEqualTo("once@example.com");
    var accept = Map.of("name", "Priya Raman", "password", "a very long password");
    assertThat(browser(ws.host()).post("/api/v1/invitations/" + token + "/accept", accept).status()).isEqualTo(200);
    assertThat(browser(ws.host()).post("/api/v1/invitations/" + token + "/accept", accept).status()).isEqualTo(404);
  }

  @Test
  void revokedInvitationsCantBeAccepted() {
    var ws = signUp("revoke");
    var created = ws.owner().post("/api/v1/invitations", Map.of("email", "late@example.com"));
    String id = created.body().path("invitation").path("id").asString();
    String token = created.text("link").replaceAll(".*/invite/", "");
    assertThat(ws.owner().delete("/api/v1/invitations/" + id).status()).isEqualTo(204);
    assertThat(browser(ws.host()).post("/api/v1/invitations/" + token + "/accept",
        Map.of("name", "Late", "password", "a very long password")).status()).isEqualTo(404);
  }

  @Test
  void anExistingAccountJoinsASecondWorkspaceWithItsOwnPassword() {
    var first = signUp("first");
    var second = signUp("second");
    var created = second.owner().post("/api/v1/invitations", Map.of("email", first.email()));
    String token = created.text("link").replaceAll(".*/invite/", "");
    var b = browser(second.host());
    assertThat(b.get("/api/v1/invitations/" + token + "/preview").body().path("existingAccount").asBoolean()).isTrue();
    assertThat(b.post("/api/v1/invitations/" + token + "/accept", Map.of("password", "not their password")).status())
        .isEqualTo(401);
    assertThat(b.post("/api/v1/invitations/" + token + "/accept", Map.of("password", first.password())).status())
        .isEqualTo(200);
    var me = b.get("/api/v1/auth/me");
    assertThat(me.body().path("workspaces").size()).isEqualTo(2);

    var switched = b.post("/api/v1/auth/switch", Map.of("slug", first.slug()));
    assertThat(switched.text("url")).startsWith("http://app.localhost:3000/signin?handoff=").endsWith("&next=%2Fw%2F" + first.slug());
  }

  @Test
  void jobDetailsChosenOnInvitingAreAppliedOnJoining() {
    var ws = signUp("jobs");
    var dept = ws.owner().post("/api/v1/departments", Map.of("name", "Sales")).text("id");
    var team = ws.owner().post("/api/v1/teams", Map.of("name", "Field", "departmentId", dept)).text("id");
    var boss = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    var job = Map.of("jobTitle", " Account manager ", "departmentId", dept, "teamId", team, "managerId", boss);
    var created = ws.owner().post("/api/v1/invitations", Map.of("email", "seller@example.com", "job", job));
    assertThat(created.status()).isEqualTo(201);
    assertThat(ws.owner().get("/api/v1/invitations").body().path(0).path("jobTitle").asString()).isEqualTo("Account manager");
    String token = created.text("link").replaceAll(".*/invite/", "");
    assertThat(browser(ws.host()).post("/api/v1/invitations/" + token + "/accept", Map.of("name", "Sam Seller", "password", "a very long password")).status())
        .isEqualTo(200);
    tools.jackson.databind.JsonNode joined = null;
    for (var m : ws.owner().get("/api/v1/members").body()) if (m.path("email").asString().equals("seller@example.com")) joined = m;
    assertThat(joined).isNotNull();
    assertThat(joined.path("jobTitle").asString()).isEqualTo("Account manager");
    assertThat(joined.path("departmentId").asString()).isEqualTo(dept);
    assertThat(joined.path("managerId").asString()).isEqualTo(boss);
    assertThat(ws.owner().get("/api/v1/teams").body().toString()).contains(joined.path("membershipId").asString());

    // Another workspace's department is not a department here, and guests have no job.
    var other = signUp("jobs2");
    assertThat(other.owner().post("/api/v1/invitations", Map.of("email", "x@example.com", "job", Map.of("departmentId", dept))).status()).isEqualTo(404);
    assertThat(ws.owner().post("/api/v1/invitations", Map.of("email", "g@example.com", "kind", "guest", "job", Map.of("jobTitle", "Adviser"))).status())
        .isEqualTo(400);
  }

  @Test
  void resendingReplacesTheLinkAndKeepsTheRest() {
    var ws = signUp("resend");
    var first = ws.owner().post("/api/v1/invitations", Map.of("email", "again@example.com", "role", "manager", "job", Map.of("jobTitle", "Lead")));
    String oldToken = first.text("link").replaceAll(".*/invite/", "");
    var again = ws.owner().post("/api/v1/invitations/" + first.body().path("invitation").path("id").asString() + "/resend", Map.of());
    assertThat(again.status()).isEqualTo(200);
    assertThat(again.body().path("invitation").path("roleKey").asString()).isEqualTo("manager");
    assertThat(again.body().path("invitation").path("jobTitle").asString()).isEqualTo("Lead");
    assertThat(browser(ws.host()).get("/api/v1/invitations/" + oldToken + "/preview").status()).isEqualTo(404);
    assertThat(browser(ws.host()).get("/api/v1/invitations/" + again.text("link").replaceAll(".*/invite/", "") + "/preview").status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/invitations").body().size()).isEqualTo(1);
    var member = invite(ws, "plain@example.com", "member", null);
    assertThat(member.post("/api/v1/invitations/" + again.body().path("invitation").path("id").asString() + "/resend", Map.of()).status()).isEqualTo(403);
  }

  @Test
  void auditTrailRecordsTheInvitation() {
    var ws = signUp("audit");
    invite(ws, "trail@example.com", "member", "manager");
    var entries = ws.owner().get("/api/v1/audit");
    assertThat(entries.status()).isEqualTo(200);
    assertThat(entries.body().toString()).contains("tenant.created", "invitation.created", "invitation.accepted");
  }
}
