package com.companybrain.wiki;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;

/** Wiki blocks (ADR 0046): files on a page, mentions, reminders, synced blocks, bookmarks and the AI block switch. */
class WikiBlocksIT extends IntegrationTest {
  @Autowired WikiBlocks blocks;
  @Autowired TenantDirectory tenants;
  @Autowired TransactionTemplate tx;

  private static String page(Browser who, String title) {
    return who.post("/api/v1/wiki/pages", Map.of("title", title)).text("id");
  }

  /** Saves the page's readable content, as the browser does after an edit. */
  private static int save(Browser who, String pageId, String content) {
    String base = "/api/v1/wiki/pages/" + pageId;
    long seq = who.post(base + "/updates", Map.of("update", "AQID")).body().path("seq").asLong();
    return who.post(base + "/snapshot", Map.of("state", "AQID", "upToSeq", seq, "content", content, "text", "x")).status();
  }

  private static String me(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static void share(Workspace ws, String pageId, String level) {
    var res = ws.owner().put("/api/v1/wiki/pages/" + pageId + "/sharing", Map.of("workspaceAccess", level,
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", me(ws.owner()), "relation", "owner")), "includeSubpages", true));
    assertThat(res.status()).isEqualTo(200);
  }

  private static long notes(Browser who, String text) {
    long n = 0;
    for (var item : who.get("/api/v1/notifications").body().path("items")) {
      if (item.toString().contains(text)) n++;
    }
    return n;
  }

  private static String mentionDoc(String... membershipIds) {
    var sb = new StringBuilder("{\"type\":\"doc\",\"content\":[");
    for (int i = 0; i < membershipIds.length; i++) {
      if (i > 0) sb.append(',');
      sb.append("{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"b").append(i)
          .append("\"},\"content\":[{\"type\":\"mention\",\"attrs\":{\"id\":\"").append(membershipIds[i])
          .append("\",\"label\":\"Someone\"}}]}");
    }
    return sb.append("]}").toString();
  }

  @Test
  void aMentionTellsSomeoneOnceAndOnlyWhenTheyCanOpenThePage() {
    var ws = signUp("wb-mention");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser ama = invite(ws, "ama@" + ws.slug() + ".example.com", "member", null);
    String id = page(ws.owner(), "Launch plan");
    share(ws, id, "none");
    // kofi gets his own access, ama none
    assertThat(ws.owner().put("/api/v1/wiki/pages/" + id + "/sharing", Map.of("workspaceAccess", "none",
        "grants", List.of(Map.of("subjectType", "membership", "subjectId", me(ws.owner()), "relation", "owner"),
            Map.of("subjectType", "membership", "subjectId", me(kofi), "relation", "viewer")), "includeSubpages", true)).status()).isEqualTo(200);

    assertThat(save(ws.owner(), id, mentionDoc(me(kofi), me(ama)))).isEqualTo(200);
    assertThat(notes(kofi, "mentioned you in")).isEqualTo(1);
    assertThat(notes(ama, "mentioned you in")).isZero();
    // saved again with the same mention: no second notification
    assertThat(save(ws.owner(), id, mentionDoc(me(kofi), me(ama)))).isEqualTo(200);
    assertThat(notes(kofi, "mentioned you in")).isEqualTo(1);

    var check = ws.owner().get("/api/v1/wiki/pages/" + id + "/access-check?membership=" + me(kofi) + "&membership=" + me(ama)).body();
    assertThat(check.toString()).contains("\"canOpen\":true").contains("\"canOpen\":false");
    assertThat(kofi.get("/api/v1/wiki/pages/" + id + "/access-check?membership=" + me(ama)).status()).isEqualTo(403);
  }

  @Test
  void remindersFollowThePageAndTheWorkerSendsEachOnce() throws Exception {
    var ws = signUp("wb-remind");
    String id = page(ws.owner(), "Renewals");
    String mine = me(ws.owner());
    String due = Instant.now().minus(1, ChronoUnit.MINUTES).toString();
    String later = Instant.now().plus(3, ChronoUnit.DAYS).toString();
    java.util.function.BiFunction<String, String, String> doc = (node, at) -> "{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p1\"},\"content\":["
        + "{\"type\":\"text\",\"text\":\"Renew the licence \"},{\"type\":\"dateChip\",\"attrs\":{\"nodeId\":\"" + node
        + "\",\"date\":\"2027-01-05\",\"reminder\":true,\"remindAt\":\"" + at + "\",\"remindWho\":\"" + mine + "\"}}]}]}";

    assertThat(save(ws.owner(), id, doc.apply("r1", later))).isEqualTo(200);
    assertThat(count("select count(*) from wiki_reminders where page_id = '" + id + "'")).isEqualTo(1);
    // moved earlier: the same row, now due
    assertThat(save(ws.owner(), id, doc.apply("r1", due))).isEqualTo(200);
    assertThat(count("select count(*) from wiki_reminders where page_id = '" + id + "'")).isEqualTo(1);

    var tenant = tenants.findBySlug(ws.slug()).orElseThrow().id();
    Integer first = TenantContext.callAs(tenant, () -> tx.execute(st -> blocks.sendDue()));
    Integer second = TenantContext.callAs(tenant, () -> tx.execute(st -> blocks.sendDue()));
    assertThat(first).isEqualTo(1);
    assertThat(second).isZero();
    assertThat(notes(ws.owner(), "Reminder: Renew the licence")).isEqualTo(1);

    // taken out of the page: the reminder goes too
    assertThat(save(ws.owner(), id, "{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\"}]}")).isEqualTo(200);
    assertThat(count("select count(*) from wiki_reminders where page_id = '" + id + "'")).isZero();
  }

  @Test
  void aReminderCanOnlyBeSetForYourself() throws Exception {
    var ws = signUp("wb-remind-other");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String id = page(ws.owner(), "Notes");
    String doc = "{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"dateChip\",\"attrs\":{\"nodeId\":\"x1\","
        + "\"date\":\"2027-01-05\",\"reminder\":true,\"remindAt\":\"" + Instant.now().plus(1, ChronoUnit.DAYS) + "\",\"remindWho\":\"" + me(kofi) + "\"}}]}]}";
    assertThat(save(ws.owner(), id, doc)).isEqualTo(200);
    assertThat(count("select count(*) from wiki_reminders where page_id = '" + id + "'")).isZero();
  }

  @Test
  void aSyncedBlockIsReadFromItsPageAsWhoeverAsks() {
    var ws = signUp("wb-synced");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String id = page(ws.owner(), "Source");
    share(ws, id, "none");
    String doc = "{\"type\":\"doc\",\"content\":[{\"type\":\"syncedBlock\",\"attrs\":{\"blockId\":\"sync1\"},\"content\":"
        + "[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Office hours are 9 to 5\"}]}]}]}";
    assertThat(save(ws.owner(), id, doc)).isEqualTo(200);

    var mine = ws.owner().get("/api/v1/wiki/pages/" + id + "/blocks/sync1");
    assertThat(mine.status()).isEqualTo(200);
    assertThat(mine.text("content")).contains("Office hours are 9 to 5");
    assertThat(mine.body().path("canEdit").asBoolean()).isTrue();
    assertThat(kofi.get("/api/v1/wiki/pages/" + id + "/blocks/sync1").status()).isIn(403, 404);
    assertThat(ws.owner().get("/api/v1/wiki/pages/" + id + "/blocks/nope").status()).isEqualTo(404);

    share(ws, id, "viewer");
    var theirs = kofi.get("/api/v1/wiki/pages/" + id + "/blocks/sync1");
    assertThat(theirs.status()).isEqualTo(200);
    assertThat(theirs.body().path("canEdit").asBoolean()).isFalse();
  }

  @Test
  void aPagesFilesFollowThePagesAccess() {
    var ws = signUp("wb-files");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String id = page(ws.owner(), "Diagrams");
    share(ws, id, "viewer");
    String on = "/api/v1/files/on/wiki_page/" + id;
    byte[] png = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10};
    var file = ws.owner().post(on + "?name=chart.png&contentType=image/png", png);
    assertThat(file.status()).isEqualTo(201);
    String fileId = file.text("id");

    assertThat(kofi.getForBytes("/api/v1/files/" + fileId).status()).isEqualTo(200); // viewers see it
    assertThat(kofi.post(on + "?name=x.png&contentType=image/png", png).status()).isEqualTo(403); // but can't add

    share(ws, id, "none");
    assertThat(kofi.getForBytes("/api/v1/files/" + fileId).status()).isIn(403, 404); // no longer reachable
    assertThat(signUp("wb-files2").owner().getForBytes("/api/v1/files/" + fileId).status()).isEqualTo(404);
  }

  @Test
  void aBookmarkNeverFetchesAPrivateAddressAndTheAiBlockIsOffByDefault() {
    var ws = signUp("wb-misc");
    var preview = ws.owner().post("/api/v1/wiki/link-preview", Map.of("url", "http://127.0.0.1:9/admin"));
    assertThat(preview.status()).isEqualTo(200);
    assertThat(preview.text("title")).isEqualTo("127.0.0.1");
    assertThat(preview.text("description")).isEmpty();
    assertThat(ws.owner().post("/api/v1/wiki/link-preview", Map.of("url", "javascript:alert(1)")).status()).isEqualTo(400);

    assertThat(ws.owner().get("/api/v1/wiki/features").body().path("aiBlock").asBoolean()).isFalse();
    String id = page(ws.owner(), "Draft");
    var write = ws.owner().postForText("/api/v1/wiki/pages/" + id + "/ai", Map.of("skill", "write", "scope", "page", "instruction", "Write an intro"));
    assertThat(write.status()).isEqualTo(404);
  }

  private long count(String sql) throws Exception {
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery(sql)) {
      rs.next();
      return rs.getLong(1);
    }
  }
}
