package com.companybrain.tenancy;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * The shared address (ADR 0052, step 1): on app.<domain> the company comes from the path,
 * /api/v1/w/<company>/..., and the path is a request, never proof. Anyone who hasn't opened that
 * company as an active member gets exactly the answer for a company that doesn't exist, on every
 * operation in the contract, before any other answer about it (suspended, read-only, moved).
 *
 * Until sign-in moves to the shared address (step 2), these tests sign in on the company's own
 * address and replay the session on app.localhost, which a browser would not do.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class WorkspacePathIT extends IntegrationTest {
  private static final String APP = "app.localhost:3000";
  /** Paths that prove themselves with their own token or signature (ADR 0052 point 3). */
  private static final List<String> MACHINE = List.of("/api/v1/webhooks/", "/api/v1/scim/", "/api/v1/invitations/");

  @Autowired
  TenantDirectory tenants;

  private Workspace a;
  private Workspace b;
  private List<String[]> operations;

  @BeforeAll
  void twoCompanies() {
    a = signUp("wpa");
    b = signUp("wpb");
    assertThat(a.owner().post("/api/v1/departments", Map.of("name", "A only")).status()).isEqualTo(201);
    assertThat(b.owner().post("/api/v1/departments", Map.of("name", "B only")).status()).isEqualTo(201);
    operations = contractOperations();
  }

  /** The same operation, addressed through the shared address's path. */
  private static String w(String slug, String apiPath) {
    return "/api/v1/w/" + slug + apiPath.substring("/api/v1".length());
  }

  /** A fresh session for the owner of {@code ws}, signed in on the company's own address, then used on the shared one. */
  private Browser onApp(Workspace ws) {
    var browser = browser(ws.host());
    assertThat(browser.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password())).status()).isEqualTo(200);
    return browser.on(APP);
  }

  private static String fill(String path) {
    return path.replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
  }

  private static Object bodyFor(String method) {
    return method.equals("GET") || method.equals("DELETE") ? null : Map.of();
  }

  private static String missing() {
    return "nobody-" + UUID.randomUUID().toString().substring(0, 8);
  }

  // --- A member reaches their own company through the path ------------------------------------------

  @Test
  void aMemberReadsAndWritesTheirCompanyThroughThePath() {
    var owner = onApp(a);
    var me = owner.get(w(a.slug(), "/api/v1/auth/me"));
    assertThat(me.status()).isEqualTo(200);
    assertThat(me.body().path("tenant").path("slug").asString()).isEqualTo(a.slug());

    var departments = owner.get(w(a.slug(), "/api/v1/departments"));
    assertThat(departments.status()).isEqualTo(200);
    assertThat(departments.body().toString()).contains("A only").doesNotContain("B only");

    assertThat(owner.post(w(a.slug(), "/api/v1/departments"), Map.of("name", "Made through the path")).status()).isEqualTo(201);
    assertThat(owner.get(w(a.slug(), "/api/v1/departments")).body().toString()).contains("Made through the path");
  }

  @Test
  void theCompanyPathIsOnlyForTheSharedAddress() {
    // On a company's own address the path form isn't a second way in.
    var owner = browser(a.host());
    owner.post("/api/v1/auth/login", Map.of("email", a.email(), "password", a.password()));
    var res = owner.get(w(a.slug(), "/api/v1/departments"));
    assertThat(res.status()).isEqualTo(404);
    // On the shared address without a company, there is no company.
    assertThat(owner.on(APP).get("/api/v1/departments").status()).isIn(401, 403);
  }

  @Test
  void oddlyWrittenCompanyNamesAreNotFound() {
    var owner = onApp(a);
    for (String path : List.of("/api/v1/w/" + a.slug().toUpperCase() + "/departments", "/api/v1/w/" + a.slug() + "%2F/departments",
        "/api/v1/w/" + a.slug() + ";x=1/departments", "/api/v1/w//departments", "/api/v1/w/" + b.slug() + "/../" + a.slug() + "/departments")) {
      assertThat(owner.raw("GET", path, null).status()).as(path).isIn(400, 404);
    }
  }

  // --- Everyone else gets "not found", the same as for no company at all -----------------------------

  @Test
  void aNonMemberGetsNotFoundOnEveryOperationExactlyAsForNoCompany() {
    var stranger = onApp(a); // signed in, active, but only in A
    String nowhere = missing();
    var leaks = new ArrayList<String>();
    for (var op : operations) {
      if (MACHINE.stream().anyMatch(op[1]::startsWith)) continue;
      String path = fill(op[1]);
      var other = stranger.raw(op[0], w(b.slug(), path), bodyFor(op[0]));
      var none = stranger.raw(op[0], w(nowhere, path), bodyFor(op[0]));
      if (other.status() != 404 || !other.text().equals(none.text())) {
        leaks.add(op[0] + " " + op[1] + " -> " + other.status() + " " + other.text());
      }
    }
    assertThat(leaks).as("operations that answered a non-member differently from a missing company").isEmpty();
  }

  @Test
  void someoneSignedOutGetsNotFoundOnEveryOperation() {
    var stranger = browser(APP);
    String nowhere = missing();
    var leaks = new ArrayList<String>();
    for (var op : operations) {
      if (MACHINE.stream().anyMatch(op[1]::startsWith)) continue;
      String path = fill(op[1]);
      var real = stranger.raw(op[0], w(a.slug(), path), bodyFor(op[0]));
      var none = stranger.raw(op[0], w(nowhere, path), bodyFor(op[0]));
      if (real.status() != 404 || !real.text().equals(none.text())) leaks.add(op[0] + " " + op[1] + " -> " + real.status());
    }
    assertThat(leaks).as("operations that answered a signed-out visitor differently from a missing company").isEmpty();
  }

  @Test
  void aPersonInTwoCompaniesStillOnlyReachesTheOneTheirSessionOpened() {
    var both = invite(b, "both@" + a.slug() + ".example.com", "member", null); // a session in B
    invite(a, "both@" + a.slug() + ".example.com", "member", null); // the same person joins A
    both.on(APP);
    assertThat(both.get(w(b.slug(), "/api/v1/departments")).status()).isEqualTo(200);
    var notOpened = both.get(w(a.slug(), "/api/v1/departments"));
    assertThat(notOpened.status()).isEqualTo(404);
    assertThat(notOpened.text("code")).isEqualTo("unknown_tenant");
  }

  @Test
  void aDeactivatedMemberLosesThePathOnTheNextRequest() {
    var person = invite(a, "leaver@" + a.slug() + ".example.com", "member", null).on(APP);
    assertThat(person.get(w(a.slug(), "/api/v1/departments")).status()).isEqualTo(200);
    String membershipId = person.get(w(a.slug(), "/api/v1/auth/me")).body().path("user").path("membershipId").asString();
    assertThat(a.owner().post("/api/v1/members/" + membershipId + "/deactivate", Map.of()).status()).isLessThan(300);
    var res = person.get(w(a.slug(), "/api/v1/departments"));
    assertThat(res.status()).isIn(401, 404);
    assertThat(res.body().toString()).doesNotContain("A only");
  }

  // --- Membership is checked before anything else is said about the company ----------------------------

  @Test
  void aSuspendedOrReadOnlyCompanyIsStillJustNotFoundToStrangers() throws Exception {
    var c = signUp("wpc");
    var cOwner = onApp(c);
    var stranger = onApp(a);
    String expected = stranger.raw("GET", w(missing(), "/api/v1/departments"), null).text();
    try {
      setStatus(c.slug(), "suspended", null);
      assertThat(stranger.raw("GET", w(c.slug(), "/api/v1/departments"), null).text()).isEqualTo(expected);
      assertThat(cOwner.get(w(c.slug(), "/api/v1/departments")).text("code")).isEqualTo("tenant_suspended");

      setStatus(c.slug(), "active", "read_only");
      assertThat(stranger.raw("POST", w(c.slug(), "/api/v1/departments"), Map.of("name", "x")).text()).isEqualTo(expected);
      assertThat(cOwner.post(w(c.slug(), "/api/v1/departments"), Map.of("name", "x")).text("code")).isEqualTo("workspace_read_only");
    } finally {
      setStatus(c.slug(), "active", "full");
    }
  }

  @Test
  void anOldCompanyNameSendsMembersOnButTellsStrangersNothing() throws Exception {
    var d = signUp("wpd");
    var dOwner = onApp(d);
    String renamed = unique("wpe");
    try (var conn = ownerConnection(); var s = conn.prepareStatement("select id from tenants where slug = ?")) {
      s.setString(1, d.slug());
      var rs = s.executeQuery();
      rs.next();
      var id = rs.getObject(1, UUID.class);
      try (var u = conn.prepareStatement("update tenants set slug = ? where id = ?")) {
        u.setString(1, renamed);
        u.setObject(2, id);
        u.executeUpdate();
      }
      try (var u = conn.prepareStatement("insert into platform.old_addresses (slug, workspace_id, expires_at) values (?, ?, now() + interval '90 days')")) {
        u.setString(1, d.slug());
        u.setObject(2, id);
        u.executeUpdate();
      }
    }
    tenants.evict(d.slug());
    var moved = dOwner.get(w(d.slug(), "/api/v1/departments"));
    assertThat(moved.text("code")).isEqualTo("workspace_moved");
    assertThat(moved.text("location")).isEqualTo("/w/" + renamed);

    var stranger = onApp(a);
    assertThat(stranger.raw("GET", w(d.slug(), "/api/v1/departments"), null).text())
        .isEqualTo(stranger.raw("GET", w(missing(), "/api/v1/departments"), null).text());
  }

  // --- Callers that aren't people ---------------------------------------------------------------------

  @Test
  void machineCallersReachTheCompanyByPathAndStillNeedTheirOwnProof() {
    var stranger = browser(APP);
    // No SCIM token: refused by SCIM's own check, not by a membership check.
    assertThat(stranger.raw("GET", w(a.slug(), "/api/v1/scim/v2/Users"), null).status()).isEqualTo(401);
    // No such company: not found, as anywhere else.
    assertThat(stranger.raw("GET", w(missing(), "/api/v1/scim/v2/Users"), null).status()).isEqualTo(404);
  }

  private void setStatus(String slug, String status, String accessMode) throws Exception {
    try (var conn = ownerConnection(); var s = conn.prepareStatement(
        accessMode == null ? "update tenants set status = ? where slug = ?" : "update tenants set status = ?, access_mode = ? where slug = ?")) {
      s.setString(1, status);
      if (accessMode == null) {
        s.setString(2, slug);
      } else {
        s.setString(2, accessMode);
        s.setString(3, slug);
      }
      s.executeUpdate();
    }
    tenants.evict(slug);
  }
}
