package com.companybrain.events;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.TenantContext;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;

/**
 * Sends an event to the realtime gateway straight after commit, skipping the outbox's polling.
 * For high-frequency, already-persisted data (wiki edits) where speed matters and a missed
 * message is harmless: clients catch up from the API by sequence number.
 */
@Service
public class LiveEvents {
  private static final Logger log = LoggerFactory.getLogger(LiveEvents.class);

  private final StringRedisTemplate redis;
  private final JsonMapper json;
  private final CbProperties props;

  LiveEvents(StringRedisTemplate redis, JsonMapper json, CbProperties props) {
    this.redis = redis;
    this.json = json;
    this.props = props;
  }

  public void publishAfterCommit(String type, Map<String, ?> payload) {
    var message = new LinkedHashMap<String, Object>();
    message.put("id", UUID.randomUUID());
    message.put("tenantId", TenantContext.require());
    message.put("type", type);
    message.put("occurredAt", Instant.now().toString());
    message.put("payload", payload);
    Runnable send = () -> {
      try {
        redis.convertAndSend(props.events().redisChannel(), json.writeValueAsString(message));
      } catch (RuntimeException e) {
        log.warn("Live event {} not sent: {}", type, e.getMessage());
      }
    };
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          send.run();
        }
      });
    } else {
      send.run();
    }
  }
}
