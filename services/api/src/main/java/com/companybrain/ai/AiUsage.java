package com.companybrain.ai;

import com.companybrain.shared.TenantContext;
import java.math.BigDecimal;
import java.util.Map;
import java.util.OptionalLong;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Writes one metering row per model attempt. Each row is its own short transaction, written after
 * the outside call has returned, so a slow model never holds a database connection and a failed
 * call is recorded even when the caller's own work rolls back.
 */
@Service
class AiUsage {
  private final JdbcClient jdbc;
  private final Map<String, AiProperties.Price> prices;

  AiUsage(JdbcClient jdbc, AiProperties props) {
    this.jdbc = jdbc;
    this.prices = props.prices();
  }

  record Row(@Nullable UUID membershipId, @Nullable UUID agentId, String feature, String capability, String provider,
      String model, AiResponse.Usage usage, long latencyMs, String status, @Nullable String errorCode) {}

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  void record(Row row) {
    OptionalLong cost = row.model().isEmpty() ? OptionalLong.empty() : cost(row.model(), row.usage());
    jdbc.sql("""
            insert into ai_usage (id, tenant_id, membership_id, agent_id, feature, capability, provider, model,
              input_tokens, output_tokens, latency_ms, cost_micros, status, error_code)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(UUID.randomUUID(), TenantContext.require(), row.membershipId(), row.agentId(), row.feature(), row.capability(),
            row.provider(), row.model(), row.usage().inputTokens(), row.usage().outputTokens(),
            (int) Math.min(row.latencyMs(), Integer.MAX_VALUE), cost.isPresent() ? cost.getAsLong() : null, row.status(), row.errorCode())
        .update();
  }

  /**
   * Cost in millionths of a dollar. A price is dollars per million tokens, so tokens times price is
   * already in millionths. Empty when the model has no configured price: no cost beats a wrong one.
   */
  OptionalLong cost(String model, AiResponse.Usage usage) {
    var price = prices.get(model);
    if (price == null || price.input() == null || price.output() == null) return OptionalLong.empty();
    BigDecimal micros = price.input().multiply(BigDecimal.valueOf(usage.inputTokens()))
        .add(price.output().multiply(BigDecimal.valueOf(usage.outputTokens())));
    return OptionalLong.of(micros.setScale(0, java.math.RoundingMode.HALF_UP).longValueExact());
  }
}
