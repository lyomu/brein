package com.companybrain.events;

import com.companybrain.shared.CbProperties;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Delivers outbox events to Redis (channel cb:events) for the chat service and other listeners.
 * Claims due events with a lease, so several API instances can run it safely; failures retry with
 * exponential backoff until cb.events.max-attempts, then the event is marked dead for inspection.
 * Delivery is at-least-once: consumers use the event id to ignore repeats.
 */
@Component
@ConditionalOnProperty(name = "cb.events.publisher-enabled", havingValue = "true")
class OutboxPublisher {
  private static final Logger log = LoggerFactory.getLogger(OutboxPublisher.class);

  private final JdbcClient jdbc;
  private final StringRedisTemplate redis;
  private final JsonMapper json;
  private final CbProperties props;

  OutboxPublisher(JdbcClient jdbc, StringRedisTemplate redis, JsonMapper json, CbProperties props) {
    this.jdbc = jdbc;
    this.redis = redis;
    this.json = json;
    this.props = props;
  }

  record Claimed(UUID id, UUID tenantId, String type, String payload, OffsetDateTime createdAt) {}

  @Scheduled(fixedDelayString = "${cb.events.poll-millis:1000}")
  void publishDue() {
    var batch = jdbc.sql("select id, tenant_id, type, payload::text, created_at from cb_claim_outbox(100)")
        .query((rs, n) -> new Claimed(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
            rs.getString(4), rs.getObject(5, OffsetDateTime.class)))
        .list();
    for (Claimed event : batch) {
      try {
        var message = new LinkedHashMap<String, Object>();
        message.put("id", event.id());
        message.put("tenantId", event.tenantId());
        message.put("type", event.type());
        message.put("occurredAt", event.createdAt().toString());
        message.put("payload", json.readTree(event.payload()));
        redis.convertAndSend(props.events().redisChannel(), json.writeValueAsString(message));
        jdbc.sql("select cb_complete_outbox(?)").param(event.id()).query().singleRow();
      } catch (RuntimeException e) {
        log.warn("Outbox event {} ({}) failed: {}", event.id(), event.type(), e.getMessage());
        jdbc.sql("select cb_fail_outbox(?, ?, ?)")
            .params(event.id(), String.valueOf(e.getMessage()), props.events().maxAttempts())
            .query().singleRow();
      }
    }
  }
}
