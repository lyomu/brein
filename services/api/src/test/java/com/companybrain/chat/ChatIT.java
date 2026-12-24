package com.companybrain.chat;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Native chat: channels, direct messages, threads, reactions, files, search and who may see what (ADR 0024). */
class ChatIT extends IntegrationTest {
  private static String me(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void channelsThreadsReactionsEditsAndDeletes() {
    var ws = signUp("chat");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser owner = ws.owner();
    var ch = owner.post("/api/v1/chat/channels", Map.of("name", "general", "topic", "Everything"));
    assertThat(ch.status()).isEqualTo(201);
    String id = ch.text("id");
    assertThat(owner.post("/api/v1/chat/channels", Map.of("name", "General")).status()).isEqualTo(409);

    // a public channel is listed for everyone, and joining is one click
    var seen = kofi.get("/api/v1/chat/channels").body();
    assertThat(seen).hasSize(1);
    assertThat(seen.get(0).path("joined").asBoolean()).isFalse();
    assertThat(kofi.post("/api/v1/chat/channels/" + id + "/join", Map.of()).status()).isEqualTo(200);

    // opening the channel shows who is in it
    var people = kofi.get("/api/v1/chat/channels/" + id).body().path("members");
    assertThat(people).hasSize(2);
    assertThat(people.toString()).contains(me(kofi), me(owner));

    var firstRes = owner.post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "Standup moved to ten", "mentionIds", List.of(me(kofi))));
    String first = firstRes.text("id");
    assertThat(kofi.get("/api/v1/chat/channels").body().get(0).path("unread").asInt()).isEqualTo(1);
    assertThat(kofi.get("/api/v1/notifications").body().toString()).contains("mentioned you");
    kofi.post("/api/v1/chat/channels/" + id + "/read", Map.of());
    assertThat(kofi.get("/api/v1/chat/channels").body().get(0).path("unread").asInt()).isZero();

