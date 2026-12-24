package com.companybrain.work;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Portfolios, project templates, risks and status reports (ADR 0036). */
class PortfoliosIT extends IntegrationTest {
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static String project(Browser who, String key) {
    return who.post("/api/v1/work/projects", Map.of("key", key, "name", "Project " + key)).text("id");
  }

  private static void makePrivate(Browser owner, String projectId) {
    owner.put("/api/v1/work/projects/" + projectId + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(owner), "relation", "owner"))));
  }

  @Test
  void portfolioRollUpOnlyCountsProjectsTheReaderCanSee() {
    var ws = signUp("pf-roll");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String open = project(ws.owner(), "OPN");
    String hidden = project(ws.owner(), "HID");
    makePrivate(ws.owner(), hidden);
    ws.owner().post("/api/v1/work/projects/" + open + "/tasks", Map.of("title", "One"));
    String pf = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Launch")).body().path("portfolio").path("id").asString();
    assertThat(ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Launch")).status()).isEqualTo(409);
    ws.owner().post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", open));
    var addHidden = ws.owner().post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", hidden));
    assertThat(addHidden.status()).as(addHidden.toString()).isEqualTo(200);
    var detail = addHidden.body();
    assertThat(detail.path("projects")).hasSize(2);
    var seen = kofi.get("/api/v1/work/portfolios/" + pf).body();
    assertThat(seen.path("projects")).hasSize(1);
    assertThat(seen.path("projects").get(0).path("key").asString()).isEqualTo("OPN");
    assertThat(seen.path("portfolio").path("hiddenProjects").asInt()).isEqualTo(1);
    // a member can't change someone else's portfolio, nor pull a project they can't edit into it
    assertThat(kofi.post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", open)).status()).isEqualTo(403);
    assertThat(kofi.delete("/api/v1/work/portfolios/" + pf).status()).isEqualTo(403);
    assertThat(ws.owner().delete("/api/v1/work/portfolios/" + pf + "/projects/" + hidden).body().path("projects")).hasSize(1);
    assertThat(ws.owner().delete("/api/v1/work/portfolios/" + pf).status()).isEqualTo(204);
  }

  @Test
  void aTemplateRebuildsTheShapeOfAProject() {
    var ws = signUp("pf-tpl");
    String p = project(ws.owner(), "SRC");
    ws.owner().post("/api/v1/work/projects/" + p + "/milestones", Map.of("name", "Beta", "dueDate", "2026-06-10"));
    String parent = ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Plan", "labels", List.of("core"))).text("id");
    ws.owner().post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Sub step", "parentId", parent));
    var saved = ws.owner().post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Standard launch"));
    assertThat(saved.status()).isEqualTo(201);
    assertThat(saved.body().path("taskCount").asInt()).isEqualTo(2);
    assertThat(saved.body().path("milestoneCount").asInt()).isEqualTo(1);
    String tpl = saved.text("id");
    var made = ws.owner().post("/api/v1/work/project-templates/" + tpl + "/projects", Map.of("key", "NEW", "name", "Second launch", "startDate", "2026-09-01"));
    assertThat(made.status()).isEqualTo(201);
    String np = made.text("id");
    assertThat(ws.owner().get("/api/v1/work/projects/" + np + "/milestones").body()).hasSize(1);
    assertThat(ws.owner().get("/api/v1/work/projects/" + np + "/tasks").body().toString()).contains("Sub step");
    assertThat(ws.owner().get("/api/v1/work/project-templates").body()).hasSize(1);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Standard launch")).status()).isEqualTo(409);
  }

  @Test
  void savingATemplateNeedsEditRightsOnTheProject() {
    var ws = signUp("pf-tplacl");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "ACL");
    makePrivate(ws.owner(), p);
    assertThat(kofi.post("/api/v1/work/projects/" + p + "/save-as-template", Map.of("name", "Nope")).status()).isEqualTo(404);
    String shared = project(ws.owner(), "VWR");
    ws.owner().put("/api/v1/work/projects/" + shared + "/sharing", Map.of("workspaceAccess", "viewer",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    assertThat(kofi.post("/api/v1/work/projects/" + shared + "/save-as-template", Map.of("name", "Nope")).status()).isEqualTo(403);
  }

  @Test
  void risksAndStatusReportsFollowProjectAccess() {
    var ws = signUp("pf-risk");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String p = project(ws.owner(), "RSK");
    ws.owner().put("/api/v1/work/projects/" + p + "/sharing", Map.of("workspaceAccess", "viewer",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", membershipOf(ws.owner()), "relation", "owner"))));
    var risk = ws.owner().post("/api/v1/work/projects/" + p + "/risks", Map.of("title", "Vendor delay", "likelihood", 3, "impact", 2));
    assertThat(risk.status()).isEqualTo(201);
    assertThat(risk.body().path("score").asInt()).isEqualTo(6);
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/risks", Map.of("title", "Bad", "likelihood", 4, "impact", 1)).status()).isEqualTo(400);
    assertThat(kofi.get("/api/v1/work/projects/" + p + "/risks").body()).hasSize(1);
    assertThat(kofi.post("/api/v1/work/projects/" + p + "/risks", Map.of("title", "x", "likelihood", 1, "impact", 1)).status()).isEqualTo(403);
    String id = risk.text("id");
    assertThat(kofi.patch("/api/v1/work/risks/" + id, Map.of("status", "closed")).status()).isEqualTo(403);
    assertThat(ws.owner().patch("/api/v1/work/risks/" + id, Map.of("status", "mitigating")).body().path("status").asString()).isEqualTo("mitigating");
    assertThat(ws.owner().post("/api/v1/work/projects/" + p + "/status-reports", Map.of("health", "fine", "summary", "x")).status()).isEqualTo(400);
    assertThat(kofi.post("/api/v1/work/projects/" + p + "/status-reports", Map.of("health", "on_track", "summary", "x")).status()).isEqualTo(403);
    var rep = ws.owner().post("/api/v1/work/projects/" + p + "/status-reports", Map.of("health", "at_risk", "summary", "Vendor is late"));
    assertThat(rep.status()).isEqualTo(201);
    assertThat(kofi.get("/api/v1/work/projects/" + p + "/status-reports").body()).hasSize(1);
    // the latest report's health shows in a portfolio
    String pf = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Health")).body().path("portfolio").path("id").asString();
    var detail = ws.owner().post("/api/v1/work/portfolios/" + pf + "/projects", Map.of("projectId", p)).body();
    assertThat(detail.path("projects").get(0).path("health").asString()).isEqualTo("at_risk");
    assertThat(detail.path("projects").get(0).path("openRisks").asInt()).isEqualTo(1);
    // a private project's risks are hidden from an outsider
    String secret = project(ws.owner(), "PRV");
    makePrivate(ws.owner(), secret);
    assertThat(kofi.get("/api/v1/work/projects/" + secret + "/risks").status()).isEqualTo(404);
    assertThat(kofi.get("/api/v1/work/projects/" + secret + "/status-reports").status()).isEqualTo(404);
  }

  @Test
  void aGuestCannotUsePortfolios() {
    var ws = signUp("pf-guest");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(guest.get("/api/v1/work/portfolios").status()).isEqualTo(403);
    assertThat(guest.get("/api/v1/work/project-templates").status()).isEqualTo(403);
  }

  @Test
  void aPortfolioIsSetUpWithItsOwnerAndProjectsAtOnce() {
    var ws = signUp("pf-setup");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String a = project(ws.owner(), "AAA");
    String hidden = project(ws.owner(), "HDN");
    makePrivate(ws.owner(), hidden);
    var made = ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Priorities", "ownerId", membershipOf(kofi), "projectIds", List.of(a)));
    assertThat(made.status()).as(made.toString()).isEqualTo(201);
    assertThat(made.body().path("projects")).hasSize(1);
    String pf = made.body().path("portfolio").path("id").asString();
    // the new owner runs it, keeps its name, and can't take a name that is in use
    assertThat(kofi.patch("/api/v1/work/portfolios/" + pf, Map.of("name", "Priorities", "description", "What matters")).status()).isEqualTo(200);
    ws.owner().post("/api/v1/work/portfolios", Map.of("name", "Other"));
    assertThat(kofi.patch("/api/v1/work/portfolios/" + pf, Map.of("name", "Other")).status()).isEqualTo(409);
    assertThat(kofi.patch("/api/v1/work/portfolios/" + pf, Map.of("ownerId", java.util.UUID.randomUUID())).status()).isEqualTo(404);
    // a project they can't open leaves nothing behind
    assertThat(kofi.post("/api/v1/work/portfolios", Map.of("name", "Sneaky", "projectIds", List.of(hidden))).status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/work/portfolios").body().toString()).doesNotContain("Sneaky");
  }
}
