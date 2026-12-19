package com.companybrain.work;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every hour, in every active workspace, looks for problems worth an alert. */
@Component
@ConditionalOnProperty(name = "cb.alerts.worker-enabled", havingValue = "true")
class AlertsWorker {
  private static final Logger log = LoggerFactory.getLogger(AlertsWorker.class);
  private final Alerts alerts;
  private final TenantDirectory tenants;

  AlertsWorker(Alerts alerts, TenantDirectory tenants) {
    this.alerts = alerts;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.alerts.poll-millis:3600000}", initialDelayString = "${cb.alerts.poll-millis:3600000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), alerts::scan);
      } catch (RuntimeException e) {
        log.warn("Alert scan failed for a workspace: {}", e.toString());
      }
    }
  }
}
