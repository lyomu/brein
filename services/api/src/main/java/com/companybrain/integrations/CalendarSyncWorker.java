package com.companybrain.integrations;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Syncs connected Google and Outlook calendars on its own, every 15 minutes, in every active workspace. */
@Component
@ConditionalOnProperty(name = "cb.calendar-sync.worker-enabled", havingValue = "true")
class CalendarSyncWorker {
  private static final Logger log = LoggerFactory.getLogger(CalendarSyncWorker.class);
  private final Integrations integrations;
  private final TenantDirectory tenants;

  CalendarSyncWorker(Integrations integrations, TenantDirectory tenants) {
    this.integrations = integrations;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.calendar-sync.poll-millis:900000}", initialDelayString = "${cb.calendar-sync.initial-millis:180000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), integrations::autoSync);
      } catch (RuntimeException e) {
        log.warn("Automatic calendar sync failed for a workspace: {}", e.toString());
      }
    }
  }
}
