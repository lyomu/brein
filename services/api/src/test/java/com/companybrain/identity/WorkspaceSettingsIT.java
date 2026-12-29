package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Workspace settings and the owner's security policy (ADR 0033 update). */
class WorkspaceSettingsIT extends IntegrationTest {

  private static Map<String, Object> general(String name) {
    var b = new HashMap<String, Object>();
    b.put("name", name);
    b.put("timeZone", "Africa/Lagos");
    b.put("weekStart", "sun");
    b.put("workingDays", List.of(1, 2, 3, 4));
    b.put("dayStart", "08:30");
    b.put("dayEnd", "16:30");
    b.put("defaultRole", "member");
    b.put("defaultLanguage", "en-US");
    return b;
  }

  private static Map<String, Object> security(boolean mfa, OffsetDateTime grace, int hours, Integer idle, List<String> ips) {
    var b = new HashMap<String, Object>();
    b.put("requireMfa", mfa);
    b.put("mfaGraceUntil", grace == null ? null : grace.toString());
    b.put("sessionHours", hours);
    b.put("idleMinutes", idle);
    b.put("ipAllow", ips);
    return b;
  }

  @Test
  void ownersChangeSettingsMembersReadThemAndEveryChangeIsAudited() {
    var ws = signUp("settings");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);

    var defaults = kofi.get("/api/v1/workspace/settings");
    assertThat(defaults.status()).isEqualTo(200);
    assertThat(defaults.text("timeZone")).isEqualTo("UTC");
    assertThat(defaults.body().path("canEdit").asBoolean()).isFalse();
    assertThat(kofi.put("/api/v1/workspace/settings", general("Kofi Co")).status()).isEqualTo(403);

    var saved = ws.owner().put("/api/v1/workspace/settings", general("Renamed Co"));
    assertThat(saved.status()).isEqualTo(200);
    assertThat(saved.text("name")).isEqualTo("Renamed Co");
    assertThat(saved.text("weekStart")).isEqualTo("sun");
    assertThat(saved.body().path("workingDays").toString()).isEqualTo("[1,2,3,4]");
    assertThat(kofi.get("/api/v1/workspace/settings").text("dayStart")).isEqualTo("08:30");
    assertThat(ws.owner().get("/api/v1/auth/me").body().path("tenant").path("name").asString()).isEqualTo("Renamed Co");

    var bad = general("Renamed Co");
    bad.put("timeZone", "Mars/Olympus");
    assertThat(ws.owner().put("/api/v1/workspace/settings", bad).text("code")).isEqualTo("invalid_time_zone");
    var owner = general("Renamed Co");
    owner.put("defaultRole", "owner");
    assertThat(ws.owner().put("/api/v1/workspace/settings", owner).text("code")).isEqualTo("invalid_role");

