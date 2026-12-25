package com.companybrain.operations;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Keeps service-desk deadlines on the clock for every active workspace: warns handlers when a request
 * has used four fifths of its time and escalates it, once, when its deadline passes (ADR 0023).
 */
@Component
@ConditionalOnProperty(name = "cb.service-desk.worker-enabled", havingValue = "true")
class ServiceDeskWorker {
  private static final Logger log = LoggerFactory.getLogger(ServiceDeskWorker.class);
  private final ServiceDesk desk;
  private final TenantDirectory tenants;

  ServiceDeskWorker(ServiceDesk desk, TenantDirectory tenants) {
    this.desk = desk;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.service-desk.poll-millis:300000}", initialDelayString = "${cb.service-desk.initial-millis:90000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), () -> {
          desk.warnNearlyDue();
          desk.escalateOverdue();
          return null;
        });
      } catch (RuntimeException e) {
        log.warn("Service desk deadlines failed for a workspace: {}", e.toString());
      }
    }
  }
}
