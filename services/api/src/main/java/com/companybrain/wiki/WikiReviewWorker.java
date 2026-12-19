package com.companybrain.wiki;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Once a day, in every active workspace, nudges the creators of pages that have gone stale. */
@Component
@ConditionalOnProperty(name = "cb.knowledge.worker-enabled", havingValue = "true")
class WikiReviewWorker {
  private static final Logger log = LoggerFactory.getLogger(WikiReviewWorker.class);
  private final WikiMaintenance maintenance;
  private final TenantDirectory tenants;

  WikiReviewWorker(WikiMaintenance maintenance, TenantDirectory tenants) {
    this.maintenance = maintenance;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.knowledge.poll-millis:86400000}", initialDelayString = "${cb.knowledge.poll-millis:86400000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), maintenance::promptStale);
      } catch (RuntimeException e) {
        log.warn("Knowledge review prompts failed for a workspace: {}", e.toString());
      }
    }
  }
}
