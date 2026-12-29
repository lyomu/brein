package com.companybrain.integrations;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;

/** Sign-in, sealed tokens, scopes, signed webhooks, sync health, calendar sync and messages, against a stand-in server (ADR 0025). */
@TestPropertySource(properties = "cb.automation.allow-private-webhooks=true")
class IntegrationsIT extends IntegrationTest {
  private static final StandIn OUTSIDE;
  @Autowired TenantDirectory tenantDirectory;
  @Autowired Integrations integrations;

  static {
    try {
      OUTSIDE = new StandIn();
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }

  @DynamicPropertySource
  static void providers(DynamicPropertyRegistry r) {
    for (String p : List.of("google", "github", "slack")) {
      String k = "cb.integrations.providers." + p + ".";
      r.add(k + "client-id", () -> "test-client");
      r.add(k + "client-secret", () -> "test-secret");
      r.add(k + "auth-url", () -> OUTSIDE.base + "/" + p + "/authorize");
      r.add(k + "token-url", () -> OUTSIDE.base + "/" + p + "/token");
      r.add(k + "api-base", () -> OUTSIDE.base + "/" + p);
    }
  }

  @AfterAll
  static void stop() {
    OUTSIDE.stop();
  }

  @BeforeEach
  void reset() {
    OUTSIDE.calendar.clear();
    OUTSIDE.rawItems.clear();
    OUTSIDE.instances.clear();
    OUTSIDE.bodies.clear();
    OUTSIDE.requests.clear();
    OUTSIDE.tokenGrants.clear();
    OUTSIDE.tokenClients.clear();
    OUTSIDE.revoked.clear();
    OUTSIDE.slackPosts.clear();
    OUTSIDE.teamsPosts.clear();
    OUTSIDE.failCalendar = false;
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  /** Runs the whole sign-in as the given person and returns the connection's id. */
  private String connect(Browser who, String provider, String code) {
    String url = who.post("/api/v1/integrations/" + provider + "/connect", Map.of()).text("url");
    String state = java.util.regex.Pattern.compile("[?&]state=([^&]+)").matcher(url).results().findFirst().orElseThrow().group(1);
    who.get("/api/v1/integrations/callback/" + provider + "?code=" + code + "&state=" + state);
    assertThat(who.lastLocation()).contains("connected=" + provider);
    for (var p : who.get("/api/v1/integrations").body()) {
      if (p.path("id").asString().equals(provider) && p.path("connections").size() > 0) return p.path("connections").get(0).path("id").asString();
    }
    throw new AssertionError("not connected");
  }

  private static String iso(Instant t) {
    return t.truncatedTo(ChronoUnit.SECONDS).toString();
  }

  @Test
  void signInIsSingleUseBoundToThePersonAndTokensAreSealed() throws Exception {
    var ws = signUp("int-conn");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    String url = ws.owner().post("/api/v1/integrations/google/connect", Map.of()).text("url");
    assertThat(url).contains("code_challenge=").contains("code_challenge_method=S256").contains("scope=").contains("redirect_uri=").contains(ws.slug());
    String state = java.util.regex.Pattern.compile("[?&]state=([^&]+)").matcher(url).results().findFirst().orElseThrow().group(1);

    // someone else can't finish a sign-in they didn't start
    kofi.get("/api/v1/integrations/callback/google?code=good-code&state=" + state);
    assertThat(kofi.lastLocation()).contains("error=");
    // the state was used up by that attempt, so a replay by the right person fails too
    ws.owner().get("/api/v1/integrations/callback/google?code=good-code&state=" + state);
    assertThat(ws.owner().lastLocation()).contains("error=");

    String id = connect(ws.owner(), "google", "good-code");
    assertThat(OUTSIDE.tokenGrants).contains("authorization_code:good-code:pkce");
    var shown = ws.owner().get("/api/v1/integrations").body().toString();
    assertThat(shown).contains("amara@example.test").doesNotContain("at-1").doesNotContain("rt-1");
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery("select access_token, refresh_token from integrations where id = '" + id + "'")) {
      rs.next();
      assertThat(rs.getString(1)).isNotBlank().doesNotContain("at-1");
      assertThat(rs.getString(2)).isNotBlank().doesNotContain("rt-1");
    }
    // a provider that refuses the code leaves nothing connected
    String bad = ws.owner().post("/api/v1/integrations/github/connect", Map.of()).text("url");
    String badState = java.util.regex.Pattern.compile("[?&]state=([^&]+)").matcher(bad).results().findFirst().orElseThrow().group(1);
    ws.owner().get("/api/v1/integrations/callback/github?code=bad-code&state=" + badState);
    assertThat(ws.owner().lastLocation()).contains("error=");
  }

  @Test
  void whoMayConnectWhatAndWhoSeesWhat() {
    var ws = signUp("int-perm");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "gus@" + ws.slug() + ".example.com", "guest", null);
    assertThat(guest.get("/api/v1/integrations").status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/integrations/microsoft/connect", Map.of()).status()).isEqualTo(409); // not set up on this installation
    assertThat(kofi.post("/api/v1/integrations/slack/connect", Map.of()).status()).isEqualTo(403);          // workspace tools are for managers
    assertThat(kofi.post("/api/v1/integrations/teams/webhook", Map.of("url", OUTSIDE.base + "/teams-hook")).status()).isEqualTo(403);

    String mine = connect(kofi, "google", "good-code");
    // the owner (a manager) sees it; another member doesn't, and can't sync, read its log or disconnect it
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    assertThat(zed.get("/api/v1/integrations").body().toString()).doesNotContain(mine);
    assertThat(zed.post("/api/v1/integrations/" + mine + "/sync", Map.of()).status()).isEqualTo(404);
    assertThat(zed.get("/api/v1/integrations/" + mine + "/log").status()).isEqualTo(404);
    assertThat(zed.delete("/api/v1/integrations/" + mine).status()).isEqualTo(404);
    assertThat(ws.owner().get("/api/v1/integrations").body().toString()).contains(mine);
    assertThat(ws.owner().post("/api/v1/integrations/" + mine + "/sync", Map.of()).status()).isEqualTo(404); // a calendar sync is the account owner's
    var gone = ws.owner().delete("/api/v1/integrations/" + mine);
    assertThat(gone.status()).isEqualTo(200);
    assertThat(gone.text("atProvider")).isEqualTo("revoked");
    assertThat(OUTSIDE.revoked).contains("google:rt-1"); // the refresh token, which withdraws the whole grant
  }

  @Test
  void aWorkspaceCanSetUpItsOwnAppWhoseSecretIsSealedAndNeverShown() throws Exception {
    var ws = signUp("int-app");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var before = provider(ws.owner(), "google");
    assertThat(before.path("setup").asString()).isEqualTo("installation");
    assertThat(before.path("canSetUp").asBoolean()).isTrue();
    // One callback for every company (ADR 0052): the company travels in the state.
    assertThat(before.path("redirectUri").asString()).isEqualTo("http://app.localhost:3000/api/v1/integrations/callback/google");
    assertThat(before.path("scopes").asString()).isNotBlank();
    // members neither set it up nor see the setup details
    assertThat(kofi.put("/api/v1/integrations/google/app", Map.of("clientId", "x", "clientSecret", "y")).status()).isEqualTo(403);
    assertThat(provider(kofi, "google").path("canSetUp").asBoolean()).isFalse();
    assertThat(provider(kofi, "google").path("redirectUri").isNull()).isTrue();
    // a client id with spaces, a first save without a secret, and Teams are refused
    assertThat(ws.owner().put("/api/v1/integrations/google/app", Map.of("clientId", "two words", "clientSecret", "s")).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/integrations/google/app", Map.of("clientId", "ws-client")).status()).isEqualTo(400);
    assertThat(ws.owner().put("/api/v1/integrations/teams/app", Map.of("clientId", "a", "clientSecret", "b")).status()).isEqualTo(400);

    var saved = ws.owner().put("/api/v1/integrations/google/app", Map.of("clientId", "ws-client", "clientSecret", "ws-secret-1"));
    assertThat(saved.status()).isEqualTo(200);
    assertThat(saved.body().toString()).contains("ws-client").doesNotContain("ws-secret-1");
    assertThat(provider(ws.owner(), "google").path("setup").asString()).isEqualTo("workspace");
    try (var c = ownerConnection(); var st = c.createStatement(); var rs = st.executeQuery("select client_secret from integration_apps where provider = 'google'")) {
      rs.next();
      assertThat(rs.getString(1)).isNotBlank().doesNotContain("ws-secret-1");
    }
    // sign-in and the token exchange use the workspace's app
    String url = ws.owner().post("/api/v1/integrations/google/connect", Map.of()).text("url");
    assertThat(url).contains("client_id=ws-client");
    String id = connect(ws.owner(), "google", "good-code");
    assertThat(OUTSIDE.tokenClients).contains("ws-client:ws-secret-1");
    // a change without a secret keeps the saved one
    ws.owner().put("/api/v1/integrations/google/app", Map.of("clientId", "ws-client-2"));
    ws.owner().post("/api/v1/integrations/" + id + "/sync", Map.of());
    // the token is still fresh, so to see the kept secret, make the next call refresh it
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update integrations set expires_at = now() - interval '1 minute' where id = '" + id + "'");
    }
    ws.owner().post("/api/v1/integrations/" + id + "/sync", Map.of());
    assertThat(OUTSIDE.tokenClients).contains("ws-client-2:ws-secret-1");
    // removing it falls back to the installation's app
    var removed = ws.owner().delete("/api/v1/integrations/google/app");
    assertThat(removed.status()).isEqualTo(200);
    assertThat(provider(ws.owner(), "google").path("setup").asString()).isEqualTo("installation");
    // Microsoft has no installation app here: once the workspace adds one it can be connected
    assertThat(provider(ws.owner(), "microsoft").path("setup").asString()).isEqualTo("none");
    ws.owner().put("/api/v1/integrations/microsoft/app", Map.of("clientId", "ms-client", "clientSecret", "ms-secret"));
    assertThat(provider(ws.owner(), "microsoft").path("configured").asBoolean()).isTrue();
    assertThat(ws.owner().post("/api/v1/integrations/microsoft/connect", Map.of()).text("url")).contains("client_id=ms-client");
  }

  @Test
  void disconnectingWithdrawsTheGrantAtGitHubAndSlack() {
    var ws = signUp("int-revoke");
    String gh = connect(ws.owner(), "github", "good-code");
    assertThat(ws.owner().delete("/api/v1/integrations/" + gh).text("atProvider")).isEqualTo("revoked");
    assertThat(OUTSIDE.revoked).contains("github:gh-1:test-client:test-secret");
    String slack = connect(ws.owner(), "slack", "good-code");
    assertThat(ws.owner().delete("/api/v1/integrations/" + slack).text("atProvider")).isEqualTo("revoked");
    assertThat(OUTSIDE.revoked).contains("slack:xoxb-test");
  }

  private static tools.jackson.databind.JsonNode provider(Browser who, String id) {
    for (var p : who.get("/api/v1/integrations").body()) if (p.path("id").asString().equals(id)) return p;
    throw new AssertionError("no provider " + id);
  }

  @Test
  void calendarSyncGoesBothWaysAndOutsideWinsAConflict() {
    var ws = signUp("int-cal");
    Browser me = ws.owner();
    String id = connect(me, "google", "good-code");
    Instant day = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);
    OUTSIDE.put("g-1", "Design review", iso(day), iso(day.plusSeconds(3600)));
    var local = me.post("/api/v1/calendar/events", Map.of("title", "Planning", "startsAt", iso(day.plusSeconds(7200)), "endsAt", iso(day.plusSeconds(10800))));
    assertThat(local.status()).isEqualTo(201);
    String planningId = local.text("id");

    var first = me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body();
    assertThat(first.path("summary").asString()).contains("Pulled 1 new").contains("pushed 1 new");
    assertThat(OUTSIDE.calendar.values().stream().map(e -> e[0]).toList()).contains("Planning");
    var mine = me.get("/api/v1/calendar/events?from=" + iso(day.minusSeconds(3600)) + "&to=" + iso(day.plusSeconds(20000))).body().toString();
    assertThat(mine).contains("Design review").contains("Planning");
    // a second sync with nothing changed does nothing
    assertThat(me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("summary").asString()).contains("Pulled 0 new, 0 changed, 0 removed; pushed 0 new, 0 changed, 0 removed");

    // changed outside → copied here
    OUTSIDE.put("g-1", "Design review v2", iso(day), iso(day.plusSeconds(3600)));
    assertThat(me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("summary").asString()).contains("1 changed");
    assertThat(me.get("/api/v1/calendar/events?from=" + iso(day.minusSeconds(3600)) + "&to=" + iso(day.plusSeconds(20000))).body().toString()).contains("Design review v2");

    // changed here → copied outside
    me.patch("/api/v1/calendar/events/" + planningId, Map.of("title", "Planning (moved)"));
    assertThat(me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("summary").asString()).contains("pushed 0 new, 1 changed");
    assertThat(OUTSIDE.calendar.values().stream().map(e -> e[0]).toList()).contains("Planning (moved)");

    // changed on both sides → the outside copy wins, and the summary says so
    me.patch("/api/v1/calendar/events/" + planningId, Map.of("title", "Planning (local)"));
    String ext = OUTSIDE.calendar.entrySet().stream().filter(e -> e.getValue()[0].equals("Planning (moved)")).findFirst().orElseThrow().getKey();
    OUTSIDE.put(ext, "Planning (outside)", iso(day.plusSeconds(7200)), iso(day.plusSeconds(10800)));
    assertThat(me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("summary").asString()).contains("changed on both sides");
    assertThat(me.get("/api/v1/calendar/events/" + planningId).body().path("title").asString()).isEqualTo("Planning (outside)");

    // deleted outside → deleted here; deleted here → deleted outside
    OUTSIDE.calendar.remove("g-1");
    assertThat(me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("summary").asString()).contains("1 removed");
    assertThat(me.get("/api/v1/calendar/events?from=" + iso(day.minusSeconds(3600)) + "&to=" + iso(day.plusSeconds(20000))).body().toString()).doesNotContain("Design review");
    me.delete("/api/v1/calendar/events/" + planningId);
    assertThat(me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("summary").asString()).contains("pushed 0 new, 0 changed, 1 removed");
    assertThat(OUTSIDE.calendar).isEmpty();
  }

