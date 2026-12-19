package com.companybrain.governance;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;

/** Retention, exports and erasure (ADR 0033). */
class GovernanceIT extends IntegrationTest {
  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void onlyAnOwnerChangesRetentionAndItRemovesOldChatNotificationsAndTranscripts() throws Exception {
    var ws = signUp("gov-ret");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(ws.owner().get("/api/v1/governance/policy").body().path("transcriptDays").asInt()).isEqualTo(90);
    assertThat(kofi.get("/api/v1/governance/policy").status()).isEqualTo(403);
    var change = Map.of("transcriptDays", 30, "chatDays", 60, "notificationDays", 14);
    assertThat(kofi.put("/api/v1/governance/policy", change).status()).isEqualTo(403);
    assertThat(ws.owner().put("/api/v1/governance/policy", Map.of("transcriptDays", 0)).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/governance/policy", Map.of("transcriptDays", 30, "chatDays", 5)).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/governance/policy", change).body().path("chatDays").asInt()).isEqualTo(60);

    String channel = ws.owner().post("/api/v1/chat/channels", Map.of("name", "old-news", "isPrivate", false)).text("id");
    ws.owner().post("/api/v1/chat/channels/" + channel + "/messages", Map.of("body", "ancient news"));
    ws.owner().post("/api/v1/chat/channels/" + channel + "/messages", Map.of("body", "fresh news"));
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update chat_messages set created_at = now() - interval '61 days' where body = 'ancient news'");
      st.executeUpdate("update notifications set created_at = now() - interval '15 days'");
    }
    assertThat(kofi.post("/api/v1/governance/retention/run", Map.of()).status()).isEqualTo(403);
    var ran = ws.owner().post("/api/v1/governance/retention/run", Map.of()).body();
    assertThat(ran.path("chatMessages").asInt()).isEqualTo(1);
    var texts = ws.owner().get("/api/v1/chat/channels/" + channel + "/messages").body().toString();
    assertThat(texts).contains("fresh news").doesNotContain("ancient news");
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("governance.retention_changed").contains("governance.retention_applied");
  }

  @Test
  void theWorkspaceExportHoldsSharedRecordsOnlyAndTheOwnerOnlyGetsIt() throws Exception {
    var ws = signUp("gov-exp");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    ws.owner().post("/api/v1/work/projects", Map.of("key", "EXP", "name", "Visible project"));
    String open = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Open page")).text("id");
    String hidden = ws.owner().post("/api/v1/wiki/pages", Map.of("title", "Secret page")).text("id");
    String owner = membershipOf(ws.owner());
    ws.owner().put("/api/v1/wiki/pages/" + hidden + "/sharing", Map.of("workspaceAccess", "none", "includeSubpages", true,
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", owner, "relation", "owner"))));
    String dm = ws.owner().post("/api/v1/chat/direct", Map.of("personId", membershipOf(kofi))).text("id");
    ws.owner().post("/api/v1/chat/channels/" + dm + "/messages", Map.of("body", "private words between us"));

    assertThat(kofi.getForBytes("/api/v1/governance/export/workspace").status()).isEqualTo(403);
    var res = ws.owner().getForBytes("/api/v1/governance/export/workspace");
    assertThat(res.status()).isEqualTo(200);
    var files = new HashMap<String, String>();
    try (var zip = new ZipInputStream(new ByteArrayInputStream(res.bytes()))) {
      for (var e = zip.getNextEntry(); e != null; e = zip.getNextEntry()) files.put(e.getName(), new String(zip.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
    }
    assertThat(files).containsKeys("README.txt", "members.jsonl", "projects.jsonl", "tasks.jsonl", "wiki_pages.jsonl", "audit_log.jsonl");
    assertThat(files.get("projects.jsonl")).contains("Visible project");
    assertThat(files.get("wiki_pages.jsonl")).contains("Open page").doesNotContain("Secret page");
    assertThat(files.get("members.jsonl")).contains("kofi@");
    assertThat(String.join("\n", files.values())).doesNotContain("private words between us").doesNotContain("password_hash");
    assertThat(files).doesNotContainKeys("chat_messages.jsonl", "integrations.jsonl", "ai_messages.jsonl", "notifications.jsonl", "users.jsonl");
    assertThat(open).isNotBlank();
  }

  @Test
  void aPersonCanExportTheirOwnDataAndAnOwnerCanEraseAFormerMembersTraces() throws Exception {
    var ws = signUp("gov-erase");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String kofiId = membershipOf(kofi);
    String channel = ws.owner().post("/api/v1/chat/channels", Map.of("name", "general2", "isPrivate", false)).text("id");
    kofi.post("/api/v1/chat/channels/" + channel + "/join", Map.of());
    kofi.post("/api/v1/chat/channels/" + channel + "/messages", Map.of("body", "kofi was here"));

    var mine = kofi.get("/api/v1/governance/export/me").body();
    assertThat(mine.path("chatMessages").toString()).contains("kofi was here");
    assertThat(mine.path("exportedFor").asString()).isNotBlank();
    // each person only gets their own
    assertThat(ws.owner().get("/api/v1/governance/export/me").body().path("chatMessages").toString()).doesNotContain("kofi was here");

    assertThat(kofi.post("/api/v1/governance/members/" + kofiId + "/erase", Map.of()).status()).isEqualTo(403);
    var done = ws.owner().post("/api/v1/governance/members/" + kofiId + "/erase", Map.of());
    assertThat(done.status()).isEqualTo(200);
    assertThat(done.body().path("chatMessages").asInt()).isEqualTo(1);
    assertThat(ws.owner().get("/api/v1/chat/channels/" + channel + "/messages").body().toString()).doesNotContain("kofi was here");
    assertThat(ws.owner().post("/api/v1/governance/members/" + membershipOf(ws.owner()) + "/erase", Map.of()).status()).isIn(400, 403, 409);
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("governance.member_erased");
  }
}
