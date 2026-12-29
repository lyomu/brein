package com.companybrain.supportaccess;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.verify;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * ADR 0041, stage 5: support access. Without a grant staff get nothing; during a session only the listed reads work, every change is
 * refused, private things stay hidden, every read is logged, and a revoked or expired session fails on its next request.
 */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=support-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false",
    "cb.platform.limit-warnings=false",
    "cb.platform.staff-alerts=false",
    "cb.platform.mail-guard=false",
    "cb.support.poll-millis=3600000"})
class SupportAccessIT extends IntegrationTest {
  private static final String WHY = "The customer reported a missing task";
  private static final String OWNER = "support-owner@companybrain.test";

  /** Open to anyone (signing in, webhooks, the console's own paths), so not workspace content a support session could be refused. */
  private static final List<String> PUBLIC_PREFIXES = List.of("/api/v1/webhooks/", "/api/v1/public/", "/api/v1/scim/", "/api/v1/invitations/",
      "/api/v1/platform/", "/api/v1/auth/sso/", "/api/v1/auth/password/", "/api/v1/auth/subdomains/");
  private static final Set<String> PUBLIC = Set.of("/api/v1/auth/csrf", "/api/v1/auth/me", "/api/v1/auth/signup", "/api/v1/auth/login",
      "/api/v1/auth/handoff", "/api/v1/auth/logout", "/api/v1/export-links/open", "/api/v1/support/enter", "/api/v1/support/leave",
      // About the person on the shared address (ADR 0052), never a company: a support session is "not signed in" there.
      "/api/v1/auth/account");

  @MockitoBean Mailer mailer;
  @Autowired SupportSessions sessions;
  @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

  private Browser platform() {
    var b = browser("admin.localhost:3000");
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", OWNER, "password", "a long platform password")).text("next")).isEqualTo("done");
    return b;
  }

  private static String idOf(Workspace ws) {
    return ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString();
  }

  private String one(String query, Object... params) throws SQLException {
    try (var c = ownerConnection(); var st = c.prepareStatement(query)) {
      for (int i = 0; i < params.length; i++) st.setObject(i + 1, params[i]);
      try (var rs = st.executeQuery()) {
        return rs.next() ? rs.getString(1) : null;
      }
    }
  }

  private void sql(String statement, Object... params) throws SQLException {
    try (var c = ownerConnection(); var st = c.prepareStatement(statement)) {
      for (int i = 0; i < params.length; i++) st.setObject(i + 1, params[i]);
      st.executeUpdate();
    }
  }

  /** Staff ask, the workspace approves these areas, staff start a session and open the link. Returns the support browser. */
  private record Session(Browser browser, String id, String grant) {}

