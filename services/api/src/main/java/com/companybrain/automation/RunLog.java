package com.companybrain.automation;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Adds a line to a run's history after the fact (an outgoing webhook answered). Own transaction, so it works off the request thread. */
@Component
class RunLog {
  private final JdbcClient jdbc;

  RunLog(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Transactional
  public void append(UUID runId, String line) {
    jdbc.sql("update automation_runs set log = log || cast(? as jsonb) where id = ?")
        .params("[" + tools.jackson.databind.json.JsonMapper.builder().build().writeValueAsString(line) + "]", runId).update();
  }
}
