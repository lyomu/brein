package com.companybrain.identity;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Hourly: removes temporary roles that have run out (they stopped counting the moment they expired). */
@Component
@ConditionalOnProperty(name = "cb.access.worker-enabled", havingValue = "true")
class AccessExpiryWorker {
  private static final Logger log = LoggerFactory.getLogger(AccessExpiryWorker.class);
  private final CustomRoles roles;
  private final TenantDirectory tenants;

  AccessExpiryWorker(CustomRoles roles, TenantDirectory tenants) {
    this.roles = roles;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.access.poll-millis:3600000}", initialDelayString = "${cb.access.poll-millis:3600000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), roles::purgeExpired);
      } catch (RuntimeException e) {
        log.warn("Access expiry failed for a workspace: {}", e.toString());
      }
    }
  }
}
