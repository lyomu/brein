package com.companybrain.governance;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every six hours, in every active workspace, applies its retention policy (ADR 0033; replaces the transcript-only job of ADR 0032). */
@Component
@ConditionalOnProperty(name = "cb.transcripts.worker-enabled", havingValue = "true")
class RetentionWorker {
  private static final Logger log = LoggerFactory.getLogger(RetentionWorker.class);
  private final Retention retention;
  private final TenantDirectory tenants;

  RetentionWorker(Retention retention, TenantDirectory tenants) {
    this.retention = retention;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.transcripts.poll-millis:21600000}", initialDelayString = "${cb.transcripts.poll-millis:21600000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), retention::apply);
      } catch (RuntimeException e) {
        log.warn("Retention failed for a workspace: {}", e.toString());
      }
    }
  }
}
