package com.companybrain.storage;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.meetings.Transcripts;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Chat files go to an S3-compatible store and audio goes to a speech-to-text service, both here stand-in servers (ADR 0032). */
class ObjectStoreAndAudioIT extends IntegrationTest {
  private static final Map<String, byte[]> OBJECTS = new ConcurrentHashMap<>();
  private static final List<String> AUTH = new CopyOnWriteArrayList<>();
  private static final List<String> SPEECH = new CopyOnWriteArrayList<>();
  private static final HttpServer S3 = start("/", ex -> {
    String auth = ex.getRequestHeaders().getFirst("Authorization");
    AUTH.add(auth == null ? "none" : auth);
    String path = ex.getRequestURI().getRawPath();
    byte[] out = new byte[0];
    int status = 200;
    switch (ex.getRequestMethod()) {
      case "PUT" -> { byte[] body = ex.getRequestBody().readAllBytes(); if (path.chars().filter(c -> c == '/').count() > 1) OBJECTS.put(path, body); }
      case "GET" -> { var o = OBJECTS.get(path); if (o == null) status = 404; else out = o; }
      case "DELETE" -> { OBJECTS.remove(path); status = 204; }
      default -> status = 405;
    }
    ex.sendResponseHeaders(status, status == 204 ? -1 : out.length);
    if (status != 204) ex.getResponseBody().write(out);
    ex.close();
  });
  private static final HttpServer STT = start("/v1/audio/transcriptions", ex -> {
    String type = ex.getRequestHeaders().getFirst("Content-Type");
    String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.ISO_8859_1);
    SPEECH.add(type + "|" + (body.contains("name=\"model\"") ? "model" : "") + "|" + (body.contains("fake-audio-bytes") ? "audio" : ""));
    byte[] out = "{\"text\":\"Amara: we ship on Friday. Kofi: agreed.\"}".getBytes(StandardCharsets.UTF_8);
    ex.getResponseHeaders().add("Content-Type", "application/json");
    ex.sendResponseHeaders(200, out.length);
    ex.getResponseBody().write(out);
    ex.close();
  });

  @Autowired Transcripts transcripts;

  private static HttpServer start(String context, com.sun.net.httpserver.HttpHandler handler) {
    try {
      var s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      s.createContext(context, handler);
      s.start();
      return s;
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  @DynamicPropertySource
  static void stores(DynamicPropertyRegistry r) {
    r.add("cb.storage.endpoint", () -> "http://127.0.0.1:" + S3.getAddress().getPort());
    r.add("cb.storage.access-key", () -> "testkey");
    r.add("cb.storage.secret-key", () -> "testsecret");
    r.add("cb.transcription.url", () -> "http://127.0.0.1:" + STT.getAddress().getPort() + "/v1");
  }

  @AfterAll
  static void stop() {
    S3.stop(0);
    STT.stop(0);
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  @Test
  void aChatFileLivesInTheStoreNotTheDatabaseAndStillFollowsChannelAccess() throws Exception {
    var ws = signUp("objstore");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String id = ws.owner().post("/api/v1/chat/channels", Map.of("name", "design", "isPrivate", true, "memberIds", List.of(membershipOf(kofi)))).text("id");
    var up = ws.owner().post("/api/v1/chat/channels/" + id + "/files?name=brief.txt&type=text/plain", "hello store".getBytes(StandardCharsets.UTF_8));
    assertThat(up.status()).isEqualTo(201);
    String fileId = up.text("id");

    // the bytes are in the store, signed requests only, and not in the database
    assertThat(OBJECTS.keySet()).anyMatch(k -> k.endsWith("/chat/" + fileId));
    assertThat(AUTH).isNotEmpty().allMatch(a -> a.startsWith("AWS4-HMAC-SHA256 Credential=testkey/"));
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery("select data is null, storage_key from chat_files where id = '" + fileId + "'")) {
      assertThat(rs.next()).isTrue();
      assertThat(rs.getBoolean(1)).isTrue();
      assertThat(rs.getString(2)).endsWith("/chat/" + fileId);
    }

    // access rules are unchanged: unattached files 404, attached files follow the channel
    assertThat(ws.owner().getForText("/api/v1/chat/files/" + fileId).status()).isEqualTo(404);
    ws.owner().post("/api/v1/chat/channels/" + id + "/messages", Map.of("body", "see file", "fileIds", List.of(fileId)));
    assertThat(kofi.getForText("/api/v1/chat/files/" + fileId).text()).isEqualTo("hello store");
    assertThat(zed.getForText("/api/v1/chat/files/" + fileId).status()).isEqualTo(404);
    assertThat(zed.post("/api/v1/chat/channels/" + id + "/files?name=x.txt", "x".getBytes(StandardCharsets.UTF_8)).status()).isEqualTo(404);

    // deleting the message removes the object
    String messageId = ws.owner().get("/api/v1/chat/channels/" + id + "/messages").body().get(0).path("id").asString();
    assertThat(ws.owner().delete("/api/v1/chat/messages/" + messageId).status()).isIn(200, 204);
    assertThat(OBJECTS.keySet()).noneMatch(k -> k.endsWith("/chat/" + fileId));
  }

  @Test
  void audioIsTranscribedOnlyAfterEveryoneAgreedAndOnlyTheTextIsKept() throws Exception {
    var ws = signUp("audio");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var ev = ws.owner().post("/api/v1/calendar/events", Map.of("title", "Launch sync", "startsAt", "2026-03-10T09:00:00Z", "endsAt", "2026-03-10T10:00:00Z", "attendeeIds", List.of(membershipOf(kofi))));
    String id = ws.owner().post("/api/v1/meetings", Map.of("eventId", ev.text("id"))).text("id");
    String base = "/api/v1/meetings/" + id + "/transcript";
    byte[] audio = "fake-audio-bytes".getBytes(StandardCharsets.UTF_8);

    SPEECH.clear();
    var early = ws.owner().post(base + "/audio?name=sync.wav&type=audio/wav", audio);
    assertThat(early.status()).isEqualTo(409);
    assertThat(early.body().path("code").asString()).isEqualTo("consent_missing");
    assertThat(SPEECH).as("nothing is sent to the speech service before consent").isEmpty();

    ws.owner().put(base + "/consent", Map.of("granted", true));
    kofi.put(base + "/consent", Map.of("granted", true));
    assertThat(kofi.post(base + "/audio?name=sync.wav", audio).status()).isEqualTo(403);
    var ok = ws.owner().post(base + "/audio?name=sync.wav&type=audio/wav", audio);
    assertThat(ok.status()).isIn(200, 201);
    assertThat(ok.body().path("text").asString()).contains("we ship on Friday");
    assertThat(SPEECH).hasSize(1);
    assertThat(SPEECH.get(0)).startsWith("multipart/form-data; boundary=").endsWith("|model|audio");
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery("select source from meeting_transcripts")) {
      assertThat(rs.next()).isTrue();
      assertThat(rs.getString(1)).isEqualTo("audio");
    }
  }

  @Test
  void transcriptsOlderThanTheRetentionPeriodAreDeleted() throws Exception {
    var ws = signUp("retain");
    var ev = ws.owner().post("/api/v1/calendar/events", Map.of("title", "Solo", "startsAt", "2026-03-10T09:00:00Z", "endsAt", "2026-03-10T10:00:00Z", "attendeeIds", List.<String>of()));
    String id = ws.owner().post("/api/v1/meetings", Map.of("eventId", ev.text("id"))).text("id");
    String base = "/api/v1/meetings/" + id + "/transcript";
    ws.owner().put(base + "/consent", Map.of("granted", true));
    assertThat(ws.owner().post(base, Map.of("text", "We agreed to hire.")).status()).isEqualTo(201);

    UUIDHolder.tenant = tenantId(ws.slug());
    int fresh = com.companybrain.shared.TenantContext.callAs(UUIDHolder.tenant, () -> transcripts.purgeOlderThan(90));
    assertThat(fresh).isZero();
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update meeting_transcripts set created_at = now() - interval '91 days' where meeting_id = '" + id + "'");
    }
    int purged = com.companybrain.shared.TenantContext.callAs(UUIDHolder.tenant, () -> transcripts.purgeOlderThan(90));
    assertThat(purged).isEqualTo(1);
    assertThat(ws.owner().get(base).body().path("hasTranscript").asBoolean()).isFalse();
  }

  private static final class UUIDHolder { static java.util.UUID tenant; }

  @Autowired com.companybrain.tenancy.TenantDirectory directory;

  private java.util.UUID tenantId(String slug) {
    return directory.findBySlug(slug).orElseThrow().id();
  }
}
