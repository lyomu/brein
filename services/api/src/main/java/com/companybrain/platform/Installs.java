package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.Licence;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * The vendor's record of self-hosted installs (ADR 0043): licences issued by the offline licence tool, what each install
 * last said about itself, and the upgrade notes a check-in is answered with. The private signing key never comes here: a
 * licence is only read and checked against the public key.
 */
@Service
class Installs {
  private static final SecureRandom RANDOM = new SecureRandom();

  private final PlatformDb db;
  private final StaffAudit audit;
  private final Licence licence;

  Installs(PlatformDb db, StaffAudit audit, Licence licence) {
    this.db = db;
    this.audit = audit;
    this.licence = licence;
  }

  record LicenceRow(UUID id, String customer, @Nullable Integer seats, OffsetDateTime expiresAt, String notes, String recordedBy, OffsetDateTime recordedAt,
      @Nullable OffsetDateTime retiredAt, int installs, @Nullable OffsetDateTime lastSeen) {}

  record LicenceBody(@Nullable String licence, @Nullable String notes, @Nullable String reason) {}

  /** The check-in token is shown once, here, for the customer to put in their install's settings. */
  record LicenceRecorded(LicenceRow licence, String checkInToken) {}

  record InstallRow(UUID id, UUID licenceId, String customer, String installId, String version, int workspaces, int people, OffsetDateTime firstSeen,
      OffsetDateTime lastSeen, int checkIns) {}

  record ReleaseRow(String version, String notes, String publishedBy, OffsetDateTime publishedAt) {}

  record ReleaseBody(@Nullable String version, @Nullable String notes, @Nullable String reason) {}

  /** What an install sends: version and counts only. */
  record CheckIn(@Nullable String installId, @Nullable String version, @Nullable Integer workspaces, @Nullable Integer people) {}

  record CheckInReply(@Nullable String latestVersion, @Nullable String notes, @Nullable OffsetDateTime publishedAt) {}

  static String hash(String token) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  // ---- Licences -------------------------------------------------------------------------------------

  List<LicenceRow> licences() {
    return db.jdbc().sql("""
            select l.id, l.customer, l.seats, l.expires_at, l.notes, l.recorded_by, l.recorded_at, l.retired_at,
                   (select count(*) from platform.installs i where i.licence_id = l.id)::int, (select max(last_seen) from platform.installs i where i.licence_id = l.id)
            from platform.licences l order by l.recorded_at desc""")
        .query((rs, n) -> new LicenceRow(rs.getObject(1, UUID.class), rs.getString(2), (Integer) rs.getObject(3), rs.getObject(4, OffsetDateTime.class),
            rs.getString(5), rs.getString(6), rs.getObject(7, OffsetDateTime.class), rs.getObject(8, OffsetDateTime.class), rs.getInt(9),
            rs.getObject(10, OffsetDateTime.class)))
        .list();
  }

  LicenceRecorded record(LicenceBody b) {
    String reason = StaffAudit.reason(b.reason());
    if (licence.publicKey().isBlank()) {
      throw ApiException.conflict("no_public_key", "Set LICENCE_PUBLIC_KEY on this install so licences can be checked before they are recorded.");
    }
    String token = b.licence() == null ? "" : b.licence().strip();
    var claims = Licence.read(token, licence.publicKey());
    if (claims == null) throw ApiException.badRequest("bad_licence", "That licence doesn't check out against the public key. Paste it exactly as the licence tool printed it.");
    String notes = b.notes() == null ? "" : b.notes().strip();
    if (notes.length() > 1000) throw ApiException.badRequest("notes_too_long", "Keep notes under 1,000 characters.");
    byte[] raw = new byte[24];
    RANDOM.nextBytes(raw);
    String checkIn = "cbi_" + HexFormat.of().formatHex(raw);
    UUID id = UUID.randomUUID();
    db.inTx(() -> {
      int n = db.jdbc().sql("""
              insert into platform.licences (id, fingerprint, customer, seats, expires_at, notes, check_in_token_hash, recorded_by)
              values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (fingerprint) do nothing""")
          .params(id, hash(token), claims.customer(), claims.seats() > 0 ? claims.seats() : null, OffsetDateTime.ofInstant(claims.expires(), java.time.ZoneOffset.UTC),
              notes, hash(checkIn), audit.me().name())
          .update();
      if (n == 0) throw ApiException.conflict("already_recorded", "That licence is already recorded.");
      audit.record("licence.recorded", null, id.toString(), reason, null, Map.of("customer", claims.customer(), "seats", claims.seats(), "expires", claims.expires().toString()));
    });
    return new LicenceRecorded(licences().stream().filter(l -> l.id().equals(id)).findFirst().orElseThrow(), checkIn);
  }

