package com.companybrain.wiki;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class WikiIT extends IntegrationTest {
  private static final String DOC = "{\"type\":\"doc\",\"content\":[]}";

  private static String membershipOf(Workspace ws, String email) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("email").asString().equals(email)) return m.path("membershipId").asString();
    }
    throw new AssertionError("no member " + email);
  }

  private static String create(Browser who, String title, String parentId) {
    var body = new HashMap<String, Object>();
    body.put("title", title);
    if (parentId != null) body.put("parentId", parentId);
    var res = who.post("/api/v1/wiki/pages", body);
    assertThat(res.status()).as("create %s: %s", title, res).isEqualTo(201);
    return res.text("id");
  }

  private static List<String> tree(Browser who) {
    var out = new ArrayList<String>();
    for (var p : who.get("/api/v1/wiki/pages").body()) out.add(p.path("title").asString());
    return out;
  }

  private static Map<String, Object> snapshot(String state, long upTo, String text) {
    return Map.of("state", state, "upToSeq", upTo, "content", DOC, "text", text);
  }

  private static List<String> search(Browser who, String q) {
    var out = new ArrayList<String>();
    for (var r : who.get("/api/v1/search?q=" + q).body().path("results")) out.add(r.path("type").asString() + ":" + r.path("title").asString());
    return out;
  }

  private static Map<String, Object> grant(String type, String id, String relation) {
    return Map.of("subjectType", type, "subjectId", id, "relation", relation);
  }

  @Test
  void pagesNestAndSubpagesStartWithTheirParentsAccess() {
    var ws = signUp("wikitree");
    String handbook = create(ws.owner(), "Handbook", null);
    String leave = create(ws.owner(), "Leave policy", handbook);
    assertThat(tree(ws.owner())).containsExactlyInAnyOrder("Handbook", "Leave policy");

    var page = ws.owner().get("/api/v1/wiki/pages/" + leave).body();
    assertThat(page.path("path").get(0).path("title").asString()).isEqualTo("Handbook");
    assertThat(page.path("access").asString()).isEqualTo("owner");
    assertThat(page.path("workspaceAccess").asString()).isEqualTo("editor");
    assertThat(ws.owner().get("/api/v1/wiki/pages/" + handbook).body().path("children").get(0).path("title").asString())
        .isEqualTo("Leave policy");

    // Members can edit workspace pages; guests see nothing they weren't given.
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get("/api/v1/wiki/pages/" + leave).body().path("access").asString()).isEqualTo("editor");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(tree(guest)).isEmpty();
    assertThat(guest.get("/api/v1/wiki/pages/" + leave).status()).isEqualTo(404);
    assertThat(guest.post("/api/v1/wiki/pages", Map.of("title", "Mine")).status()).isEqualTo(403);

    assertThat(ws.owner().post("/api/v1/wiki/pages/" + handbook + "/move", Map.of("parentId", leave)).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/wiki/pages/" + leave + "/title", Map.of("title", "Time off")).status()).isEqualTo(204);
    assertThat(tree(kofi)).containsExactlyInAnyOrder("Handbook", "Time off");
  }

  @Test
  void editsAreNumberedAndASnapshotReplacesTheEditsItCovers() {
    var ws = signUp("wikiedit");
    String id = create(ws.owner(), "Notes", null);
    String base = "/api/v1/wiki/pages/" + id;
    assertThat(ws.owner().post(base + "/updates", Map.of("update", "AQID")).body().path("seq").asLong()).isEqualTo(1);
    assertThat(ws.owner().post(base + "/updates", Map.of("update", "BAUG")).body().path("seq").asLong()).isEqualTo(2);
    assertThat(ws.owner().post(base + "/updates", Map.of("update", "not base64!")).status()).isEqualTo(400);

    var page = ws.owner().get(base).body();
    assertThat(page.path("updates").size()).isEqualTo(2);
    assertThat(page.path("updates").get(1).path("data").asString()).isEqualTo("BAUG");
    assertThat(ws.owner().get(base + "/updates?after=1").body().size()).isEqualTo(1);

    assertThat(ws.owner().post(base + "/snapshot", Map.of("state", "AQIDBAUG", "upToSeq", 2, "content", "[1]", "text", "x")).status())
        .isEqualTo(400);
    assertThat(ws.owner().post(base + "/snapshot", snapshot("AQIDBAUG", 3, "x")).status()).isEqualTo(400);
    assertThat(ws.owner().post(base + "/snapshot", snapshot("AQIDBAUG", 2, "Quarterly planning notes")).status()).isEqualTo(200);

    page = ws.owner().get(base).body();
    assertThat(page.path("state").asString()).isEqualTo("AQIDBAUG");
    assertThat(page.path("stateSeq").asLong()).isEqualTo(2);
    assertThat(page.path("updates").size()).isZero();
    // An older snapshot can't overwrite a newer one, and a reader that fell behind must reload.
    ws.owner().post(base + "/updates", Map.of("update", "BwgJ"));
    assertThat(ws.owner().post(base + "/snapshot", snapshot("AQ==", 1, "x")).status()).isEqualTo(409);
    assertThat(ws.owner().get(base + "/updates?after=1").status()).isEqualTo(409);
    assertThat(ws.owner().get(base + "/updates?after=2").body().get(0).path("seq").asLong()).isEqualTo(3);

    // The first snapshot with text becomes a version; more can be saved by hand.
    var versions = ws.owner().get(base + "/versions").body();
    assertThat(versions.size()).isEqualTo(1);
    var saved = ws.owner().post(base + "/versions", Map.of());
    assertThat(saved.status()).isEqualTo(201);
    var version = ws.owner().get(base + "/versions/" + versions.get(0).path("id").asString()).body();
    assertThat(version.path("content").asString()).contains("\"type\"");

    assertThat(search(ws.owner(), "quarterly")).containsExactly("page:Notes");
  }

  @Test
  void privatePagesReachOnlyTheirPeopleAndTeams() {
    var ws = signUp("wikishare");
    String dept = ws.owner().post("/api/v1/departments", Map.of("name", "Finance")).text("id");
    String team = ws.owner().post("/api/v1/teams", Map.of("name", "Payroll", "departmentId", dept)).text("id");
    String inEmail = "kofi@" + ws.slug() + ".example.com";
    String outEmail = "zainab@" + ws.slug() + ".example.com";
    Browser inTeam = invite(ws, inEmail, "member", null);
    Browser outside = invite(ws, outEmail, "member", null);
    String kofi = membershipOf(ws, inEmail);
    String zainab = membershipOf(ws, outEmail);
    ws.owner().post("/api/v1/teams/" + team + "/members", Map.of("membershipId", kofi));
    String owner = ws.owner().get("/api/v1/auth/me").body().path("user").path("membershipId").asString();

    String salaries = create(ws.owner(), "Salary bands", null);
    String child = create(ws.owner(), "Bands 2027", salaries);
    String base = "/api/v1/wiki/pages/" + salaries;
    ws.owner().post(base + "/updates", Map.of("update", "AQID"));
    ws.owner().post(base + "/snapshot", snapshot("AQID", 1, "Confidential pay ranges"));

    var bad = ws.owner().put(base + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(grant("team", team, "viewer")), "includeSubpages", true));
    assertThat(bad.status()).isEqualTo(400);
    var shared = ws.owner().put(base + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(grant("membership", owner, "owner"), grant("team", team, "viewer")), "includeSubpages", true));
    assertThat(shared.status()).isEqualTo(200);
    assertThat(shared.body().path("grants").size()).isEqualTo(2);

    assertThat(tree(outside)).isEmpty();
    assertThat(outside.get(base).status()).isEqualTo(404);
    assertThat(outside.get("/api/v1/wiki/pages/" + child).status()).isEqualTo(404);
    assertThat(search(outside, "confidential")).isEmpty();
    assertThat(outside.post(base + "/realtime", Map.of()).status()).isEqualTo(404);

    assertThat(tree(inTeam)).containsExactlyInAnyOrder("Salary bands", "Bands 2027");
    assertThat(inTeam.get(base).body().path("access").asString()).isEqualTo("viewer");
    assertThat(inTeam.post(base + "/updates", Map.of("update", "AQID")).status()).isEqualTo(403);
    assertThat(inTeam.post(base + "/comments", Map.of("body", "Hi")).status()).isEqualTo(403);
    assertThat(inTeam.put(base + "/sharing", Map.of("workspaceAccess", "editor", "grants", List.of(), "includeSubpages", false))
        .status()).isEqualTo(403);
    assertThat(search(inTeam, "confidential")).containsExactly("page:Salary bands");
    var tokenRes = inTeam.post(base + "/realtime", Map.of());
    assertThat(tokenRes.status()).as("realtime token: %s", tokenRes).isEqualTo(200);
    var token = tokenRes.body();
    assertThat(token.path("canEdit").asBoolean()).isFalse();
    assertThat(token.path("topic").asString()).isEqualTo("page:" + salaries);

    // Adding someone tells them.
    ws.owner().put(base + "/sharing", Map.of("workspaceAccess", "none", "grants", List.of(grant("membership", owner, "owner"),
        grant("team", team, "viewer"), grant("membership", zainab, "editor")), "includeSubpages", false));
    JsonNode inbox = outside.get("/api/v1/notifications").body();
    assertThat(inbox.path("items").get(0).path("title").asString()).isEqualTo("Amara Okafor shared “Salary bands” with you");
    assertThat(outside.get(base).body().path("access").asString()).isEqualTo("editor");
    assertThat(outside.get("/api/v1/wiki/pages/" + child).status()).isEqualTo(404);
  }

  @Test
  void commentsReachOwnersAndThreadsAndCanBeResolved() {
    var ws = signUp("wikicomment");
    String email = "kofi@" + ws.slug() + ".example.com";
    Browser kofi = invite(ws, email, "member", null);
    String id = create(ws.owner(), "Roadmap", null);
    String base = "/api/v1/wiki/pages/" + id;

    var thread = kofi.post(base + "/comments", Map.of("body", "Is Q3 realistic?", "quote", "Launch in Q3"));
    assertThat(thread.status()).isEqualTo(201);
    String threadId = thread.text("id");
    assertThat(ws.owner().get("/api/v1/notifications").body().path("items").get(0).path("title").asString())
        .isEqualTo("Kofi Mensah commented on “Roadmap”");

    ws.owner().post(base + "/comments", Map.of("body", "Yes, with two more engineers.", "parentId", threadId));
    assertThat(kofi.get("/api/v1/notifications").body().path("items").get(0).path("title").asString())
        .isEqualTo("Amara Okafor replied on “Roadmap”");

    assertThat(kofi.post("/api/v1/wiki/comments/" + threadId + "/resolve", Map.of()).status()).isEqualTo(204);
    var comments = ws.owner().get(base + "/comments").body();
    assertThat(comments.size()).isEqualTo(2);
    assertThat(comments.get(0).path("quote").asString()).isEqualTo("Launch in Q3");
    assertThat(comments.get(0).path("resolvedBy").asString()).isEqualTo("Kofi Mensah");

    String reply = comments.get(1).path("id").asString();
    assertThat(kofi.delete("/api/v1/wiki/comments/" + reply).status()).isEqualTo(403);
    assertThat(ws.owner().delete("/api/v1/wiki/comments/" + threadId).status()).isEqualTo(204);
    assertThat(ws.owner().get(base + "/comments").body().size()).isZero();
  }

  @Test
  void deletedPagesGoToTheTrashWithTheirSubpagesAndComeBack() {
    var ws = signUp("wikitrash");
    String parent = create(ws.owner(), "Projects", null);
    create(ws.owner(), "Atlas", parent);
    assertThat(ws.owner().delete("/api/v1/wiki/pages/" + parent).status()).isEqualTo(204);
    assertThat(tree(ws.owner())).isEmpty();
    assertThat(search(ws.owner(), "atlas")).isEmpty();
    var trash = ws.owner().get("/api/v1/wiki/trash").body();
    assertThat(trash.size()).isEqualTo(1);
    assertThat(trash.get(0).path("title").asString()).isEqualTo("Projects");
    assertThat(ws.owner().post("/api/v1/wiki/pages/" + parent + "/updates", Map.of("update", "AQID")).status()).isEqualTo(404);

    assertThat(ws.owner().post("/api/v1/wiki/pages/" + parent + "/restore", Map.of()).status()).isEqualTo(204);
    assertThat(tree(ws.owner())).containsExactlyInAnyOrder("Projects", "Atlas");
    assertThat(search(ws.owner(), "atlas")).containsExactly("page:Atlas");
  }

  // ---- Page features: lock, duplicate, favourites, notify me, analytics ----

  private static int unread(Browser who) {
    return who.get("/api/v1/notifications").body().path("unread").asInt();
  }

  @Test
  void aLockedPageIsReadOnlyForEveryoneUntilItsLockerOrAnOwnerUnlocksIt() {
    var ws = signUp("wikilock");
    String page = create(ws.owner(), "Policy", null);
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + page;
    assertThat(kofi.post(base + "/updates", Map.of("update", "AQID")).status()).isEqualTo(200);

    assertThat(kofi.put(base + "/lock", Map.of()).status()).isEqualTo(204);
    var locked = ws.owner().get(base).body();
    assertThat(locked.path("locked").asBoolean()).isTrue();
    assertThat(locked.path("lockedBy").asString()).isNotBlank();

    // Nobody can change it, owners included, and the live token is read-only.
    for (Browser who : List.of(kofi, ws.owner())) {
      var edit = who.post(base + "/updates", Map.of("update", "AQID"));
      assertThat(edit.status()).isEqualTo(409);
      assertThat(edit.body().path("code").asString()).isEqualTo("page_locked");
    }
    assertThat(ws.owner().put(base + "/title", Map.of("title", "New")).status()).isEqualTo(409);
    assertThat(ws.owner().post(base + "/move", Map.of()).status()).isEqualTo(409);
    assertThat(ws.owner().delete(base).status()).isEqualTo(409);
    assertThat(ws.owner().post(base + "/snapshot", snapshot("AQID", 1, "x")).status()).isEqualTo(409);
    assertThat(ws.owner().post(base + "/realtime", Map.of()).body().path("canEdit").asBoolean()).isFalse();

    // A third person who can edit may not unlock it; its locker and the page owner may.
    assertThat(priya.delete(base + "/lock").status()).isEqualTo(403);
    assertThat(kofi.delete(base + "/lock").status()).isEqualTo(204);
    assertThat(ws.owner().post(base + "/realtime", Map.of()).body().path("canEdit").asBoolean()).isTrue();
    assertThat(priya.post(base + "/updates", Map.of("update", "AQID")).status()).isEqualTo(200);

    assertThat(priya.put(base + "/lock", Map.of()).status()).isEqualTo(204);
    assertThat(ws.owner().delete(base + "/lock").status()).isEqualTo(204);
    assertThat(ws.owner().get(base).body().path("locked").asBoolean()).isFalse();
  }

  @Test
  void aDuplicateIsAnExactIndependentCopyOwnedByWhoeverMadeIt() {
    var ws = signUp("wikicopy");
    String page = create(ws.owner(), "Onboarding", null);
    String base = "/api/v1/wiki/pages/" + page;
    ws.owner().post(base + "/updates", Map.of("update", "AQID"));
    ws.owner().post(base + "/updates", Map.of("update", "BAUG"));
    ws.owner().post(base + "/snapshot", snapshot("AQID", 1, "welcome to the team"));
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);

    var copy = kofi.post(base + "/duplicate", Map.of());
    assertThat(copy.status()).isEqualTo(201);
    assertThat(copy.body().path("title").asString()).isEqualTo("Onboarding (copy)");
    String copyId = copy.text("id");

    var opened = kofi.get("/api/v1/wiki/pages/" + copyId).body();
    assertThat(opened.path("state").asString()).isEqualTo("AQID");
    assertThat(opened.path("stateSeq").asLong()).isEqualTo(1);
    assertThat(opened.path("updates").get(0).path("data").asString()).isEqualTo("BAUG");
    assertThat(opened.path("access").asString()).isEqualTo("owner");
    assertThat(search(kofi, "welcome")).contains("page:Onboarding (copy)");

    // Changing the copy leaves the original alone.
    kofi.post("/api/v1/wiki/pages/" + copyId + "/updates", Map.of("update", "CQoL"));
    assertThat(ws.owner().get(base).body().path("updates").size()).isEqualTo(1);
    // A guest can't duplicate what is only shared with them.
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    ws.owner().put(base + "/sharing", Map.of("workspaceAccess", "none", "includeSubpages", true,
        "grants", List.of(grant("membership", membershipOf(ws, "guest@" + ws.slug() + ".example.com"), "viewer"),
            grant("membership", membershipOf(ws, ws.email()), "owner"))));
    assertThat(guest.post(base + "/duplicate", Map.of()).status()).isEqualTo(403);
  }

  @Test
  void favouritesArePrivateToThePersonWhoStarredThem() {
    var ws = signUp("wikifav");
    String page = create(ws.owner(), "Runbook", null);
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + page;

    assertThat(kofi.put(base + "/favourite", Map.of()).status()).isEqualTo(204);
    assertThat(kofi.put(base + "/favourite", Map.of()).status()).isEqualTo(204); // starring twice is fine
    assertThat(kofi.get(base).body().path("favourite").asBoolean()).isTrue();
    assertThat(kofi.get("/api/v1/wiki/favourites").body().get(0).path("title").asString()).isEqualTo("Runbook");
    assertThat(ws.owner().get(base).body().path("favourite").asBoolean()).isFalse();
    assertThat(ws.owner().get("/api/v1/wiki/favourites").body().size()).isZero();

    // Losing access removes it from the list; unstarring removes it too.
    ws.owner().put(base + "/sharing", Map.of("workspaceAccess", "none", "includeSubpages", true,
        "grants", List.of(grant("membership", membershipOf(ws, ws.email()), "owner"))));
    assertThat(kofi.get("/api/v1/wiki/favourites").body().size()).isZero();
    assertThat(kofi.put(base + "/favourite", Map.of()).status()).isEqualTo(404);
    assertThat(ws.owner().delete(base + "/favourite").status()).isEqualTo(204);
  }

  @Test
  void notifyMeDecidesWhichChangesToAPageTellYou() {
    var ws = signUp("wikinotify");
    String page = create(ws.owner(), "Roadmap", null);
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + page;
    assertThat(kofi.get(base + "/notifications").body().path("mode").asString()).isEqualTo("comments");
    assertThat(kofi.put(base + "/notifications", Map.of("mode", "sometimes")).status()).isEqualTo(400);

    // The owner is told about comments by default; muting the page stops that.
    int before = unread(ws.owner());
    assertThat(kofi.post(base + "/comments", Map.of("body", "First")).status()).isEqualTo(201);
    assertThat(unread(ws.owner())).isEqualTo(before + 1);
    assertThat(ws.owner().put(base + "/notifications", Map.of("mode", "none")).status()).isEqualTo(200);
    kofi.post(base + "/comments", Map.of("body", "Second"));
    assertThat(unread(ws.owner())).isEqualTo(before + 1);

    // A follower hears about comments and, once the page is auto-versioned, about edits.
    assertThat(priya.put(base + "/notifications", Map.of("mode", "all")).status()).isEqualTo(200);
    assertThat(priya.get(base).body().path("notifyMode").asString()).isEqualTo("all");
    int priyaBefore = unread(priya);
    kofi.post(base + "/comments", Map.of("body", "Third"));
    assertThat(unread(priya)).isEqualTo(priyaBefore + 1);
    kofi.post(base + "/updates", Map.of("update", "AQID"));
    kofi.post(base + "/snapshot", snapshot("AQID", 1, "plans"));
    assertThat(unread(priya)).isEqualTo(priyaBefore + 2);
    assertThat(unread(kofi)).as("you are never told about your own edit").isZero();
    // Back to the default removes the subscription.
    assertThat(priya.put(base + "/notifications", Map.of("mode", "comments")).body().path("mode").asString()).isEqualTo("comments");
  }

  @Test
  void analyticsShowWhoOpenedAndEditedAPageToPeopleWhoCanEditIt() {
    var ws = signUp("wikiviews");
    String page = create(ws.owner(), "Handbook", null);
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String base = "/api/v1/wiki/pages/" + page;
    assertThat(kofi.post(base + "/view", Map.of()).status()).isEqualTo(204);
    assertThat(kofi.post(base + "/view", Map.of()).status()).isEqualTo(204);
    assertThat(ws.owner().post(base + "/view", Map.of()).status()).isEqualTo(204);
    kofi.post(base + "/updates", Map.of("update", "AQID"));

    var stats = ws.owner().get(base + "/analytics").body();
    assertThat(stats.path("totalViews").asLong()).isEqualTo(3);
    assertThat(stats.path("uniqueViewers").asLong()).isEqualTo(2);
    assertThat(stats.path("recentViewers").size()).isEqualTo(2);
    assertThat(stats.path("recentViewers").get(0).path("views").asInt()).isPositive();
    assertThat(stats.path("recentEditors").get(0).path("name").asString()).isNotBlank();

    // View-only people and people with no access don't see who looked.
    String kofiId = membershipOf(ws, "kofi@" + ws.slug() + ".example.com");
    ws.owner().put(base + "/sharing", Map.of("workspaceAccess", "viewer", "includeSubpages", true,
        "grants", List.of(grant("membership", membershipOf(ws, ws.email()), "owner"))));
    assertThat(kofiId).isNotBlank();
    assertThat(kofi.get(base + "/analytics").status()).isEqualTo(403);
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(guest.get(base + "/analytics").status()).isEqualTo(404);
    assertThat(guest.post(base + "/view", Map.of()).status()).isEqualTo(404);
  }
}
