package com.companybrain.mail;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Once a day, re-checks every verified domain and tells the person who set it up if a record broke. */
@Component
@ConditionalOnProperty(name = "cb.mail.worker-enabled", havingValue = "true")
class MailDomainWatcher {
  private static final Logger log = LoggerFactory.getLogger(MailDomainWatcher.class);
  private final MailDomains domains;
  private final TenantDirectory tenants;

  MailDomainWatcher(MailDomains domains, TenantDirectory tenants) {
    this.domains = domains;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.mail.dns-poll-millis:86400000}", initialDelayString = "${cb.mail.dns-poll-millis:86400000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), domains::watch);
      } catch (RuntimeException e) {
        log.warn("Mail domain check failed for a workspace: {}", e.toString());
      }
    }
  }
}
