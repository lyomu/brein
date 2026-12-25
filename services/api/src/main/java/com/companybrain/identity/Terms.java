package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Which terms version each owner accepted, and when (ADR 0041 decision 23). Creating a workspace accepts the current version. When
 * the platform team publishes a new one, owners are asked again the next time they sign in.
 */
@Service
public class Terms {
  public record TermsVersion(String version, String summary, String body, OffsetDateTime publishedAt) {}

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;

  Terms(JdbcClient jdbc, TransactionTemplate tx) {
    this.jdbc = jdbc;
    this.tx = tx;
  }

  public Optional<TermsVersion> current() {
    return jdbc.sql("select version, summary, body, published_at from cb_current_terms()")
        .query((rs, n) -> new TermsVersion(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class))).optional();
  }

  /** Records acceptance of the current version, inside the workspace's transaction. */
  void acceptCurrent(UUID tenantId, UUID membershipId) {
    current().ifPresent(v -> insert(tenantId, membershipId, v.version()));
  }

  /** The person accepts the version they were shown. If a newer one was published meanwhile, they are shown that instead. */
  void accept(UUID membershipId, @Nullable String version) {
    var now = current().orElseThrow(() -> ApiException.notFound("There are no terms to accept."));
    if (version == null || !version.equals(now.version())) throw ApiException.conflict("terms_changed", "The terms have changed. Read the new version.");
    UUID tenant = TenantContext.require();
    tx.executeWithoutResult(s -> insert(tenant, membershipId, now.version()));
  }

  /** The current version, when this person hasn't accepted it. */
  Optional<TermsVersion> toAccept(UUID membershipId) {
    var now = current();
    if (now.isEmpty()) return Optional.empty();
    boolean accepted = Boolean.TRUE.equals(tx.execute(s -> jdbc.sql("select exists (select 1 from terms_acceptances where membership_id = ? and version = ?)")
        .params(membershipId, now.get().version()).query(Boolean.class).single()));
    return accepted ? Optional.empty() : now;
  }

  private void insert(UUID tenantId, UUID membershipId, String version) {
    jdbc.sql("insert into terms_acceptances (tenant_id, membership_id, version) values (?, ?, ?) on conflict do nothing")
        .params(tenantId, membershipId, version).update();
  }
}
