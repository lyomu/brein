package com.companybrain.memory;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Company memory: scopes decide who reads an entry, corrections keep history, deletion is real. */
class MemoryIT extends IntegrationTest {
  private static String me(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static Map<String, Object> entry(String kind, String title, String scope) {
    return new java.util.HashMap<>(Map.of("kind", kind, "title", title, "body", "Body of " + title, "scope", scope));
  }

  @Test
  void scopesDecideWhoCanReadAnEntry() {
    var ws = signUp("mem-scope");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser priya = invite(ws, "priya@" + ws.slug() + ".example.com", "member", null);
    var dept = ws.owner().post("/api/v1/departments", Map.of("name", "Eng")).text("id");
    var team = ws.owner().post("/api/v1/teams", Map.of("name", "Core", "departmentId", dept)).text("id");
    ws.owner().post("/api/v1/teams/" + team + "/members", Map.of("membershipId", me(kofi)));

    assertThat(ws.owner().post("/api/v1/memory", entry("explicit", "Company wide", "workspace")).status()).isEqualTo(201);
    var teamEntry = entry("procedural", "Release steps", "team");
    teamEntry.put("teamId", team);
    var made = kofi.post("/api/v1/memory", teamEntry);
    assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
    assertThat(priya.post("/api/v1/memory", teamEntry).status()).as("not in the team").isEqualTo(403);
    assertThat(priya.post("/api/v1/memory", entry("explicit", "Whole company by a member", "workspace")).status()).isEqualTo(403);
    String mine = priya.post("/api/v1/memory", entry("explicit", "Priya private note", "private")).text("id");

    assertThat(kofi.get("/api/v1/memory").body().toString()).contains("Company wide", "Release steps").doesNotContain("Priya private note");
    assertThat(priya.get("/api/v1/memory").body().toString()).contains("Company wide", "Priya private note").doesNotContain("Release steps");
    assertThat(ws.owner().get("/api/v1/memory").body().toString()).doesNotContain("Priya private note").doesNotContain("Release steps");
    assertThat(kofi.get("/api/v1/memory/" + mine).status()).isEqualTo(404);

    // recall (used by the AI) has the same limits
    assertThat(priya.get("/api/v1/memory/recall?q=release").body().toString()).doesNotContain("Release steps");
    assertThat(kofi.get("/api/v1/memory/recall?q=release").body().toString()).contains("Release steps");
  }

  @Test
  void aCorrectionKeepsTheOldTextAndDeletionIsReal() {
    var ws = signUp("mem-fix");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String id = ws.owner().post("/api/v1/memory", entry("operational", "Refund limit", "workspace")).text("id");

    assertThat(kofi.patch("/api/v1/memory/" + id, Map.of("body", "hijack", "note", "x")).status()).isEqualTo(403);
    var fixed = ws.owner().patch("/api/v1/memory/" + id, Map.of("body", "Refunds up to 500", "note", "Policy changed in March"));
    assertThat(fixed.status()).isEqualTo(200);
    var revisions = ws.owner().get("/api/v1/memory/" + id).body().path("revisions");
    assertThat(revisions).hasSize(1);
    assertThat(revisions.get(0).path("body").asString()).isEqualTo("Body of Refund limit");
    assertThat(revisions.get(0).path("note").asString()).isEqualTo("Policy changed in March");
    assertThat(ws.owner().patch("/api/v1/memory/" + id, Map.of("body", "No note given")).status()).as("a note is required").isEqualTo(400);

    assertThat(kofi.delete("/api/v1/memory/" + id).status()).isEqualTo(403);
    assertThat(ws.owner().delete("/api/v1/memory/" + id).status()).isEqualTo(204);
    assertThat(ws.owner().get("/api/v1/memory/" + id).status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/memory").body()).isEmpty();
  }

  @Test
  void aConversationMemoryNeedsAMessageYouCanReadAndStaysNarrow() {
    var ws = signUp("mem-chat");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String ch = ws.owner().post("/api/v1/chat/channels", Map.of("name", "private-room", "isPrivate", true)).text("id");
    String msg = ws.owner().post("/api/v1/chat/channels/" + ch + "/messages", Map.of("body", "We agreed to ship Friday")).text("id");

    var noSource = entry("conversational", "Ship day", "private");
    assertThat(ws.owner().post("/api/v1/memory", noSource).status()).isEqualTo(400);
    var withSource = entry("conversational", "Ship day", "private");
    withSource.put("sourceType", "chat_message");
    withSource.put("sourceId", msg);
    assertThat(kofi.post("/api/v1/memory", withSource).status()).as("cannot read that channel").isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/memory", withSource).status()).isEqualTo(201);
    var wide = entry("conversational", "Ship day wide", "workspace");
    wide.put("sourceType", "chat_message");
    wide.put("sourceId", msg);
    assertThat(ws.owner().post("/api/v1/memory", wide).status()).isEqualTo(400);
  }

  @Test
  void guestsAreRefused() {
    var ws = signUp("mem-guest");
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);
    assertThat(guest.get("/api/v1/memory").status()).isEqualTo(403);
    assertThat(guest.post("/api/v1/memory", entry("explicit", "x", "private")).status()).isEqualTo(403);
  }
}
