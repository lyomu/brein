package com.companybrain.identity;

import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Notes that a person used their workspace today: one mark per person per day, never what they opened (ADR 0041).
 * Redis keeps it to one database write per person per day. A failure here never stops the request.
 */
@Component
class DailyActivity {
  private static final Logger log = LoggerFactory.getLogger(DailyActivity.class);
  private final StringRedisTemplate redis;
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;

  DailyActivity(StringRedisTemplate redis, JdbcClient jdbc, org.springframework.transaction.PlatformTransactionManager txManager) {
    this.redis = redis;
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
  }

  /** Runs with the workspace already resolved, so the write is held to that workspace. */
  void mark(UUID tenantId, UUID membershipId) {
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    String key = "cb:active:" + today + ":" + membershipId;
    try {
      if (!Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(key, "1", Duration.ofHours(26)))) return;
      tx.executeWithoutResult(s -> jdbc.sql("insert into daily_activity (tenant_id, membership_id, day) values (?, ?, ?) on conflict do nothing")
          .params(tenantId, membershipId, today).update());
    } catch (RuntimeException e) {
      log.debug("Could not note today's activity", e);
    }
  }
}