    // threads: replies stay out of the channel list and one level deep
    var reply = kofi.post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "Works for me", "parentId", first));
    assertThat(reply.status()).isEqualTo(201);
    assertThat(kofi.post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "nested", "parentId", reply.text("id"))).status()).isEqualTo(400);
    var list = owner.get("/api/v1/chat/channels/" + id + "/messages").body();
    assertThat(list).hasSize(1);
    assertThat(list.get(0).path("replyCount").asInt()).isEqualTo(1);
    assertThat(owner.get("/api/v1/chat/messages/" + first + "/thread").body()).hasSize(2);
    assertThat(kofi.get("/api/v1/chat/threads").body()).hasSize(1);

    // reactions toggle; edits and deletes belong to the author (and admins)
    var reacted = kofi.put("/api/v1/chat/messages/" + first + "/reaction", Map.of("emoji", "👍", "on", true)).body();
    assertThat(reacted.path("reactions").get(0).path("count").asInt()).isEqualTo(1);
    assertThat(reacted.path("reactions").get(0).path("mine").asBoolean()).isTrue();
    assertThat(kofi.patch("/api/v1/chat/messages/" + first, Map.of("body", "hijack")).status()).isEqualTo(403);
    assertThat(owner.patch("/api/v1/chat/messages/" + first, Map.of("body", "Standup moved to eleven")).body().path("editedAt").isNull()).isFalse();
    assertThat(kofi.delete("/api/v1/chat/messages/" + first).status()).isEqualTo(403);
    assertThat(owner.delete("/api/v1/chat/messages/" + first).status()).isEqualTo(204);
    var after = owner.get("/api/v1/chat/channels/" + id + "/messages").body();
    assertThat(after.get(0).path("deleted").asBoolean()).isTrue();
    assertThat(after.get(0).path("body").asString()).isEmpty();
  }

  @Test
  void directMessagesAndPrivateChannelsAreInvisibleToOthers() {
    var ws = signUp("chatpriv");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    var dm = ws.owner().post("/api/v1/chat/direct", Map.of("personId", me(kofi)));
    String dmId = dm.text("id");
    assertThat(dm.body().path("name").asString()).isNotBlank();
    assertThat(ws.owner().post("/api/v1/chat/direct", Map.of("personId", me(kofi))).text("id")).isEqualTo(dmId);
    assertThat(kofi.post("/api/v1/chat/direct", Map.of("personId", me(ws.owner()))).text("id")).isEqualTo(dmId);
    ws.owner().post("/api/v1/chat/channels/" + dmId + "/messages", Map.of("body", "the secret budget figure"));
    assertThat(kofi.get("/api/v1/notifications").body().toString()).contains("sent you a message");

    var priv = ws.owner().post("/api/v1/chat/channels", Map.of("name", "leads", "isPrivate", true, "memberIds", List.of(me(kofi))));
    String privId = priv.text("id");
    ws.owner().post("/api/v1/chat/channels/" + privId + "/messages", Map.of("body", "secret reorg plan"));

    // an outsider sees neither, can't read, post, join, search or open the room
    assertThat(zed.get("/api/v1/chat/channels").body()).isEmpty();
    for (String c : List.of(dmId, privId)) {
      assertThat(zed.get("/api/v1/chat/channels/" + c + "/messages").status()).isEqualTo(404);
      assertThat(zed.post("/api/v1/chat/channels/" + c + "/messages", Map.of("body", "hi")).status()).isEqualTo(404);
      assertThat(zed.post("/api/v1/chat/channels/" + c + "/realtime", Map.of()).status()).isEqualTo(404);
    }
    assertThat(zed.post("/api/v1/chat/channels/" + privId + "/join", Map.of()).status()).isEqualTo(404);
    assertThat(zed.get("/api/v1/chat/search?q=secret").body()).isEmpty();
    assertThat(kofi.get("/api/v1/chat/search?q=secret").body()).hasSize(2);
    assertThat(kofi.post("/api/v1/chat/channels/" + privId + "/realtime", Map.of()).body().path("topic").asString()).isEqualTo("room:" + privId);

    // groups
    var group = ws.owner().post("/api/v1/chat/groups", Map.of("memberIds", List.of(me(kofi), me(zed))));
    assertThat(group.status()).isEqualTo(201);
    assertThat(ws.owner().post("/api/v1/chat/groups", Map.of("memberIds", List.of())).status()).isEqualTo(400);
  }

  @Test
  void announcementChannelsAndGuests() {
    var ws = signUp("chatann");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "gus@" + ws.slug() + ".example.com", "guest", null);
    assertThat(kofi.post("/api/v1/chat/channels", Map.of("name", "news", "announcement", true)).status()).isEqualTo(403);
    String id = ws.owner().post("/api/v1/chat/channels", Map.of("name", "news", "announcement", true)).text("id");
    kofi.post("/api/v1/chat/channels/" + id + "/join", Map.of());
    assertThat(kofi.post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "can I?")).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "Office closed Friday")).status()).isEqualTo(201);
    assertThat(kofi.get("/api/v1/chat/channels").body().get(0).path("canPost").asBoolean()).isFalse();

    // a guest has no chat; an archived channel is read-only
    assertThat(guest.get("/api/v1/chat/channels").status()).isEqualTo(403);
    assertThat(guest.get("/api/v1/chat/channels/" + id + "/messages").status()).isEqualTo(403);
    assertThat(kofi.patch("/api/v1/chat/channels/" + id, Map.of("archived", true)).status()).isEqualTo(403);
    ws.owner().patch("/api/v1/chat/channels/" + id, Map.of("archived", true));
    assertThat(ws.owner().post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "late")).status()).isEqualTo(403);
  }

  @Test
  void filesAttachToMessagesAndFollowChannelAccess() {
    var ws = signUp("chatfile");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String id = ws.owner().post("/api/v1/chat/channels", Map.of("name", "design", "isPrivate", true, "memberIds", List.of(me(kofi)))).text("id");
    var up = ws.owner().post("/api/v1/chat/channels/" + id + "/files?name=brief.txt&type=text/plain", "hello file".getBytes(StandardCharsets.UTF_8));
    assertThat(up.status()).isEqualTo(201);
    String fileId = up.text("id");
    // not downloadable until it is part of a message
    assertThat(ws.owner().getForText("/api/v1/chat/files/" + fileId).status()).isEqualTo(404);
    assertThat(zed.post("/api/v1/chat/channels/" + id + "/files?name=x.txt", "x".getBytes(StandardCharsets.UTF_8)).status()).isEqualTo(404);
    var msg = ws.owner().post("/api/v1/chat/channels/" + id + "/messages", Map.of("fileIds", List.of(fileId)));
    assertThat(msg.status()).isEqualTo(201);
    assertThat(msg.body().path("files").get(0).path("name").asString()).isEqualTo("brief.txt");
    assertThat(kofi.getForText("/api/v1/chat/files/" + fileId).text()).isEqualTo("hello file");
    assertThat(zed.getForText("/api/v1/chat/files/" + fileId).status()).isEqualTo(404);
    // someone else's upload can't be claimed
    var other = kofi.post("/api/v1/chat/channels/" + id + "/files?name=k.txt", "k".getBytes(StandardCharsets.UTF_8)).text("id");
    assertThat(ws.owner().post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "x", "fileIds", List.of(other))).status()).isEqualTo(400);
    assertThat(ws.owner().post("/api/v1/chat/channels/" + id + "/files?name=big.bin", new byte[10 * 1024 * 1024 + 1]).status()).isEqualTo(400);
  }
}
