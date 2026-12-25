package com.companybrain.agents;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Once a minute, in every active workspace: queue the scheduled agents that are due, then run what is queued. */
@Component
@ConditionalOnProperty(name = "cb.agents.worker-enabled", havingValue = "true")
class AgentWorker {
  private static final Logger log = LoggerFactory.getLogger(AgentWorker.class);
  private final AgentRunner runner;
  private final TenantDirectory tenants;

  AgentWorker(AgentRunner runner, TenantDirectory tenants) {
    this.runner = runner;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.agents.poll-millis:60000}", initialDelayString = "${cb.agents.poll-millis:60000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.writable()) continue; // read-only while a payment is late: nothing is sent or changed (ADR 0041)
      try {
        TenantContext.callAs(tenant.id(), () -> {
          runner.scheduleDue();
          runner.processQueued(5);
          return null;
        });
      } catch (RuntimeException e) {
        log.warn("Agent worker failed for a workspace: {}", e.toString());
      }
    }
  }
}
