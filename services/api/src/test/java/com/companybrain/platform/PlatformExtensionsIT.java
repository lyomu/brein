package com.companybrain.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.sql.SQLException;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * Stage 6 of the platform console on our own cloud (ADR 0043): revenue from saved days and subscription events, licences
 * recorded from the offline tool, check-ins from installs, releases, and custom domains up to proving ownership.
 */
@TestPropertySource(properties = {
    "cb.platform.bootstrap-email=extensions-owner@companybrain.test",
    "cb.platform.bootstrap-password=a long platform password",
    "cb.platform.require-mfa=false"})
class PlatformExtensionsIT extends IntegrationTest {
  private static final String WHY = "Agreed with the customer";
  static final KeyPair VENDOR = keys();

  @MockitoBean Mailer mailer;
  @MockitoBean CustomDomains.DnsTxt dns;

  @DynamicPropertySource
  static void vendorKey(DynamicPropertyRegistry r) {
    r.add("cb.licence.public-key", () -> Base64.getEncoder().encodeToString(VENDOR.getPublic().getEncoded()));
  }

  static KeyPair keys() {
    try {
      return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  static String licence(KeyPair kp, String customer, int seats, String expires) {
    try {
      byte[] payload = ("{\"customer\":\"" + customer + "\",\"seats\":" + seats + ",\"expires\":\"" + expires + "\"}").getBytes(StandardCharsets.UTF_8);
      var s = Signature.getInstance("Ed25519");
      s.initSign(kp.getPrivate());
      s.update(payload);
      var b64 = Base64.getUrlEncoder().withoutPadding();
      return b64.encodeToString(payload) + "." + b64.encodeToString(s.sign());
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  private Browser platform() {
    var b = browser("admin.localhost:3000");
    assertThat(b.post("/api/v1/platform/auth/login", Map.of("email", "extensions-owner@companybrain.test", "password", "a long platform password")).text("next"))
        .isEqualTo("done");
    return b;
  }

  private String idOf(Workspace ws) {
    return ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString();
  }

  private void sql(String statement, Object... params) throws SQLException {
    try (var c = ownerConnection(); var st = c.prepareStatement(statement)) {
      for (int i = 0; i < params.length; i++) st.setObject(i + 1, params[i]);
      st.executeUpdate();
    }
  }

  private Browser.Response checkIn(String token, Map<String, Object> body) {
    var b = browser("localhost");
    return token == null ? b.post("/api/v1/webhooks/install-check-in", body) : b.postWithHeader("/api/v1/webhooks/install-check-in", body, "X-Check-In-Token", token);
  }

  // ---- Revenue -------------------------------------------------------------------------------------

  @Test
  void revenueCountsLiveSubscriptionsByPlanAndTheMonthsEvents() throws SQLException {
    var p = platform();
    String plan = unique("rv");
    assertThat(p.post("/api/v1/platform/plans", Map.of("key", plan, "name", "Revenue " + plan, "seatPriceCents", 1000, "reason", WHY)).status()).isEqualTo(201);
    var paying = signUp("rv-pay");
    var leaving = signUp("rv-left");
    for (var ws : List.of(paying, leaving)) {
      UUID id = UUID.fromString(idOf(ws));
      boolean stays = ws == paying;
      sql("update tenants set plan = ?, seat_price_cents = 1000 where id = ?", plan, id);
      sql("""
          insert into billing_accounts (tenant_id, plan, status, seats_billed) values (?, ?, ?, 3)
          on conflict (tenant_id) do update set plan = excluded.plan, status = excluded.status, seats_billed = excluded.seats_billed""",
          id, plan, stays ? "active" : "cancelled");
      sql("insert into audit_log (id, tenant_id, actor_type, action) values (?, ?, 'system', 'billing.subscribed')", UUID.randomUUID(), id);
      if (!stays) sql("insert into audit_log (id, tenant_id, actor_type, action) values (?, ?, 'system', 'billing.cancelled')", UUID.randomUUID(), id);
    }

    var view = p.get("/api/v1/platform/revenue?months=3");
    assertThat(view.status()).isEqualTo(200);
    var row = java.util.stream.StreamSupport.stream(view.body().path("plans").spliterator(), false)
        .filter(r -> plan.equals(r.path("plan").asString())).findFirst().orElseThrow();
    assertThat(row.path("subscriptions").asInt()).isEqualTo(1);
    assertThat(row.path("seats").asInt()).isEqualTo(3);
    assertThat(row.path("mrrCents").asLong()).isEqualTo(3000);
    var month = view.body().path("months").get(0);
    assertThat(month.path("newSubscriptions").asInt()).isGreaterThanOrEqualTo(2);
    assertThat(month.path("cancellations").asInt()).isGreaterThanOrEqualTo(1);
    assertThat(month.path("newWorkspaces").asInt()).isGreaterThanOrEqualTo(2);
    assertThat(view.body().path("months").size()).isEqualTo(3);
    assertThat(view.body().path("historySince").isNull()).isFalse();
    // saved, so the month's figure survives a later change of price
    try (var c = platformConnection(); var st = c.prepareStatement("select mrr_cents from platform.revenue_daily where plan = ?")) {
      st.setString(1, plan);
      var rs = st.executeQuery();
      assertThat(rs.next()).isTrue();
      assertThat(rs.getLong(1)).isEqualTo(3000);
    }
    assertThat(p.get("/api/v1/platform/revenue?months=0").status()).isEqualTo(400);
    assertThat(p.get("/api/v1/platform/revenue?months=37").status()).isEqualTo(400);
  }

  // ---- Licences, installs and releases -------------------------------------------------------------

  @Test
  void aRecordedLicenceGivesAnInstallATokenToCheckInWithUntilItIsRetired() {
    var p = platform();
    String customer = unique("Northwind");
    String good = licence(VENDOR, customer, 25, "2030-01-01T00:00:00Z");
    // only a licence our key signed, and only with a reason
    assertThat(p.post("/api/v1/platform/licences", Map.of("licence", good)).status()).isEqualTo(400);
    var forged = p.post("/api/v1/platform/licences", Map.of("licence", licence(keys(), customer, 9999, "2030-01-01T00:00:00Z"), "reason", WHY));
    assertThat(forged.status()).isEqualTo(400);
    assertThat(forged.text("code")).isEqualTo("bad_licence");

    var recorded = p.post("/api/v1/platform/licences", Map.of("licence", good, "notes", "Signed in December", "reason", WHY));
    assertThat(recorded.status()).isEqualTo(201);
    String token = recorded.body().path("checkInToken").asString();
    String licenceId = recorded.body().path("licence").path("id").asString();
    assertThat(token).startsWith("cbi_");
    assertThat(recorded.body().path("licence").path("customer").asString()).isEqualTo(customer);
    assertThat(p.post("/api/v1/platform/licences", Map.of("licence", good, "reason", WHY)).status()).isEqualTo(409);
    assertThat(p.get("/api/v1/platform/licences").body().toString()).contains(customer).doesNotContain(token);

    // a release for installs to hear about
    String version = "1." + (System.nanoTime() % 1000) + ".0";
    assertThat(p.post("/api/v1/platform/releases", Map.of("version", version, "notes", "Faster search.", "reason", WHY)).status()).isEqualTo(201);
    assertThat(p.post("/api/v1/platform/releases", Map.of("version", version, "notes", "Again.", "reason", WHY)).status()).isEqualTo(409);
    assertThat(p.post("/api/v1/platform/releases", Map.of("version", "not a version!", "notes", "x", "reason", WHY)).status()).isEqualTo(400);

    // check-ins: the token is the only credential, and only a version and two counts are taken
    String install = UUID.randomUUID().toString();
    var body = Map.<String, Object>of("installId", install, "version", "1.0.0", "workspaces", 2, "people", 40);
    assertThat(checkIn(null, body).status()).isEqualTo(403);
    assertThat(checkIn("cbi_wrong", body).status()).isEqualTo(403);
    assertThat(checkIn(token, Map.of("installId", "x", "version", "1.0.0", "workspaces", 2, "people", 40)).status()).isEqualTo(400);
    var reply = checkIn(token, body);
    assertThat(reply.status()).isEqualTo(200);
    assertThat(reply.text("latestVersion")).isEqualTo(version);
    assertThat(reply.text("notes")).isEqualTo("Faster search.");
    assertThat(checkIn(token, Map.of("installId", install, "version", "1.1.0", "workspaces", 3, "people", 41)).status()).isEqualTo(200);
    var seen = java.util.stream.StreamSupport.stream(p.get("/api/v1/platform/installs").body().spliterator(), false)
        .filter(r -> install.equals(r.path("installId").asString())).findFirst().orElseThrow();
    assertThat(seen.path("version").asString()).isEqualTo("1.1.0");
    assertThat(seen.path("people").asInt()).isEqualTo(41);
    assertThat(seen.path("checkIns").asInt()).isEqualTo(2);
    assertThat(seen.path("customer").asString()).isEqualTo(customer);

    // retired: the install's next check-in is refused
    assertThat(p.post("/api/v1/platform/licences/" + licenceId + "/retire", Map.of()).status()).isEqualTo(400);
    assertThat(p.post("/api/v1/platform/licences/" + licenceId + "/retire", Map.of("reason", WHY)).status()).isEqualTo(204);
    assertThat(checkIn(token, body).status()).isEqualTo(403);
    assertThat(p.get("/api/v1/platform/audit?q=licence").body().toString()).contains("licence.recorded").contains("licence.retired");

    // this is our cloud, so the self-hosted side isn't here
    assertThat(p.get("/api/v1/platform/install").status()).isEqualTo(404);
    assertThat(p.get("/api/v1/platform/auth/me").body().path("selfHosted").asBoolean()).isFalse();
  }

  // ---- Custom domains ------------------------------------------------------------------------------

  @Test
  void aDomainIsVerifiedOnlyWhenItsTxtRecordCarriesTheToken() throws Exception {
    var ws = signUp("dom");
    var other = signUp("dom-other");
    var p = platform();
    String id = idOf(ws);
    String base = "/api/v1/platform/workspaces/" + id + "/domains";
    String domain = "intranet." + ws.slug() + ".example.com";

    assertThat(p.post(base, Map.of("domain", domain)).status()).isEqualTo(400);
    assertThat(p.post(base, Map.of("domain", "https://" + domain + "/x", "reason", WHY)).text("code")).isEqualTo("bad_domain");
    assertThat(p.post(base, Map.of("domain", "someone.localhost", "reason", WHY)).text("code")).isEqualTo("own_domain");
    var added = p.post(base, Map.of("domain", domain.toUpperCase() + ".", "reason", WHY));
    assertThat(added.status()).isEqualTo(201);
    assertThat(added.text("domain")).isEqualTo(domain);
    assertThat(added.text("status")).isEqualTo("pending");
    assertThat(added.text("recordName")).isEqualTo("_companybrain." + domain);
    String token = added.text("recordValue");
    String domainId = added.text("id");
    assertThat(token).startsWith("cb-verify=");
    // one workspace per domain
    assertThat(p.post("/api/v1/platform/workspaces/" + idOf(other) + "/domains", Map.of("domain", domain, "reason", WHY)).status()).isEqualTo(409);

    when(dns.lookup(anyString())).thenReturn(List.of("v=spf1 -all"));
    var pending = p.post(base + "/" + domainId + "/check", Map.of());
    assertThat(pending.text("status")).isEqualTo("pending");
    assertThat(pending.text("lastError")).contains("No TXT record");
    when(dns.lookup("_companybrain." + domain)).thenReturn(List.of("v=spf1 -all", token));
    var verified = p.post(base + "/" + domainId + "/check", Map.of());
    assertThat(verified.text("status")).isEqualTo("verified");
    assertThat(verified.body().path("verifiedAt").isNull()).isFalse();
    // another workspace's domain can't be reached through this one
    assertThat(p.post("/api/v1/platform/workspaces/" + idOf(other) + "/domains/" + domainId + "/check", Map.of()).status()).isEqualTo(404);

    assertThat(p.post(base + "/" + domainId + "/remove", Map.of()).status()).isEqualTo(400);
    assertThat(p.post(base + "/" + domainId + "/remove", Map.of("reason", WHY)).status()).isEqualTo(204);
    assertThat(p.get(base).body().size()).isZero();
    assertThat(p.get("/api/v1/platform/audit?q=domain").body().toString()).contains("workspace.domain_added").contains("workspace.domain_removed");
    assertThat(ws.owner().get("/api/v1/audit").body().toString()).contains("platform.domain_added").contains("platform.domain_removed");
  }
}
