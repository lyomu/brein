package com.companybrain.events;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.test.context.TestPropertySource;

@TestPropertySource(properties = {"cb.events.publisher-enabled=true", "cb.events.poll-millis=200"})
class OutboxIT extends IntegrationTest {

  @Test
  void changesAreAnnouncedOnRedisAfterTheyCommit() throws Exception {
    List<String> received = new CopyOnWriteArrayList<>();
    MessageListener listener = (message, pattern) -> received.add(new String(message.getBody(), StandardCharsets.UTF_8));
    var connection = redis.getConnectionFactory().getConnection();
    connection.subscribe(listener, "cb:events".getBytes(StandardCharsets.UTF_8));
    try {
      var ws = signUp("outbox");
      ws.owner().post("/api/v1/departments", Map.of("name", "Announced"));
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
      while (System.nanoTime() < deadline && received.stream().noneMatch(m -> m.contains("Announced"))) Thread.sleep(100);
      assertThat(received).anyMatch(m -> m.contains("\"type\":\"department.created\"") && m.contains("Announced"));
      assertThat(received).anyMatch(m -> m.contains("\"type\":\"tenant.created\""));
    } finally {
      connection.close();
    }
  }

  @Test
  void failedDeliveriesBackOffAndEventuallyStop() throws Exception {
    var ws = signUp("deadletter");
    UUID tenant = UUID.fromString(ws.owner().get("/api/v1/auth/me").body().path("tenant").path("id").asString());
    UUID id = UUID.randomUUID();
    try (var c = ownerConnection(); var s = c.prepareStatement(
        "insert into outbox_events (id, tenant_id, type, next_attempt_at) values (?, ?, 'test.poison', now() + interval '1 day')")) {
      s.setObject(1, id);
      s.setObject(2, tenant);
      s.executeUpdate();
    }
    // The API role can't edit the outbox directly; only the owner-run functions move events along.
    try (var c = appConnection(); var s = c.prepareStatement("update outbox_events set attempts = 0 where id = ?")) {
      s.setObject(1, id);
      org.assertj.core.api.Assertions.assertThatThrownBy(s::executeUpdate)
          .isInstanceOf(java.sql.SQLException.class).hasMessageContaining("permission denied");
    }
    try (var c = ownerConnection()) {
      try (var s = c.prepareStatement("update outbox_events set attempts = 3 where id = ?")) {
        s.setObject(1, id);
        s.executeUpdate();
      }
      try (var s = c.prepareStatement("select cb_fail_outbox(?, 'boom', 3)")) {
        s.setObject(1, id);
        s.execute();
      }
      try (var s = c.prepareStatement("select status, last_error from outbox_events where id = ?")) {
        s.setObject(1, id);
        try (var rs = s.executeQuery()) {
          rs.next();
          assertThat(rs.getString(1)).isEqualTo("dead");
          assertThat(rs.getString(2)).isEqualTo("boom");
        }
      }
    }
  }
}
