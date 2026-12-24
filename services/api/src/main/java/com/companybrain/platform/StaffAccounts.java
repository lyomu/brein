package com.companybrain.platform;

import com.companybrain.identity.StaffSessions;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Repository;

/** The platform team's accounts: separate from workspace logins, and in a schema only the console's login can read. */
@Repository
class StaffAccounts implements StaffSessions {
  record Staff(UUID id, String email, String name, String passwordHash, boolean mfaEnabled, String mfaSecretEnc,
      String mfaPendingSecretEnc, StaffRole role, OffsetDateTime disabledAt, OffsetDateTime createdAt, OffsetDateTime lastLoginAt) {
    boolean active() {
      return disabledAt == null;
    }
  }

  private static final String SELECT = "select id, email, name, password_hash, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc, role, "
      + "disabled_at, created_at, last_login_at from platform.staff ";

  private final PlatformDb db;

  StaffAccounts(PlatformDb db) {
    this.db = db;
  }

  Optional<Staff> findByEmail(String email) {
    return db.jdbc().sql(SELECT + "where lower(email) = lower(?)").param(email == null ? "" : email.strip()).query(this::map).optional();
  }

  Optional<Staff> findById(UUID id) {
    return db.jdbc().sql(SELECT + "where id = ?").param(id).query(this::map).optional();
  }

  Optional<Staff> active(UUID id) {
    return findById(id).filter(Staff::active);
  }

  List<Staff> all() {
    return db.jdbc().sql(SELECT + "order by disabled_at nulls first, lower(name)").query(this::map).list();
  }

  /** Active Owners, locked so two changes at once can't remove the last two. Call inside a transaction. */
  List<Staff> lockActiveOwners() {
    return db.jdbc().sql(SELECT + "where role = 'owner' and disabled_at is null order by id for update").query(this::map).list();
  }

  List<Staff> activeOwners() {
    return db.jdbc().sql(SELECT + "where role = 'owner' and disabled_at is null order by created_at").query(this::map).list();
  }

  UUID create(String email, String name, String passwordHash, StaffRole role) {
    UUID id = UUID.randomUUID();
    db.jdbc().sql("insert into platform.staff (id, email, name, password_hash, role) values (?, ?, ?, ?, ?)")
        .params(id, email.strip(), name.strip(), passwordHash, role.key()).update();
    return id;
  }

  void setPendingSecret(UUID id, String sealed) {
    db.jdbc().sql("update platform.staff set mfa_pending_secret_enc = ? where id = ?").params(sealed, id).update();
  }

  void enableMfa(UUID id, String sealed) {
    db.jdbc().sql("update platform.staff set mfa_secret_enc = ?, mfa_pending_secret_enc = null, mfa_enabled = true where id = ?").params(sealed, id).update();
  }

  /** Takes two-step off so it is set up again at the next sign-in, and removes the old recovery codes. */
  void resetMfa(UUID id) {
    db.jdbc().sql("update platform.staff set mfa_secret_enc = null, mfa_pending_secret_enc = null, mfa_enabled = false where id = ?").param(id).update();
    db.jdbc().sql("delete from platform.staff_recovery_codes where staff_id = ?").param(id).update();
  }

  void changePassword(UUID id, String hash) {
    db.jdbc().sql("update platform.staff set password_hash = ? where id = ?").params(hash, id).update();
  }

  void setRole(UUID id, StaffRole role) {
    db.jdbc().sql("update platform.staff set role = ? where id = ?").params(role.key(), id).update();
  }

  void setDisabled(UUID id, boolean disabled) {
    db.jdbc().sql("update platform.staff set disabled_at = case when ? then now() end where id = ?").params(disabled, id).update();
  }

  /** Ends every session this person signed in before now, and returns that moment (for signing the current one in afresh). */
  Instant endSessions(UUID id) {
    Instant now = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
    db.jdbc().sql("update platform.staff set sessions_valid_from = ? where id = ?").params(OffsetDateTime.ofInstant(now, ZoneOffset.UTC), id).update();
    return now;
  }

  void touchLogin(UUID id) {
    db.jdbc().sql("update platform.staff set last_login_at = now() where id = ?").param(id).update();
  }

  @Override
  public boolean stillValid(UUID staffId, Instant signedInAt) {
    return db.jdbc().sql("select count(*) from platform.staff where id = ? and disabled_at is null and (sessions_valid_from is null or sessions_valid_from <= ?)")
        .params(staffId, OffsetDateTime.ofInstant(signedInAt, ZoneOffset.UTC)).query(Integer.class).single() > 0;
  }

  private Staff map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    return new Staff(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5), rs.getString(6),
        rs.getString(7), StaffRole.of(rs.getString(8)), rs.getObject(9, OffsetDateTime.class), rs.getObject(10, OffsetDateTime.class),
        rs.getObject(11, OffsetDateTime.class));
  }
}
