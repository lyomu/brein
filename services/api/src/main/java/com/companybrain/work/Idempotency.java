package com.companybrain.work;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Lets a create be retried safely: the same key from the same person with the same request returns
 * the record made the first time instead of making another. The same key with a different request
 * is refused, since it is almost certainly a mistake.
 */
@Component
class Idempotency {
  private final JdbcClient jdbc;

  Idempotency(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** The id created earlier under this key, if any. Call before creating. */
  Optional<UUID> existing(@Nullable String key, String requestHash) {
    if (key == null || key.isBlank()) return Optional.empty();
    check(key);
    var me = CurrentUser.require();
    record Row(UUID id, String hash) {}
    var row = jdbc.sql("select resource_id, request_hash from idempotency_keys where membership_id = ? and key = ?")
        .params(me.membershipId(), key).query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getString(2))).optional();
    if (row.isEmpty()) return Optional.empty();
    if (!row.get().hash().equals(requestHash)) {
      throw ApiException.conflict("idempotency_key_reused", "That Idempotency-Key was already used for a different request.");
    }
    return Optional.of(row.get().id());
  }

  /** Remembers what a key created. Call in the same transaction as the create. */
  void remember(@Nullable String key, String requestHash, UUID resourceId) {
    if (key == null || key.isBlank()) return;
    check(key);
    jdbc.sql("insert into idempotency_keys (tenant_id, membership_id, key, request_hash, resource_id) values (?, ?, ?, ?, ?)")
        .params(TenantContext.require(), CurrentUser.require().membershipId(), key, requestHash, resourceId).update();
  }

  private static void check(String key) {
    if (key.length() < 8 || key.length() > 100) {
      throw ApiException.badRequest("bad_idempotency_key", "An Idempotency-Key is 8 to 100 characters.");
    }
  }

  static String hash(Object... parts) {
    return Integer.toHexString(java.util.Arrays.deepHashCode(parts)) + ":" + parts.length;
  }
}
