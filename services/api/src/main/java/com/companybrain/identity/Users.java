package com.companybrain.identity;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Login identities (global: one person, many tenants). */
@Repository
public class Users {
  public record User(UUID id, String email, String name, String passwordHash, boolean mfaEnabled,
      String mfaSecretEnc, String mfaPendingSecretEnc) {}

  public record TenantLink(UUID tenantId, String slug, String name, String kind) {}

  private final JdbcClient jdbc;

  Users(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static final String COLUMNS = "id, email, name, password_hash, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc";

  public Optional<User> findByEmail(String email) {
    return jdbc.sql("select " + COLUMNS + " from users where lower(email) = lower(?)").param(email.trim())
        .query(this::map).optional();
  }

  public Optional<User> findById(UUID id) {
    return jdbc.sql("select " + COLUMNS + " from users where id = ?").param(id).query(this::map).optional();
  }

  public UUID create(String email, String name, String passwordHash) {
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into users (id, email, name, password_hash) values (?, ?, ?, ?)")
        .params(id, email.trim(), name.strip(), passwordHash).update();
    return id;
  }

  public void setPendingMfaSecret(UUID id, String sealed) {
    jdbc.sql("update users set mfa_pending_secret_enc = ? where id = ?").params(sealed, id).update();
  }

  public void enableMfa(UUID id, String sealed) {
    jdbc.sql("update users set mfa_secret_enc = ?, mfa_pending_secret_enc = null, mfa_enabled = true where id = ?")
        .params(sealed, id).update();
  }

  /** Sets a new password hash and records the change, which ends sessions signed in before it. */
  public void changePassword(UUID id, String passwordHash) {
    jdbc.sql("update users set password_hash = ?, credentials_changed_at = now() where id = ?").params(passwordHash, id).update();
  }

  public java.util.Optional<java.time.Instant> credentialsChangedAt(UUID id) {
    return jdbc.sql("select credentials_changed_at from users where id = ?").param(id)
        .query((rs, n) -> java.util.Optional.ofNullable(rs.getObject(1, java.time.OffsetDateTime.class))
            .map(java.time.OffsetDateTime::toInstant))
        .optional().flatMap(x -> x);
  }

  public void rename(UUID id, String name) {
    jdbc.sql("update users set name = ? where id = ?").params(name, id).update();
  }

  /** An IANA zone such as Europe/Berlin, or null for "the browser's". */
  public void setTimeZone(UUID id, @com.companybrain.shared.Nullable String zone) {
    jdbc.sql("update users set time_zone = ? where id = ?").params(zone, id).update();
  }

  public @com.companybrain.shared.Nullable String timeZone(UUID id) {
    return jdbc.sql("select time_zone from users where id = ?").param(id).query(String.class).optional().orElse(null);
  }

  public void touchLogin(UUID id) {
    jdbc.sql("update users set last_login_at = now() where id = ?").param(id).update();
  }

  /** Every active tenant this login belongs to (owner-run function; see V1 migration). */
  public List<TenantLink> tenantsOf(UUID userId) {
    return jdbc.sql("select tenant_id, slug, name, kind from cb_memberships_for_user(?)").param(userId)
        .query((rs, n) -> new TenantLink(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4)))
        .list();
  }

  private User map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    return new User(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5),
        rs.getString(6), rs.getString(7));
  }
}