    var audit = ws.owner().get("/api/v1/audit?action=workspace.");
    assertThat(audit.body().toString()).contains("workspace.settings_changed", "Africa/Lagos");
  }

  @Test
  void theLogoIsAPictureCheckedByItsBytes() {
    var ws = signUp("logo");
    byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
    var up = ws.owner().post("/api/v1/workspace/logo", new Browser.Multipart("file", "logo.png", "image/png", png));
    assertThat(up.status()).isEqualTo(200);
    assertThat(up.body().path("hasLogo").asBoolean()).isTrue();
    var got = ws.owner().getForBytes("/api/v1/workspace/logo");
    assertThat(got.status()).isEqualTo(200);
    assertThat(got.bytes()).isEqualTo(png);
    byte[] svg = "<svg onload=alert(1)>".getBytes();
    var refused = ws.owner().post("/api/v1/workspace/logo", new Browser.Multipart("file", "logo.png", "image/png", svg));
    assertThat(refused.status()).isEqualTo(400);
    assertThat(ws.owner().delete("/api/v1/workspace/logo").body().path("hasLogo").asBoolean()).isFalse();
  }

  @Test
  void onlyAnOwnerSetsTheSecurityPolicyAndTheListOfPeopleWithoutTwoStepIsShown() {
    var ws = signUp("policy");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get("/api/v1/workspace/security").status()).isEqualTo(403);
    assertThat(kofi.put("/api/v1/workspace/security", security(true, null, 12, null, List.of())).status()).isEqualTo(403);
    var view = ws.owner().get("/api/v1/workspace/security");
    assertThat(view.status()).isEqualTo(200);
    assertThat(view.body().path("members").asInt()).isEqualTo(2);
    assertThat(view.body().path("withoutMfa").size()).isEqualTo(2);
    assertThat(ws.owner().put("/api/v1/workspace/security", security(false, null, 0, null, List.of())).text("code")).isEqualTo("invalid_session");
    assertThat(ws.owner().put("/api/v1/workspace/security", security(false, null, 12, null, List.of("not an ip"))).text("code")).isEqualTo("invalid_ip");
  }

  @Test
  void requiringTwoStepLetsPeopleReachOnlyTheirAccountUntilTheyTurnItOn() {
    var ws = signUp("mfareq");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    // A grace date in the future is a reminder only.
    var later = OffsetDateTime.now().plusDays(7);
    assertThat(ws.owner().put("/api/v1/workspace/security", security(true, later, 12, null, List.of())).status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/members").status()).isEqualTo(200);
    var notice = kofi.get("/api/v1/auth/me").body().path("mfaNotice");
    assertThat(notice.path("blocked").asBoolean()).isFalse();

    // Without a grace date it applies now.
    ws.owner().put("/api/v1/workspace/security", security(true, null, 12, null, List.of()));
    var blocked = kofi.get("/api/v1/members");
    assertThat(blocked.status()).isEqualTo(403);
    assertThat(blocked.text("code")).isEqualTo("mfa_required");
    assertThat(kofi.get("/api/v1/auth/me").body().path("mfaNotice").path("blocked").asBoolean()).isTrue();
    assertThat(kofi.get("/api/v1/workspace/settings").status()).isEqualTo(200);

    String secret = kofi.post("/api/v1/auth/mfa/setup", Map.of("password", "another long password")).text("secret");
    assertThat(kofi.post("/api/v1/auth/mfa/enable", Map.of("code", totpNow(secret))).status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/members").status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/auth/me").body().path("mfaNotice").isNull()
        || kofi.get("/api/v1/auth/me").body().path("mfaNotice").isMissingNode()).isTrue();
  }

  @Test
  void signingEveryoneOutKeepsOnlyTheCaller() {
    var ws = signUp("revoke");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(kofi.post("/api/v1/workspace/security/sign-out-everyone", Map.of()).status()).isEqualTo(403);
    assertThat(ws.owner().post("/api/v1/workspace/security/sign-out-everyone", Map.of()).status()).isEqualTo(200);
    assertThat(kofi.get("/api/v1/auth/me").status()).isEqualTo(401);
    assertThat(ws.owner().get("/api/v1/auth/me").status()).isEqualTo(200);
    assertThat(ws.owner().get("/api/v1/audit?action=workspace.sessions").body().toString()).contains("workspace.sessions_revoked");
  }

  @Test
  void theIpAllowListRefusesToLockTheOwnerOutAndStopsOtherAddresses() {
    var ws = signUp("iplist");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var lockout = ws.owner().put("/api/v1/workspace/security", security(false, null, 12, null, List.of("203.0.113.0/24")));
    assertThat(lockout.status()).isEqualTo(400);
    assertThat(lockout.text("code")).isEqualTo("would_lock_you_out");

    var saved = ws.owner().put("/api/v1/workspace/security", security(false, null, 12, null, List.of("127.0.0.1", "10.1.2.3/16")));
    assertThat(saved.status()).isEqualTo(200);
    assertThat(saved.body().path("ipAllow").toString()).contains("127.0.0.1", "10.1.0.0/16");
    assertThat(kofi.get("/api/v1/members").status()).isEqualTo(200);

    // The tests trust the proxy header, as production does behind its own proxy.
    var outside = kofi.withHeader("X-Forwarded-For", "198.51.100.7").get("/api/v1/members");
    assertThat(outside.status()).isEqualTo(403);
    assertThat(outside.text("code")).isEqualTo("ip_not_allowed");
    // That closed the company in this session: it now answers as one that doesn't exist (ADR 0052).
    assertThat(kofi.get("/api/v1/auth/me").status()).isEqualTo(404);
    var login = browser(ws.host()).withHeader("X-Forwarded-For", "198.51.100.7")
        .post("/api/v1/auth/login", Map.of("email", ws.email(), "password", ws.password()));
    assertThat(login.status()).isEqualTo(403);
  }

  @Test
  void theAuditLogNamesRecordsFiltersAndExports() {
    var ws = signUp("auditnames");
    invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var rows = ws.owner().get("/api/v1/audit?targetType=membership");
    assertThat(rows.status()).isEqualTo(200);
    assertThat(rows.body().toString()).contains("Kofi Mensah");
    var filters = ws.owner().get("/api/v1/audit/filters");
    assertThat(filters.body().path("areas").toString()).contains("invitation");
    var future = ws.owner().get("/api/v1/audit?from=" + OffsetDateTime.now().plusDays(1).toString().replace("+", "%2B"));
    assertThat(future.body().size()).isZero();
    var csv = ws.owner().getForText("/api/v1/audit/export.csv");
    assertThat(csv.status()).isEqualTo(200);
    assertThat(csv.text()).startsWith("When,Who,Action").contains("Kofi Mensah");
    assertThat(ws.owner().get("/api/v1/audit?action=audit.exported").body().size()).isEqualTo(1);
  }
}
