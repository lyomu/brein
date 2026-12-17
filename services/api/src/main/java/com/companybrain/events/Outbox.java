package com.companybrain.events;

import com.companybrain.shared.TenantContext;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/** Records a domain event in the caller's transaction; the publisher delivers it after commit. */
@Service
public class Outbox {
  private final JdbcClient jdbc;
  private final JsonMapper json;

  Outbox(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public UUID publish(String type, Map<String, ?> payload) {
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into outbox_events (id, tenant_id, type, payload) values (?, ?, ?, cast(? as jsonb))")
        .params(id, TenantContext.require(), type, json.writeValueAsString(payload))
        .update();
    return id;
  }
}
