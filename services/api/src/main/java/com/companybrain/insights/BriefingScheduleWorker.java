package com.companybrain.insights;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every ten minutes, in every active workspace, writes and delivers the briefings whose schedule is due (ADR 0031). */
@Component
@ConditionalOnProperty(name = "cb.briefings.worker-enabled", havingValue = "true")
class BriefingScheduleWorker {
  private static final Logger log = LoggerFactory.getLogger(BriefingScheduleWorker.class);
  private final Briefings briefings;
  private final TenantDirectory tenants;

  BriefingScheduleWorker(Briefings briefings, TenantDirectory tenants) {
    this.briefings = briefings;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.briefings.poll-millis:600000}", initialDelayString = "${cb.briefings.poll-millis:600000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.writable()) continue; // read-only while a payment is late: nothing is sent or changed (ADR 0041)
      try {
        TenantContext.callAs(tenant.id(), briefings::runDue);
      } catch (RuntimeException e) {
        log.warn("Scheduled briefings failed for a workspace: {}", e.toString());
      }
    }
  }
}
