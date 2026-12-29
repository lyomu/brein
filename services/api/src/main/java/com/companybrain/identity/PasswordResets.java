package com.companybrain.identity;

import com.companybrain.shared.Mailer;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import com.companybrain.tenancy.TenantDirectory;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Password reset by email. Asking never reveals whether an account exists. Links last an hour,
 * work once, and only on the workspace address they were asked from. Resetting ends every
 * other session and leaves two-step verification in place.
 */
@Service
public class PasswordResets {
  static final Duration VALID_FOR = Duration.ofHours(1);

  private final JdbcClient jdbc;
  private final Users users;
  private final Memberships memberships;
  private final Passwords passwords;
  private final Mailer mailer;
  private final TenantDirectory tenants;
  private final LoginThrottle throttle;
  private final SecurityEvents events;
  private final CbProperties props;
  private final org.springframework.transaction.support.TransactionTemplate tx;

  PasswordResets(JdbcClient jdbc, Users users, Memberships memberships, Passwords passwords, Mailer mailer,
      TenantDirectory tenants, LoginThrottle throttle, SecurityEvents events, CbProperties props,
      org.springframework.transaction.PlatformTransactionManager txManager) {
    this.tx = new org.springframework.transaction.support.TransactionTemplate(txManager);
    this.jdbc = jdbc;
    this.users = users;
    this.memberships = memberships;
    this.passwords = passwords;
    this.mailer = mailer;
    this.tenants = tenants;
    this.throttle = throttle;
    this.events = events;
    this.props = props;
  }

  /** Emails a reset link if the address belongs to a member of this workspace. Same answer either way. */
  @Transactional
  public void request(String email) {
    UUID tenantId = TenantContext.require();
    String scope = "reset:" + tenantId;
    throttle.check(scope, email);
    throttle.failed(scope, email); // counts requests, not failures: at most 10 per 15 minutes
    var user = users.findByEmail(email).orElse(null);
    if (user == null || memberships.findActiveByUser(user.id()).isEmpty()) return;
    String token = Tokens.random();
    jdbc.sql("insert into password_resets (id, user_id, tenant_id, token_hash, expires_at) values (?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), user.id(), tenantId, Tokens.sha256(token), OffsetDateTime.now().plus(VALID_FOR))
        .update();
    var tenant = tenants.findById(tenantId).orElseThrow();
    String link = props.workspaceUrl(tenant.slug()) + "/reset-password?token=" + token;
    mailer.send(user.email(), "Reset your Company Brain password",
        "Someone asked to reset the password for " + user.email() + " on " + tenant.name() + ".\n\n"
            + "Choose a new password: " + link + "\n\n"
            + "The link works once and expires in an hour. If you didn't ask for this, ignore this email; "
            + "your password hasn't changed.");
    events.record("user.password_reset_requested", user.id(), user.name(), Map.of());
  }

  /**
   * On the shared address, where sign-in names no company (ADR 0052): emails a reset link if the address has an account
   * in any company. The link is kept under one of the person's companies, as every reset is, so row-level security is
   * unchanged; the new password works everywhere. Same answer either way, and the same limit on requests.
   */
  public void requestForAccount(String email) {
    throttle.check("reset:app", email);
    throttle.failed("reset:app", email); // counts requests, not failures
    var user = users.findByEmail(email).orElse(null);
    if (user == null) return;
    var first = users.tenantsOf(user.id()).stream().findFirst().orElse(null);
    if (first == null) return;
    TenantContext.set(first.tenantId());
    try {
      tx.executeWithoutResult(st -> request(email));
    } finally {
      TenantContext.clear();
    }
  }

  /** Sets the new password from a valid link. */
  @Transactional
  public void reset(String token, String newPassword) {
    if (token == null || token.isBlank()) throw invalid();
    var row = jdbc.sql("""
            select id, user_id from password_resets
            where token_hash = ? and tenant_id = ? and used_at is null and expires_at > now()
            for update""")
        .params(Tokens.sha256(token), TenantContext.require())
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)))
        .optional().orElseThrow(PasswordResets::invalid);
    UUID userId = row.getValue();
    users.changePassword(userId, passwords.hash(newPassword));
    // This link and any other outstanding ones for the same person stop working.
    jdbc.sql("update password_resets set used_at = now() where user_id = ? and used_at is null").param(userId).update();
    var user = users.findById(userId).orElseThrow();
    throttle.succeeded(TenantContext.require().toString(), user.email());
    events.record("user.password_reset", user.id(), user.name(), Map.of());
  }

  private static ApiException invalid() {
    return ApiException.badRequest("invalid_reset_link", "This reset link is invalid or has expired. Ask for a new one.");
  }
}
