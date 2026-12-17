package com.companybrain.platform;

import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class PlatformAdmins {
  record Admin(UUID id, String email, String name, String passwordHash, boolean mfaEnabled, String mfaSecretEnc,
      String mfaPendingSecretEnc) {}

  private final JdbcClient jdbc;

  PlatformAdmins(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static final String COLUMNS = "id, email, name, password_hash, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc";

  Optional<Admin> findByEmail(String email) {
    return jdbc.sql("select " + COLUMNS + " from platform_admins where lower(email) = lower(?)").param(email.strip())
        .query(this::map).optional();
  }

  Optional<Admin> findById(UUID id) {
    return jdbc.sql("select " + COLUMNS + " from platform_admins where id = ?").param(id).query(this::map).optional();
  }

  long count() {
    return jdbc.sql("select count(*) from platform_admins").query(Long.class).single();
  }

  void create(String email, String name, String passwordHash) {
    jdbc.sql("insert into platform_admins (id, email, name, password_hash) values (?, ?, ?, ?)")
        .params(UUID.randomUUID(), email.strip(), name, passwordHash).update();
  }

  void setPendingSecret(UUID id, String sealed) {
    jdbc.sql("update platform_admins set mfa_pending_secret_enc = ? where id = ?").params(sealed, id).update();
  }

  void enableMfa(UUID id, String sealed) {
    jdbc.sql("update platform_admins set mfa_secret_enc = ?, mfa_pending_secret_enc = null, mfa_enabled = true where id = ?")
        .params(sealed, id).update();
  }

  void touchLogin(UUID id) {
    jdbc.sql("update platform_admins set last_login_at = now() where id = ?").param(id).update();
  }

  private Admin map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    return new Admin(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5),
        rs.getString(6), rs.getString(7));
  }
}
