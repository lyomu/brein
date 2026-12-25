package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.Licence;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * On a self-hosted install: an optional daily check-in with the vendor (ADR 0043). It is off unless the operator sets both
 * the check-in address and token. It sends this install's id, its version and two counts (workspaces and people), never a
 * name, an email or any workspace content, and keeps the latest upgrade notes it hears back.
 */
@Service
class InstallCheckIn {
  private static final Logger log = LoggerFactory.getLogger(InstallCheckIn.class);
  private static final JsonMapper JSON = JsonMapper.builder().build();

  private final PlatformDb db;
  private final Licence licence;
  private final String url;
  private final String token;
  private final String version;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

  InstallCheckIn(PlatformDb db, Licence licence, @Value("${cb.install.check-in-url:}") String url, @Value("${cb.install.check-in-token:}") String token,
      @Value("${cb.version:dev}") String version) {
    this.db = db;
    this.licence = licence;
    this.url = url == null ? "" : url.strip();
    this.token = token == null ? "" : token.strip();
    this.version = version;
  }

  /** What the self-hosted console shows about this install. */
  record InstallStatus(Licence.LicenceStatus licence, String version, String installId, boolean checkInOn, @Nullable String checkInTo,
      @Nullable OffsetDateTime lastAttemptAt, @Nullable OffsetDateTime lastOkAt, @Nullable String lastError, @Nullable String latestVersion,
      @Nullable String latestNotes, boolean upToDate) {}

  boolean on() {
    return !url.isEmpty() && !token.isEmpty();
  }

  String installId() {
    db.jdbc().sql("insert into platform.install_identity (install_id) values (?) on conflict do nothing").param(UUID.randomUUID().toString()).update();
    return db.jdbc().sql("select install_id from platform.install_identity").query(String.class).single();
  }

  InstallStatus status() {
    String id = installId();
    var row = db.jdbc().sql("select last_attempt_at, last_ok_at, last_error, latest_version, latest_notes from platform.install_identity")
        .query((rs, n) -> new Object[] {rs.getObject(1, OffsetDateTime.class), rs.getObject(2, OffsetDateTime.class), rs.getString(3), rs.getString(4), rs.getString(5)})
        .single();
    String latest = (String) row[3];
    String host = null;
    if (on()) {
      try {
        host = URI.create(url).getHost();
      } catch (IllegalArgumentException e) {
        host = url;
      }
    }
    return new InstallStatus(licence.status(), version, id, on(), host, (OffsetDateTime) row[0], (OffsetDateTime) row[1], (String) row[2], latest,
        (String) row[4], latest == null || latest.equals(version));
  }

  @Scheduled(cron = "0 45 3 * * *", zone = "UTC")
  void daily() {
    if (!on() || !licence.selfHosted()) return;
    try {
      send();
    } catch (RuntimeException e) {
      log.info("Check-in with the vendor failed: {}", e.getMessage());
    }
  }

  /** Checks in now. Records the outcome either way. */
  InstallStatus send() {
    if (!on()) throw ApiException.conflict("check_in_off", "Check-in is off. Set INSTALL_CHECK_IN_URL and INSTALL_CHECK_IN_TOKEN to turn it on.");
    String id = installId();
    long workspaces = db.jdbc().sql("select count(*) from tenants where deletion_requested_at is null").query(Long.class).single();
    long people = db.jdbc().sql("select coalesce(sum(members), 0)::bigint from cb_tenant_member_counts()").query(Long.class).single();
    String body = JSON.writeValueAsString(Map.of("installId", id, "version", version, "workspaces", workspaces, "people", people));
    db.jdbc().sql("update platform.install_identity set last_attempt_at = now()").update();
    try {
      var res = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).header("Content-Type", "application/json")
          .header("X-Check-In-Token", token).POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) throw new IllegalStateException("The vendor answered " + res.statusCode() + ".");
      var reply = JSON.readTree(res.body());
      String latest = reply.path("latestVersion").isString() ? reply.path("latestVersion").asString() : null;
      String notes = reply.path("notes").isString() ? reply.path("notes").asString() : null;
      db.jdbc().sql("update platform.install_identity set last_ok_at = now(), last_error = null, latest_version = ?, latest_notes = ?").params(latest, notes).update();
    } catch (java.io.IOException | RuntimeException e) {
      String why = e instanceof java.io.IOException ? "The vendor couldn't be reached." : e.getMessage();
      db.jdbc().sql("update platform.install_identity set last_error = ?").param(why == null ? "Check-in failed." : why).update();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
    return status();
  }
}