  /** A retired licence's installs can no longer check in. The licence itself keeps working on the install until it expires. */
  void retire(UUID id, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    db.inTx(() -> {
      int n = db.jdbc().sql("update platform.licences set retired_at = now() where id = ? and retired_at is null").param(id).update();
      if (n == 0) throw ApiException.notFound("No such licence, or it is already retired.");
      audit.record("licence.retired", null, id.toString(), reason, null, null);
    });
  }

  List<InstallRow> installs() {
    return db.jdbc().sql("""
            select i.id, i.licence_id, l.customer, i.install_id, i.version, i.workspaces, i.people, i.first_seen, i.last_seen, i.check_ins
            from platform.installs i join platform.licences l on l.id = i.licence_id order by i.last_seen desc""")
        .query((rs, n) -> new InstallRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5), rs.getInt(6),
            rs.getInt(7), rs.getObject(8, OffsetDateTime.class), rs.getObject(9, OffsetDateTime.class), rs.getInt(10)))
        .list();
  }

  // ---- Releases -------------------------------------------------------------------------------------

  List<ReleaseRow> releases() {
    return db.jdbc().sql("select version, notes, published_by, published_at from platform.releases order by published_at desc")
        .query((rs, n) -> new ReleaseRow(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class))).list();
  }

  ReleaseRow publish(ReleaseBody b) {
    String reason = StaffAudit.reason(b.reason());
    String version = b.version() == null ? "" : b.version().strip();
    if (!version.matches("[0-9A-Za-z.+-]{1,40}")) throw ApiException.badRequest("bad_version", "Give a version such as 1.4.0.");
    String notes = b.notes() == null ? "" : b.notes().strip();
    if (notes.isEmpty() || notes.length() > 5000) throw ApiException.badRequest("bad_notes", "Write upgrade notes of up to 5,000 characters.");
    db.inTx(() -> {
      int n = db.jdbc().sql("insert into platform.releases (version, notes, published_by) values (?, ?, ?) on conflict (version) do nothing")
          .params(version, notes, audit.me().name()).update();
      if (n == 0) throw ApiException.conflict("already_published", "That version is already published.");
      audit.record("release.published", null, version, reason, null, Map.of("version", version));
    });
    return releases().stream().filter(r -> r.version().equals(version)).findFirst().orElseThrow();
  }

  // ---- Check-ins ------------------------------------------------------------------------------------

  /** An install says it is alive. Refused unless the token belongs to a licence that isn't retired. */
  CheckInReply checkIn(@Nullable String token, CheckIn c) {
    if (licence.selfHosted()) throw ApiException.notFound("This install doesn't take check-ins.");
    if (token == null || token.isBlank()) throw ApiException.forbidden("Check-in needs the install's token.");
    String installId = c.installId() == null ? "" : c.installId().strip();
    String version = c.version() == null ? "" : c.version().strip();
    if (!installId.matches("[A-Za-z0-9-]{8,64}") || version.isEmpty() || version.length() > 40 || c.workspaces() == null || c.people() == null
        || c.workspaces() < 0 || c.people() < 0) {
      throw ApiException.badRequest("bad_check_in", "A check-in has an install id, a version and two counts.");
    }
    UUID licenceId = db.jdbc().sql("select id from platform.licences where check_in_token_hash = ? and retired_at is null").param(hash(token.strip()))
        .query(UUID.class).optional().orElseThrow(() -> ApiException.forbidden("That check-in token isn't recognised."));
    db.jdbc().sql("""
            insert into platform.installs (id, licence_id, install_id, version, workspaces, people) values (?, ?, ?, ?, ?, ?)
            on conflict (licence_id, install_id) do update set version = excluded.version, workspaces = excluded.workspaces, people = excluded.people,
              last_seen = now(), check_ins = platform.installs.check_ins + 1""")
        .params(UUID.randomUUID(), licenceId, installId, version, c.workspaces(), c.people()).update();
    return db.jdbc().sql("select version, notes, published_at from platform.releases order by published_at desc limit 1")
        .query((rs, n) -> new CheckInReply(rs.getString(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class))).optional()
        .orElse(new CheckInReply(null, null, null));
  }
}
