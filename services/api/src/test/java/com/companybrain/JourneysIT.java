package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * The cross-journey walks from docs/spec/03-user-journeys.md, run against the whole system
 * (release gate "critical user journeys", p6-07). They are API-level: the web screens have their
 * own tests, and nothing here replaces trying the product in a browser.
 */
class JourneysIT extends IntegrationTest {
  private static String membershipOf(Workspace ws, String email) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("email").asString().equals(email)) return m.path("membershipId").asString();
    }
    throw new AssertionError("no member " + email);
  }

  @Test
  void isolationWalkTwoWorkspacesWithTheSameNamesNeverMeet() {
    var a = signUp("walk-a");
    var b = signUp("walk-b");
    a.owner().post("/api/v1/wiki/pages", Map.of("title", "Quarterly plan"));
    b.owner().post("/api/v1/wiki/pages", Map.of("title", "Quarterly plan"));
    a.owner().post("/api/v1/departments", Map.of("name", "Operations"));
    // Same title in both; each owner sees exactly their own, in search and in the lists.
    assertThat(a.owner().get("/api/v1/search?q=Quarterly").body().toString()).contains("Quarterly plan");
    assertThat(a.owner().get("/api/v1/search?q=Quarterly").body().path("results")).hasSize(1);
    assertThat(b.owner().get("/api/v1/departments").body().toString()).doesNotContain("Operations");
    assertThat(b.owner().get("/api/v1/members").body()).hasSize(1);
  }

  @Test
  void privatePageWalkASecretNeverShowsUpEvenByItsTitle() {
    var ws = signUp("walk-private");
    var kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String owner = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    String page = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Redundancy shortlist")).text("id");
    var shared = ws.owner().put("/api/v1/wiki/pages/" + page + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", owner, "relation", "owner")), "includeSubpages", true));
    assertThat(shared.status()).isEqualTo(200);

    assertThat(kofi.get("/api/v1/wiki/pages/" + page).status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/wiki/pages").body().toString()).doesNotContain("Redundancy");
    assertThat(kofi.get("/api/v1/search?q=Redundancy").body().path("results")).isEmpty();
    assertThat(kofi.get("/api/v1/search?q=shortlist").body().path("results")).isEmpty();
    // The owner still finds it
    assertThat(ws.owner().get("/api/v1/search?q=Redundancy").body().path("results").toString()).contains("Redundancy shortlist");
  }

  @Test
  void leaverWalkADeactivatedPersonsNextRequestFails() {
    var ws = signUp("walk-leaver");
    String email = "kofi@" + ws.slug() + ".example.com";
    var kofi = invite(ws, email, "member", null);
    assertThat(kofi.get("/api/v1/members").status()).isEqualTo(200);
    assertThat(ws.owner().post("/api/v1/members/" + membershipOf(ws, email) + "/deactivate", Map.of()).status()).isIn(200, 204);
    // No longer a member: the company answers as one that doesn't exist (ADR 0052).
    assertThat(kofi.get("/api/v1/members").status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/work/projects").status()).isEqualTo(404);
    // And the company stays shut, not just the old session: the password still signs the person in, but the company
    // they left answers as one that doesn't exist (ADR 0052).
    var again = browser(ws.host()).post("/api/v1/auth/login", Map.of("email", email, "password", "another long password"));
    assertThat(again.status()).isEqualTo(404);
  }

  @Test
  void aTenantOwnerCanNeverReadTenantContentAsAPlatformAdminWould() {
    // The platform console has no route into workspace content: its endpoints refuse a workspace session
    // and tenant endpoints refuse a platform session (the latter is covered in PlatformAdminIT).
    var ws = signUp("walk-platform");
    assertThat(ws.owner().get("/api/v1/platform/tenants").status()).isIn(401, 403);
    assertThat(ws.owner().get("/api/v1/platform/operations").status()).isIn(401, 403);
  }
}
