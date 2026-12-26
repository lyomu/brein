package com.companybrain.organisation;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class PeopleAndPlacesIT extends IntegrationTest {

  private String membershipOf(Workspace ws, String email) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("email").asString().equals(email)) return m.path("membershipId").asString();
    }
    throw new AssertionError("no member " + email);
  }

  private Map<String, Object> memberRow(Workspace ws, String membershipId) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("membershipId").asString().equals(membershipId)) {
        var out = new HashMap<String, Object>();
        m.properties().forEach(e -> out.put(e.getKey(), e.getValue().isNull() ? null : e.getValue().toString().replace("\"", "")));
        return out;
      }
    }
    throw new AssertionError("no member " + membershipId);
  }

  private static Map<String, Object> profile(String jobTitle, String departmentId, String managerId, String locationId) {
    var body = new HashMap<String, Object>();
    body.put("jobTitle", jobTitle);
    body.put("departmentId", departmentId);
    body.put("managerId", managerId);
    body.put("locationId", locationId);
    return body;
  }

  private String createLocation(Workspace ws, String name) {
    var res = ws.owner().post("/api/v1/locations", Map.of("name", name, "timezone", "Africa/Nairobi"));
    assertThat(res.status()).isEqualTo(201);
    return res.text("id");
  }

  @Test
  void peopleEditTheirOwnTitleAndLocationButNotTheirManagerOrOthers() {
    var ws = signUp("selfedit");
    String place = createLocation(ws, "Nairobi office");
    String email = "zainab@" + ws.slug() + ".example.com";
    Browser me = invite(ws, email, "member", null);
    String mine = membershipOf(ws, email);
    String owner = membershipOf(ws, ws.email());

    assertThat(me.put("/api/v1/members/" + mine + "/profile", profile("Designer", null, null, place)).status()).isEqualTo(200);
    assertThat(memberRow(ws, mine)).containsEntry("jobTitle", "Designer").containsEntry("locationId", place);
    assertThat(me.put("/api/v1/members/" + mine + "/profile", profile("Designer", null, owner, place)).status()).isEqualTo(403);
    assertThat(me.put("/api/v1/members/" + owner + "/profile", profile("Hacked", null, null, null)).status()).isEqualTo(403);
  }

  @Test
  void reportingLinesRefuseLoopsAndOutsiders() {
    var ws = signUp("lines");
    var other = signUp("outside");
    String a = membershipOf(ws, ws.email());
    String bEmail = "b@" + ws.slug() + ".example.com";
    invite(ws, bEmail, "member", null);
    String b = membershipOf(ws, bEmail);
    String cEmail = "c@" + ws.slug() + ".example.com";
    invite(ws, cEmail, "member", null);
    String c = membershipOf(ws, cEmail);

    // a manages b, b manages c.
    assertThat(ws.owner().put("/api/v1/members/" + b + "/profile", profile(null, null, a, null)).status()).isEqualTo(200);
    assertThat(ws.owner().put("/api/v1/members/" + c + "/profile", profile(null, null, b, null)).status()).isEqualTo(200);
    assertThat(memberRow(ws, c)).containsEntry("managerId", b);
    // c can't become a's manager: that closes the loop.
    var loop = ws.owner().put("/api/v1/members/" + a + "/profile", profile(null, null, c, null));
    assertThat(loop.status()).isEqualTo(400);
    assertThat(loop.text("code")).isEqualTo("reporting_loop");
    assertThat(ws.owner().put("/api/v1/members/" + a + "/profile", profile(null, null, a, null)).text("code"))
        .isEqualTo("reporting_loop");
    // Someone from another workspace can't be a manager here.
    String stranger = membershipOf(other, other.email());
    assertThat(ws.owner().put("/api/v1/members/" + b + "/profile", profile(null, null, stranger, null)).status()).isEqualTo(404);
  }

  @Test
  void locationsAreManagedByAdminsAndDeletingOneKeepsTheProfiles() {
    var ws = signUp("places");
    String email = "m@" + ws.slug() + ".example.com";
    Browser member = invite(ws, email, "member", null);
    assertThat(member.post("/api/v1/locations", Map.of("name", "Lagos")).status()).isEqualTo(403);
    String lagos = createLocation(ws, "Lagos");
    assertThat(ws.owner().post("/api/v1/locations", Map.of("name", "lagos")).status()).isEqualTo(409);
    assertThat(ws.owner().post("/api/v1/locations", Map.of("name", "Mars", "timezone", "Mars/Olympus")).status()).isEqualTo(400);
    String mine = membershipOf(ws, email);
    member.put("/api/v1/members/" + mine + "/profile", profile("Engineer", null, null, lagos));
    assertThat(ws.owner().get("/api/v1/locations").body().get(0).path("members").asInt()).isEqualTo(1);
    // Editing: admins only, the same name and time zone rules, and the people based there keep it.
    assertThat(member.put("/api/v1/locations/" + lagos, Map.of("name", "Lagos HQ")).status()).isEqualTo(403);
    String abuja = createLocation(ws, "Abuja");
    assertThat(ws.owner().put("/api/v1/locations/" + lagos, Map.of("name", "abuja")).status()).isEqualTo(409);
    assertThat(ws.owner().put("/api/v1/locations/" + lagos, Map.of("name", "Lagos HQ", "timezone", "Mars/Olympus")).status()).isEqualTo(400);
    var edited = ws.owner().put("/api/v1/locations/" + lagos, Map.of("name", "Lagos HQ", "timezone", "Africa/Lagos"));
    assertThat(edited.status()).isEqualTo(200);
    assertThat(edited.text("name")).isEqualTo("Lagos HQ");
    assertThat(edited.body().path("members").asInt()).isEqualTo(1);
    assertThat(memberRow(ws, mine)).containsEntry("locationId", lagos);
    assertThat(ws.owner().put("/api/v1/locations/" + java.util.UUID.randomUUID(), Map.of("name", "Nowhere")).status()).isEqualTo(404);
    assertThat(abuja).isNotNull();
    assertThat(ws.owner().delete("/api/v1/locations/" + lagos).status()).isEqualTo(204);
    assertThat(memberRow(ws, mine)).containsEntry("jobTitle", "Engineer").containsEntry("locationId", null);
  }

  @Test
  void renamingYourselfShowsEverywhere() {
    var ws = signUp("rename");
    assertThat(ws.owner().patch("/api/v1/auth/me", Map.of("name", "Sipho Ndlovu")).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("user").path("name").asString()).isEqualTo("Sipho Ndlovu");
  }
}
