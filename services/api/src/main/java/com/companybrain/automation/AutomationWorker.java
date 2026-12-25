package com.companybrain.automation;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every minute, in every active workspace, wakes runs whose wait is over and starts scheduled workflows that are due (ADR 0042). */
@Component
@ConditionalOnProperty(name = "cb.automation.worker-enabled", havingValue = "true")
class AutomationWorker {
  private static final Logger log = LoggerFactory.getLogger(AutomationWorker.class);
  private final Automation automation;
  private final TenantDirectory tenants;

  AutomationWorker(Automation automation, TenantDirectory tenants) {
    this.automation = automation;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.automation.poll-millis:60000}", initialDelayString = "${cb.automation.poll-millis:60000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.writable()) continue; // read-only while a payment is late: nothing is sent or changed (ADR 0041)
      try {
        TenantContext.callAs(tenant.id(), () -> automation.runDue(Instant.now()));
      } catch (RuntimeException e) {
        log.warn("Scheduled workflows failed for a workspace: {}", e.toString());
      }
    }
  }
}
