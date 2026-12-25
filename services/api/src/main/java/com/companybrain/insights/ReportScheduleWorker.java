package com.companybrain.insights;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every ten minutes, in every active workspace, runs the reports whose schedule is due (ADR 0034). */
@Component
@ConditionalOnProperty(name = "cb.reports.worker-enabled", havingValue = "true")
class ReportScheduleWorker {
  private static final Logger log = LoggerFactory.getLogger(ReportScheduleWorker.class);
  private final Reports reports;
  private final TenantDirectory tenants;

  ReportScheduleWorker(Reports reports, TenantDirectory tenants) {
    this.reports = reports;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.reports.poll-millis:600000}", initialDelayString = "${cb.reports.poll-millis:600000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.writable()) continue; // read-only while a payment is late: nothing is sent or changed (ADR 0041)
      try {
        TenantContext.callAs(tenant.id(), reports::runDue);
      } catch (RuntimeException e) {
        log.warn("Scheduled reports failed for a workspace: {}", e.toString());
      }
    }
  }
}