  @Test
  void expiredTokensRefreshAndFailuresShowAsHealth() throws Exception {
    var ws = signUp("int-health");
    Browser me = ws.owner();
    String id = connect(me, "google", "good-code");
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update integrations set expires_at = now() - interval '1 hour' where id = '" + id + "'");
    }
    assertThat(me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("connection").path("status").asString()).isEqualTo("connected");
    assertThat(OUTSIDE.tokenGrants).contains("refresh_token:rt-1:nopkce");

    OUTSIDE.failCalendar = true;
    var one = me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("connection");
    assertThat(one.path("status").asString()).isEqualTo("degraded");
    assertThat(one.path("failures").asInt()).isEqualTo(1);
    assertThat(one.path("lastError").asString()).contains("500");
    me.post("/api/v1/integrations/" + id + "/sync", Map.of());
    var three = me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("connection");
    assertThat(three.path("status").asString()).isEqualTo("error");
    assertThat(three.toString()).doesNotContain("at-2");
    OUTSIDE.failCalendar = false;
    var healed = me.post("/api/v1/integrations/" + id + "/sync", Map.of()).body().path("connection");
    assertThat(healed.path("status").asString()).isEqualTo("connected");
    assertThat(healed.path("failures").asInt()).isZero();
    assertThat(me.get("/api/v1/integrations/" + id + "/log").body().toString()).contains("\"ok\":false").contains("sync");
  }

  @Test
  void aConnectionMadeWithoutCalendarAccessIsToldToReconnect() {
    var ws = signUp("int-scope");
    String id = connect(ws.owner(), "google", "limited-code");
    var r = ws.owner().post("/api/v1/integrations/" + id + "/sync", Map.of());
    assertThat(r.status()).isEqualTo(409);
    assertThat(r.body().path("code").asString()).isEqualTo("missing_scope");
  }

  private int signed(String host, String id, String body, Map<String, String> headers) throws Exception {
    var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + com.companybrain.support.Browser.pathFor(com.companybrain.support.Browser.companyOf(host), "/api/v1/webhooks/integrations/" + id, false)))
        .header("X-Forwarded-Host", com.companybrain.support.Browser.hostFor(host))
        .header("content-type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body));
    headers.forEach(b::header);
    return HttpClient.newHttpClient().send(b.build(), HttpResponse.BodyHandlers.discarding()).statusCode();
  }

  private static String hmac(String secret, String data) throws Exception {
    var mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
  }

  @Test
  void webhooksMustBeSignedWithTheSecretOfThatConnection() throws Exception {
    var ws = signUp("int-hook");
    Browser me = ws.owner();
    String gh = connect(me, "github", "good-code");
    // nothing is accepted before a secret is saved
    assertThat(signed(ws.host(), gh, "{}", Map.of())).isEqualTo(404);
    var setup = me.post("/api/v1/integrations/" + gh + "/webhook", Map.of("secret", "hook-secret-1")).body();
    assertThat(setup.path("url").asString()).isEqualTo("http://app.localhost:3000/api/v1/w/" + ws.slug() + "/webhooks/integrations/" + gh);
    String body = "{\"zen\":\"keep it logically awesome\"}";
    assertThat(signed(ws.host(), gh, body, Map.of("X-Hub-Signature-256", "sha256=" + hmac("hook-secret-1", body), "X-GitHub-Event", "ping"))).isEqualTo(200);
    assertThat(signed(ws.host(), gh, body, Map.of("X-Hub-Signature-256", "sha256=" + hmac("wrong-secret", body)))).isEqualTo(401);
    assertThat(signed(ws.host(), gh, body, Map.of())).isEqualTo(401);
    // another workspace can't use this connection's address
    var other = signUp("int-hook2");
    assertThat(signed(other.host(), gh, body, Map.of("X-Hub-Signature-256", "sha256=" + hmac("hook-secret-1", body)))).isEqualTo(404);
    var log = me.get("/api/v1/integrations/" + gh + "/log").body().toString();
    assertThat(log).contains("Accepted event ping").contains("Rejected");

    // Slack: signature with a timestamp, and the challenge handshake
    String sl = connect(me, "slack", "good-code");
    me.post("/api/v1/integrations/" + sl + "/webhook", Map.of("secret", "slack-signing-1"));
    String challenge = "{\"type\":\"url_verification\",\"challenge\":\"abc123\"}";
    String ts = String.valueOf(Instant.now().getEpochSecond());
    String sig = "v0=" + hmac("slack-signing-1", "v0:" + ts + ":" + challenge);
    assertThat(signed(ws.host(), sl, challenge, Map.of("X-Slack-Request-Timestamp", ts, "X-Slack-Signature", sig))).isEqualTo(200);
    String old = String.valueOf(Instant.now().getEpochSecond() - 3600);
    assertThat(signed(ws.host(), sl, challenge, Map.of("X-Slack-Request-Timestamp", old, "X-Slack-Signature", "v0=" + hmac("slack-signing-1", "v0:" + old + ":" + challenge)))).isEqualTo(401);
    assertThat(signed(ws.host(), sl, challenge, Map.of("X-Slack-Request-Timestamp", ts, "X-Slack-Signature", "v0=deadbeef"))).isEqualTo(401);
  }

  @Test
  void slackAndTeamsMessagesGoOutThroughTheWorkflowBuilderAndTheTestButton() throws Exception {
    var ws = signUp("int-msg");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser me = ws.owner();
    assertThat(me.post("/api/v1/integrations/slack/test-message", Map.of("channel", "C1", "text", "hi")).status()).isEqualTo(409); // not connected yet
    connect(me, "slack", "good-code");
    assertThat(kofi.post("/api/v1/integrations/slack/test-message", Map.of("channel", "C1", "text", "hi")).status()).isEqualTo(403);
    assertThat(me.post("/api/v1/integrations/slack/test-message", Map.of("channel", "C1", "text", "Hello team")).status()).isEqualTo(200);
    assertThat(OUTSIDE.slackPosts.get(0)).contains("Hello team").contains("C1");

    assertThat(me.post("/api/v1/integrations/teams/webhook", Map.of("url", "ftp://nope")).status()).isEqualTo(400);
    assertThat(me.post("/api/v1/integrations/teams/webhook", Map.of("url", OUTSIDE.base + "/teams-hook/abc")).status()).isEqualTo(200);
    assertThat(me.post("/api/v1/integrations/teams/test-message", Map.of("text", "Hello Teams")).status()).isEqualTo(200);
    assertThat(OUTSIDE.teamsPosts.get(0)).contains("Hello Teams");
    assertThat(me.get("/api/v1/integrations").body().toString()).doesNotContain("teams-hook/abc");

    // a workflow rule sends a message once the task is saved
    String p = me.post("/api/v1/work/projects", Map.of("key", "MSG", "name", "Messages")).text("id");
    var rule = me.post("/api/v1/automation/rules", Map.of("name", "Tell Slack", "trigger", "task.created", "conditions", List.of(),
        "actions", List.of(Map.of("type", "send_chat_message", "provider", "slack", "channel", "C9", "text", "New task: {{title}}"))));
    assertThat(rule.status()).isEqualTo(201);
    me.post("/api/v1/work/projects/" + p + "/tasks", Map.of("title", "Ship the thing"));
    assertThat(OUTSIDE.slackPosts.stream().anyMatch(s -> s.contains("New task: Ship the thing") && s.contains("C9"))).isTrue();
  }

  @Test
  void theWorkerSyncsOnItsOwnAndRepeatingAndAllDayEventsGoBothWays() {
    var ws = signUp("int-series");
    Browser me = ws.owner();
    var tenant = tenantDirectory.findBySlug(ws.slug()).orElseThrow().id();
    connect(me, "google", "good-code");
    java.time.LocalDate monday = java.time.LocalDate.now(java.time.ZoneOffset.UTC).plusWeeks(2).with(java.time.DayOfWeek.MONDAY);
    String at9 = monday + "T09:00:00Z";
    String at10 = monday + "T10:00:00Z";
    OUTSIDE.rawItems.put("g-weekly", "{\"summary\":\"Weekly sync\",\"status\":\"confirmed\",\"start\":{\"dateTime\":\"" + at9
        + "\",\"timeZone\":\"UTC\"},\"end\":{\"dateTime\":\"" + at10 + "\",\"timeZone\":\"UTC\"},\"recurrence\":[\"RRULE:FREQ=WEEKLY;COUNT=3\"]}");
    OUTSIDE.rawItems.put("g-offsite", "{\"summary\":\"Offsite\",\"status\":\"confirmed\",\"start\":{\"date\":\"" + monday.plusDays(1)
        + "\"},\"end\":{\"date\":\"" + monday.plusDays(2) + "\"}}");
    OUTSIDE.rawItems.put("g-odd", "{\"summary\":\"Odd rule\",\"status\":\"confirmed\",\"start\":{\"dateTime\":\"" + monday + "T14:00:00Z\"},"
        + "\"end\":{\"dateTime\":\"" + monday + "T15:00:00Z\"},\"recurrence\":[\"RRULE:FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=2\"]}");
    OUTSIDE.instances.put("g-odd", "[{\"id\":\"g-odd_1\",\"etag\":\"e1\",\"summary\":\"Odd rule\",\"status\":\"confirmed\",\"start\":{\"dateTime\":\""
        + monday + "T14:00:00Z\"},\"end\":{\"dateTime\":\"" + monday + "T15:00:00Z\"}}]");
    var daily = new java.util.HashMap<String, Object>(Map.of("title", "Local stand-up", "startsAt", monday.plusDays(3) + "T08:00:00Z",
        "endsAt", monday.plusDays(3) + "T08:15:00Z"));
    daily.put("recurrence", Map.of("freq", "daily", "interval", 1, "count", 2));
    assertThat(me.post("/api/v1/calendar/events", daily).status()).isEqualTo(201);
    assertThat(me.post("/api/v1/calendar/events", Map.of("title", "Holiday", "startsAt", monday.plusDays(4) + "T00:00:00Z",
        "endsAt", monday.plusDays(5) + "T00:00:00Z", "allDay", true)).status()).isEqualTo(201);

    assertThat(TenantContext.callAs(tenant, integrations::autoSync)).isEqualTo(1);

    var feed = me.get("/api/v1/calendar/events?from=" + monday + "T00:00:00Z&to=" + monday.plusWeeks(4) + "T00:00:00Z").body();
    var weekly = new java.util.ArrayList<String>();
    feed.forEach(e -> {
      if (e.path("title").asString().equals("Weekly sync")) weekly.add(e.path("startsAt").asString());
    });
    assertThat(weekly).hasSize(3);
    assertThat(feed.toString()).contains("Odd rule");
    boolean offsiteAllDay = false;
    for (var e : feed) if (e.path("title").asString().equals("Offsite")) offsiteAllDay = e.path("allDay").asBoolean();
    assertThat(offsiteAllDay).isTrue();

    String sent = String.join("\n", OUTSIDE.bodies.values());
    assertThat(sent).contains("RRULE:FREQ=DAILY").contains("COUNT=2").contains("\"date\":\"" + monday.plusDays(4) + "\"");

    var google = me.get("/api/v1/integrations").body().toString();
    assertThat(google).contains("lastAutoSync").contains("dates came in one by one");
  }
}
