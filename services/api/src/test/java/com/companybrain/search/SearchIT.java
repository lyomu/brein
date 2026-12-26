package com.companybrain.search;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

class SearchIT extends IntegrationTest {
  @Autowired SearchRebuild rebuild;

  private static JsonNode results(Browser who, String query) {
    var res = who.get("/api/v1/search?q=" + java.net.URLEncoder.encode(query, java.nio.charset.StandardCharsets.UTF_8));
    assertThat(res.status()).isEqualTo(200);
    return res.body().path("results");
  }

  private static List<String> titles(Browser who, String query) {
    var out = new ArrayList<String>();
    for (var r : results(who, query)) out.add(r.path("type").asString() + ":" + r.path("title").asString());
    return out;
  }

  private static String membershipOf(Workspace ws, String email) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("email").asString().equals(email)) return m.path("membershipId").asString();
    }
    throw new AssertionError("no member " + email);
  }

  @Test
  void findsPeopleTeamsDepartmentsAndPlacesAsYouType() {
    var ws = signUp("searchall");
    var owner = ws.owner();
    String dept = owner.post("/api/v1/departments", Map.of("name", "Engineering")).text("id");
    String team = owner.post("/api/v1/teams", Map.of("name", "Platform", "departmentId", dept)).text("id");
    String place = owner.post("/api/v1/locations", Map.of("name", "Nairobi office", "timezone", "Africa/Nairobi")).text("id");
    String email = "kofi@" + ws.slug() + ".example.com";
    invite(ws, email, "member", null);
    String kofi = membershipOf(ws, email);
    var profile = new java.util.HashMap<String, Object>();
    profile.put("jobTitle", "Backend Engineer");
    profile.put("departmentId", dept);
    profile.put("locationId", place);
    assertThat(owner.put("/api/v1/members/" + kofi + "/profile", profile).status()).isEqualTo(200);
    assertThat(owner.post("/api/v1/teams/" + team + "/members", Map.of("membershipId", kofi)).status()).isIn(200, 204);

    var first = results(owner, "kof").get(0);
    assertThat(first.path("type").asString()).isEqualTo("person");
    assertThat(first.path("title").asString()).isEqualTo("Kofi Mensah");
    assertThat(first.path("subtitle").asString()).isEqualTo("Backend Engineer · Engineering");
    assertThat(first.path("id").asString()).isEqualTo(kofi);
    assertThat(first.path("link").asString()).isEqualTo("/people/" + kofi);

    assertThat(titles(owner, "backend")).containsExactly("person:Kofi Mensah");
    assertThat(titles(owner, "nairobi")).containsExactly("location:Nairobi office", "person:Kofi Mensah");
    var platform = titles(owner, "platf");
    assertThat(platform.getFirst()).isEqualTo("team:Platform");
    assertThat(platform).containsExactlyInAnyOrder("team:Platform", "person:Kofi Mensah", "department:Engineering");
    assertThat(titles(owner, "kofi@" + ws.slug() + ".example.com")).containsExactly("person:Kofi Mensah");
    assertThat(titles(owner, "zzz")).isEmpty();
    assertThat(titles(owner, "  !! ")).isEmpty();

    var teamsOnly = owner.get("/api/v1/search?q=platform&types=team").body().path("results");
    assertThat(teamsOnly.size()).isEqualTo(1);
    assertThat(teamsOnly.get(0).path("link").asString()).isEqualTo("/people/teams/" + team);
  }

  @Test
  void projectsAndTasksCanBeAskedForByType() {
    var owner = signUp("searchwork").owner();
    String project = owner.post("/api/v1/work/projects", Map.of("key", "ROCK", "name", "Rocket launch")).text("id");
    String task = owner.post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", "Fuel the rocket")).text("id");

    var projects = owner.get("/api/v1/search?q=rocket&types=project").body().path("results");
    assertThat(projects.size()).isEqualTo(1);
    assertThat(projects.get(0).path("id").asString()).isEqualTo(project);
    var tasks = owner.get("/api/v1/search?q=rocket&types=task").body().path("results");
    assertThat(tasks.size()).isEqualTo(1);
    assertThat(tasks.get(0).path("id").asString()).isEqualTo(task);
    assertThat(owner.get("/api/v1/search?q=rocket&types=project&types=task").body().path("results").size()).isEqualTo(2);
  }

  @Test
  void guestsFindNothingAndOtherWorkspacesNeverAppear() {
    var a = signUp("searcha");
    var b = signUp("searchb");
    invite(b, "kofi@" + b.slug() + ".example.com", "member", null);
    // Both owners are called Amara Okafor; each sees only their own.
    assertThat(titles(a.owner(), "amara")).containsExactly("person:Amara Okafor");
    assertThat(titles(a.owner(), "kofi")).isEmpty();
    Browser guest = invite(a, "guest@" + a.slug() + ".example.com", "guest", null);
    assertThat(titles(guest, "amara")).isEmpty();
    // Guests are people too: members can find them (the helper names everyone it invites Kofi Mensah).
    assertThat(titles(a.owner(), "kofi")).containsExactly("person:Kofi Mensah");
  }

  @Test
  void deactivatedPeopleDropOutAndReturnWhenReactivated() {
    var ws = signUp("searchdeact");
    String email = "zainab@" + ws.slug() + ".example.com";
    invite(ws, email, "member", null);
    String id = membershipOf(ws, email);
    assertThat(titles(ws.owner(), "kofi")).hasSize(1);
    ws.owner().post("/api/v1/members/" + id + "/deactivate", Map.of());
    assertThat(titles(ws.owner(), "kofi")).isEmpty();
    ws.owner().post("/api/v1/members/" + id + "/reactivate", Map.of());
    assertThat(titles(ws.owner(), "kofi")).hasSize(1);
  }

  @Test
  void renamingSomeoneUpdatesEveryWorkspaceTheyBelongTo() {
    var a = signUp("searchrena");
    var b = signUp("searchrenb");
    String email = "kofi@" + a.slug() + ".example.com";
    Browser kofi = invite(a, email, "member", null);
    invite(b, email, "member", null);
    assertThat(kofi.patch("/api/v1/auth/me", Map.of("name", "Kofi Boateng")).status()).isEqualTo(204);
    assertThat(titles(a.owner(), "boateng")).containsExactly("person:Kofi Boateng");
    assertThat(titles(b.owner(), "boateng")).containsExactly("person:Kofi Boateng");
    assertThat(titles(b.owner(), "mensah")).isEmpty();
  }

  @Test
  void sharedItemsReachOnlyThePeopleTheyAreSharedWith() throws Exception {
    var ws = signUp("searchgrant");
    String dept = ws.owner().post("/api/v1/departments", Map.of("name", "Finance")).text("id");
    String team = ws.owner().post("/api/v1/teams", Map.of("name", "Payroll", "departmentId", dept)).text("id");
    String inEmail = "kofi@" + ws.slug() + ".example.com";
    Browser inTeam = invite(ws, inEmail, "member", null);
    Browser outside = invite(ws, "zainab@" + ws.slug() + ".example.com", "member", null);
    ws.owner().post("/api/v1/teams/" + team + "/members", Map.of("membershipId", membershipOf(ws, inEmail)));

    // A shared item as the wiki will create them: visible through a grant to the Payroll team.
    UUID tenant;
    UUID page = UUID.randomUUID();
    try (var c = ownerConnection()) {
      try (var q = c.prepareStatement("select id from tenants where slug = ?")) {
        q.setString(1, ws.slug());
        var rs = q.executeQuery();
        rs.next();
        tenant = rs.getObject(1, UUID.class);
      }
      try (var ins = c.prepareStatement("""
          insert into search_documents (id, tenant_id, source_type, source_id, title, body, link, access)
          values (?, ?, 'page', ?, 'Salary bands 2027', 'Confidential pay ranges', '/wiki/x', 'grants')""")) {
        ins.setObject(1, UUID.randomUUID());
        ins.setObject(2, tenant);
        ins.setObject(3, page);
        ins.executeUpdate();
      }
      try (var g = c.prepareStatement("""
          insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
          values (?, ?, 'team', ?, 'viewer', 'page', ?)""")) {
        g.setObject(1, UUID.randomUUID());
        g.setObject(2, tenant);
        g.setObject(3, UUID.fromString(team));
        g.setObject(4, page);
        g.executeUpdate();
      }
    }
    assertThat(titles(inTeam, "salary")).containsExactly("page:Salary bands 2027");
    assertThat(titles(outside, "salary")).isEmpty();
    // Owners see everything they manage, but a shared item still needs a grant.
    assertThat(titles(ws.owner(), "confidential")).isEmpty();
  }

  @Test
  void workspacesWithAnOutdatedIndexAreRebuiltOnStartUp() throws Exception {
    var ws = signUp("searchrebuild");
    ws.owner().post("/api/v1/locations", Map.of("name", "Lagos hub"));
    try (var c = ownerConnection(); var s = c.createStatement()) {
      s.executeUpdate("delete from search_documents where tenant_id = (select id from tenants where slug = '" + ws.slug() + "')");
      s.executeUpdate("delete from search_index_state where tenant_id = (select id from tenants where slug = '" + ws.slug() + "')");
    }
    assertThat(titles(ws.owner(), "lagos")).isEmpty();
    rebuild.rebuildOutdated();
    assertThat(titles(ws.owner(), "lagos")).containsExactly("location:Lagos hub");
    assertThat(titles(ws.owner(), "amara")).containsExactly("person:Amara Okafor");
  }
}