  private Session enter(Workspace ws, Browser staff, List<String> areas) {
    String base = "/api/v1/platform/workspaces/" + idOf(ws) + "/support";
    assertThat(staff.post(base + "/requests", Map.of("reason", WHY)).status()).isEqualTo(204);
    String grant = ws.owner().get("/api/v1/support-access").body().path("grants").get(0).path("id").asString();
    assertThat(ws.owner().post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", areas, "hours", 2)).status()).isEqualTo(204);
    var link = staff.post(base + "/sessions", Map.of("grantId", grant, "reason", WHY));
    assertThat(link.status()).isEqualTo(200);
    String token = link.text("url").replaceAll(".*token=", "");
    var support = browser(ws.host());
    assertThat(support.post("/api/v1/support/enter", Map.of("token", token)).status()).isEqualTo(200);
    return new Session(support, link.text("sessionId"), grant);
  }

  // ---- Without a grant -------------------------------------------------------------------------------

  @Test
  void withoutAGrantStaffGetNothingFromTheWorkspace() {
    var ws = signUp("sa-none");
    var staff = platform();
    String base = "/api/v1/platform/workspaces/" + idOf(ws) + "/support";

    assertThat(staff.post(base + "/sessions", Map.of("grantId", UUID.randomUUID(), "reason", WHY)).status()).isEqualTo(403);
    assertThat(staff.post(base + "/sessions", Map.of("grantId", UUID.randomUUID())).status()).isEqualTo(400); // no reason
    assertThat(staff.post(base + "/permission-check", Map.of("email", ws.email(), "link", "/work/projects", "reason", WHY)).status()).isEqualTo(403);
    assertThat(browser(ws.host()).post("/api/v1/support/enter", Map.of("token", "made-up")).text("code")).isEqualTo("invalid_link");

    // A staff session is the console's alone: on the workspace's address it is nobody, search and AI included.
    var onWorkspace = platform().on(ws.host());
    for (String path : List.of("/api/v1/work/projects", "/api/v1/search?q=plan", "/api/v1/wiki/pages", "/api/v1/auth/me")) {
      assertThat(onWorkspace.get(path).status()).as(path).isEqualTo(404);
    }
    assertThat(onWorkspace.post("/api/v1/assistant/ask", Map.of("question", "What's secret?")).status()).isIn(401, 403);

    // A request alone opens nothing.
    assertThat(staff.post(base + "/requests", Map.of("reason", WHY)).status()).isEqualTo(204);
    assertThat(staff.post(base + "/requests", Map.of("reason", WHY)).text("code")).isEqualTo("already_requested");
    String grant = staff.get(base).body().path("grants").get(0).path("id").asString();
    assertThat(staff.post(base + "/sessions", Map.of("grantId", grant, "reason", WHY)).status()).isEqualTo(403);
    verify(mailer, atLeastOnce()).send(contains(ws.slug()), contains("asking to look"), anyString());

    // Declined stays closed; only owners and admins answer.
    var member = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(member.post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("work"), "hours", 2)).status()).isEqualTo(403);
    assertThat(member.get("/api/v1/support-access").status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("chat"), "hours", 2)).text("code")).isEqualTo("bad_areas");
    assertThat(ws.owner().post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("work"), "hours", 73)).text("code")).isEqualTo("bad_hours");
    assertThat(ws.owner().post("/api/v1/support-access/" + grant + "/decline", null).status()).isEqualTo(204);
    assertThat(staff.post(base + "/sessions", Map.of("grantId", grant, "reason", WHY)).status()).isEqualTo(403);
  }

  // ---- During a session -----------------------------------------------------------------------------

  @Test
  void aSessionReadsOnlyListedThingsTheWorkspaceSharesAndChangesNothing() throws Exception {
    var ws = signUp("sa-read");
    String owner = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
    String shared = ws.owner().post("/api/v1/work/projects", Map.of("key", "SHR", "name", "Shared project")).text("id");
    String hidden = ws.owner().post("/api/v1/work/projects", Map.of("key", "HID", "name", "Hidden project", "workspaceAccess", "none")).text("id");
    String page = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Open page")).text("id");
    String secret = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Secret page")).text("id");
    ws.owner().put("/api/v1/wiki/pages/" + secret + "/sharing", Map.of("workspaceAccess", "none", "includeSubpages", true,
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", owner, "relation", "owner"))));
    String draft = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Draft page", "draft", true)).text("id");
    int memberships = Integer.parseInt(one("select count(*) from memberships where tenant_id = ?", UUID.fromString(idOf(ws))));

    var staff = platform();
    var s = enter(ws, staff, List.of("work"));
    var support = s.browser();

    var me = support.get("/api/v1/auth/me").body();
    assertThat(me.path("user").path("kind").asString()).isEqualTo("support");
    assertThat(me.path("support").path("areas").toString()).contains("work").doesNotContain("settings");
    assertThat(me.path("roles").size()).isZero();

    assertThat(support.get("/api/v1/work/projects").body().toString()).contains("Shared project").doesNotContain("Hidden project");
    assertThat(support.get("/api/v1/work/projects/" + shared).status()).isEqualTo(200);
    assertThat(support.get("/api/v1/work/projects/" + hidden).status()).isEqualTo(404);
    assertThat(support.get("/api/v1/wiki/pages").body().toString()).contains("Open page").doesNotContain("Secret page").doesNotContain("Draft page");
    assertThat(support.get("/api/v1/wiki/pages/" + page).status()).isEqualTo(200);
    assertThat(support.get("/api/v1/wiki/pages/" + secret).status()).isEqualTo(404);
    assertThat(support.get("/api/v1/wiki/pages/" + draft).status()).isEqualTo(404);
    // Settings weren't opened; chat, mail, people, finance and AI never are.
    for (String path : List.of("/api/v1/access/roles", "/api/v1/integrations", "/api/v1/chat/channels", "/api/v1/mail/threads", "/api/v1/people",
        "/api/v1/audit", "/api/v1/search?q=plan", "/api/v1/work/projects/" + shared + "/sharing", "/api/v1/support-access")) {
      assertThat(support.get(path).status()).as(path).isEqualTo(403);
    }
    // Even with an editor's workspace level, support can't change anything.
    assertThat(support.patch("/api/v1/work/projects/" + shared, Map.of("name", "Changed")).status()).isEqualTo(403);
    assertThat(support.post("/api/v1/work/projects", Map.of("key", "NEW", "name", "New")).status()).isEqualTo(403);
    assertThat(support.post("/api/v1/wiki/pages/" + page + "/comments", Map.of("body", "hello")).status()).isEqualTo(403);

    // Staff never become a person in the workspace.
    assertThat(one("select count(*) from memberships where tenant_id = ?", UUID.fromString(idOf(ws)))).isEqualTo(String.valueOf(memberships));
    assertThat(ws.owner().get("/api/v1/people").body().toString()).doesNotContain("Company Brain support");

    // Every page opened is in the workspace's log, the staff log and the session's own list.
    assertThat(ws.owner().get("/api/v1/support-access/sessions/" + s.id() + "/views").body().toString()).contains("/api/v1/work/projects/" + shared);
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("support.viewed").contains("support.started");
    assertThat(staff.get("/api/v1/platform/audit?q=support.viewed").body().toString()).contains("/api/v1/wiki/pages/" + page);
    assertThat(staff.get("/api/v1/platform/workspaces/" + idOf(ws) + "/support/sessions/" + s.id() + "/views").body().toString())
        .contains("/api/v1/work/projects").doesNotContain("Shared project");
  }

  @Test
  void everyEndpointOffTheListAndEveryChangeIsRefusedDuringASession() {
    var ws = signUp("sa-sweep");
    var s = enter(ws, platform(), List.of("work", "settings"));
    Set<String> listed = new java.util.HashSet<>();
    SupportRoutes.reads().values().forEach(listed::addAll);
    var wrong = new ArrayList<String>();
    int refused = 0;
    for (var e : mappings.getHandlerMethods().entrySet()) {
      for (String path : e.getKey().getPatternValues()) {
        if (!path.startsWith("/api/v1/") || PUBLIC.contains(path) || PUBLIC_PREFIXES.stream().anyMatch(path::startsWith)) continue;
        for (var m : e.getKey().getMethodsCondition().getMethods()) {
          String method = m.name();
          String url = path.replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
          var res = s.browser().raw(method, url, method.equals("GET") || method.equals("DELETE") ? null : Map.of());
          boolean open = method.equals("GET") && listed.contains(path);
          // Account calls (signing in, opening a company) aren't the company's: there a support session is nobody, so 401.
          boolean account = com.companybrain.support.Browser.pathFor("x", url, true).equals(url);
          if (open ? res.status() == 403 || res.status() == 401 || res.status() >= 500 : res.status() != 403 && !(account && res.status() == 401)) {
            wrong.add(method + " " + path + " -> " + res.status());
          }
          if (!open) refused++;
        }
      }
    }
    assertThat(wrong).isEmpty();
    assertThat(refused).isGreaterThan(300);
    // The session survived the sweep.
    assertThat(s.browser().get("/api/v1/support/session").status()).isEqualTo(200);
  }

  @Test
  void settingsShowWhetherASecretIsSetButNeverTheSecret() {
    var ws = signUp("sa-settings");
    var s = enter(ws, platform(), List.of("settings"));
    assertThat(s.browser().get("/api/v1/access/roles").status()).isEqualTo(200);
    var sso = s.browser().get("/api/v1/access/sso");
    assertThat(sso.status()).isEqualTo(200);
    assertThat(sso.body().has("clientSecret")).isFalse();
    assertThat(s.browser().get("/api/v1/integrations").status()).isEqualTo(200);
    assertThat(s.browser().get("/api/v1/work/projects").status()).isEqualTo(403);
  }

  // ---- Ending ---------------------------------------------------------------------------------------

  @Test
  void revokingLeavingOrRunningOutEndsTheSessionOnItsNextRequestAndAdminsAreTold() throws Exception {
    var ws = signUp("sa-end");
    var staff = platform();
    clearInvocations(mailer);
    var s = enter(ws, staff, List.of("work"));
    verify(mailer, atLeastOnce()).send(contains(ws.slug()), contains("started a session"), anyString());

    // Revoked by the workspace.
    assertThat(ws.owner().post("/api/v1/support-access/" + s.grant() + "/revoke", null).status()).isEqualTo(204);
    // The request that finds the session over ends it (401); after that the company's support path is shut to it (404).
    assertThat(s.browser().get("/api/v1/work/projects").status()).isEqualTo(401);
    assertThat(s.browser().get("/api/v1/auth/me").status()).isEqualTo(404);
    verify(mailer, atLeastOnce()).send(contains(ws.slug()), contains("has ended"), contains("revoked"));

    // Left by staff: the link can't be used twice, and leaving ends it.
    var again = enter(ws, staff, List.of("work"));
    assertThat(again.browser().post("/api/v1/support/leave", null).status()).isEqualTo(204);
    assertThat(again.browser().get("/api/v1/work/projects").status()).isIn(401, 404);

    // Run out: refused straight away, then closed by the job, which tells the admins.
    var third = enter(ws, staff, List.of("work"));
    sql("update support_sessions set ends_at = now() - interval '1 minute' where id = ?", UUID.fromString(third.id()));
    sql("update support_grants set expires_at = now() - interval '1 minute' where id = ?", UUID.fromString(third.grant()));
    assertThat(third.browser().get("/api/v1/work/projects").status()).isIn(401, 404);
    clearInvocations(mailer);
    sessions.expire();
    assertThat(one("select end_reason from support_sessions where id = ?", UUID.fromString(third.id()))).isEqualTo("expired");
    assertThat(one("select status from support_grants where id = ?", UUID.fromString(third.grant()))).isEqualTo("expired");
    verify(mailer, atLeastOnce()).send(contains(ws.slug()), contains("has ended"), contains("time ran out"));

    var sessionsSeen = ws.owner().get("/api/v1/support-access").body().path("sessions").toString();
    assertThat(sessionsSeen).contains("revoked").contains("left").contains("expired");
  }

  @Test
  void aLinkOnlyOpensTheWorkspaceItWasMadeForAndOnlyOnce() {
    var ws = signUp("sa-link");
    var other = signUp("sa-other");
    var staff = platform();
    String base = "/api/v1/platform/workspaces/" + idOf(ws) + "/support";
    staff.post(base + "/requests", Map.of("reason", WHY));
    String grant = ws.owner().get("/api/v1/support-access").body().path("grants").get(0).path("id").asString();
    ws.owner().post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("work"), "hours", 1));
    String token = staff.post(base + "/sessions", Map.of("grantId", grant, "reason", WHY)).text("url").replaceAll(".*token=", "");
    assertThat(browser(other.host()).post("/api/v1/support/enter", Map.of("token", token)).text("code")).isEqualTo("invalid_link");
    // The wrong address used the link up.
    assertThat(browser(ws.host()).post("/api/v1/support/enter", Map.of("token", token)).text("code")).isEqualTo("invalid_link");
  }

  /**
   * ADR 0052 point 9: on the shared address a support session lives at /s/<company>, with its own cookie. It reaches only
   * that company, only on that path; the member pages, other companies and the company's own members' sessions never mix with it.
   */
  @Test
  void onTheSharedAddressASessionHasItsOwnPathAndCookie() {
    var ws = signUp("sa-app");
    var other = signUp("sa-app-other");
    var staff = platform();
    String base = "/api/v1/platform/workspaces/" + idOf(ws) + "/support";
    staff.post(base + "/requests", Map.of("reason", WHY));
    String grant = ws.owner().get("/api/v1/support-access").body().path("grants").get(0).path("id").asString();
    ws.owner().post("/api/v1/support-access/" + grant + "/approve", Map.of("areas", List.of("work"), "hours", 1));
    String s = "/api/v1/s/" + ws.slug();

    // A link opened under another company's support path is used up and opens nothing.
    String wrong = staff.post(base + "/sessions", Map.of("grantId", grant, "reason", WHY)).text("url").replaceAll(".*token=", "");
    var lost = browser("app.localhost:3000");
    assertThat(lost.post("/api/v1/s/" + other.slug() + "/support/enter", Map.of("token", wrong)).text("code")).isEqualTo("invalid_link");

    var link = staff.post(base + "/sessions", Map.of("grantId", grant, "reason", WHY)).text("url");
    assertThat(link).startsWith("http://app.localhost:3000/s/" + ws.slug() + "/support/enter?token=");
    var support = browser("app.localhost:3000");
    assertThat(support.post(s + "/support/enter", Map.of("token", link.replaceAll(".*token=", ""))).status()).isEqualTo(200);
    assertThat(support.cookie("CB_SUPPORT")).isNotBlank();
    assertThat(support.cookie("CB_SESSION")).as("a support session never takes the usual cookie").isNull();

    assertThat(support.get(s + "/auth/me").body().path("user").path("kind").asString()).isEqualTo("support");
    assertThat(support.get(s + "/work/projects").status()).isEqualTo(200);
    assertThat(support.get(s + "/admin/roles").status()).as("an area the company didn't open").isEqualTo(403);
    // Only on its own company's support path: not the member pages, not another company, not without a company.
    assertThat(support.get("/api/v1/w/" + ws.slug() + "/auth/me").status()).isEqualTo(404);
    assertThat(support.get("/api/v1/s/" + other.slug() + "/auth/me").status()).isEqualTo(404);
    assertThat(support.get("/api/v1/auth/account").status()).isEqualTo(401);
    // The company's own owner, signed in on the shared address, can't use the support path either.
    var owner = browser("app.localhost:3000");
    owner.post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(owner.post("/api/v1/auth/open", Map.of("slug", ws.slug())).status()).isEqualTo(200);
    assertThat(owner.get(s + "/auth/me").status()).isEqualTo(404);

    assertThat(support.post(s + "/support/leave", Map.of()).status()).isEqualTo(204);
    assertThat(support.get(s + "/auth/me").status()).isEqualTo(404);
  }

  @Test
  void anOfferFromTheWorkspaceCanBeUsedByAnyStaffMember() {
    var ws = signUp("sa-offer");
    assertThat(ws.owner().post("/api/v1/support-access/offers", Map.of("areas", List.of("work"), "hours", 4)).text("code")).isEqualTo("no_reason");
    var offer = ws.owner().post("/api/v1/support-access/offers", Map.of("areas", List.of("work"), "hours", 4, "reason", "Our board view is broken"));
    assertThat(offer.status()).isEqualTo(201);
    var staff = platform();
    var overview = staff.get("/api/v1/platform/workspaces/" + idOf(ws) + "/support").body().path("grants").get(0);
    assertThat(overview.path("offered").asBoolean()).isTrue();
    assertThat(overview.path("usable").asBoolean()).isTrue();
    assertThat(staff.post("/api/v1/platform/workspaces/" + idOf(ws) + "/support/sessions", Map.of("grantId", offer.text("id"), "reason", WHY)).status())
        .isEqualTo(200);
  }

  // ---- Permission check -----------------------------------------------------------------------------

  @Test
  void thePermissionCheckSaysYesOrNoAndWhyButNeverWhatIsThere() {
    var ws = signUp("sa-check");
    String kofi = "kofi@" + ws.slug() + ".example.com";
    String guest = "guest@" + ws.slug() + ".example.com";
    invite(ws, kofi, "member", null);
    invite(ws, guest, "guest", null);
    String shared = ws.owner().post("/api/v1/work/projects", Map.of("key", "OPN", "name", "Open plans")).text("id");
    String hidden = ws.owner().post("/api/v1/work/projects", Map.of("key", "SEC", "name", "Secret plans", "workspaceAccess", "none")).text("id");
    String draft = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "My draft", "draft", true)).text("id");
    String task = ws.owner().post("/api/v1/work/projects/" + shared + "/tasks", Map.of("title", "Do it")).text("key");
    var staff = platform();
    enter(ws, staff, List.of("work"));
    String check = "/api/v1/platform/workspaces/" + idOf(ws) + "/support/permission-check";

    var yes = staff.post(check, Map.of("email", kofi, "link", "https://" + ws.host() + "/work/projects/" + shared + "/board", "reason", WHY));
    assertThat(yes.body().path("allowed").asBoolean()).isTrue();
    assertThat(yes.text("rule")).contains("Everyone in the workspace");
    assertThat(yes.body().toString()).doesNotContain("Open plans");
    var no = staff.post(check, Map.of("email", kofi, "link", "/work/projects/" + hidden, "reason", WHY));
    assertThat(no.body().path("allowed").asBoolean()).isFalse();
    assertThat(no.text("rule")).contains("private");
    assertThat(no.body().toString()).doesNotContain("Secret plans");
    assertThat(staff.post(check, Map.of("email", guest, "link", "/work/projects/" + shared, "reason", WHY)).text("rule")).contains("guest");
    assertThat(staff.post(check, Map.of("email", kofi, "link", "/knowledge/wiki/" + draft, "reason", WHY)).text("rule")).contains("draft");
    assertThat(staff.post(check, Map.of("email", kofi, "link", "/work/tasks/" + task, "reason", WHY)).text("resourceType")).isEqualTo("task");
    assertThat(staff.post(check, Map.of("email", "nobody@example.com", "link", "/work/projects/" + shared, "reason", WHY)).body().path("allowed").asBoolean())
        .isFalse();
    assertThat(staff.post(check, Map.of("email", kofi, "link", "/work/projects/" + shared)).status()).isEqualTo(400); // no reason
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("support.permission_checked");
  }
}
