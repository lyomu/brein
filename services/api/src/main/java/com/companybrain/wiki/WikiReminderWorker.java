package com.companybrain.wiki;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Every minute, in every active workspace, sends the page reminders that are due (ADR 0046). */
@Component
@ConditionalOnProperty(name = "cb.wiki.reminder-worker-enabled", havingValue = "true", matchIfMissing = true)
class WikiReminderWorker {
  private static final Logger log = LoggerFactory.getLogger(WikiReminderWorker.class);
  private final WikiBlocks blocks;
  private final TenantDirectory tenants;
  private final TransactionTemplate tx;

  WikiReminderWorker(WikiBlocks blocks, TenantDirectory tenants, PlatformTransactionManager txManager) {
    this.blocks = blocks;
    this.tenants = tenants;
    this.tx = new TransactionTemplate(txManager);
  }

  @Scheduled(fixedDelayString = "${cb.wiki.reminder-poll-millis:60000}", initialDelayString = "${cb.wiki.reminder-poll-millis:60000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), () -> tx.execute(st -> blocks.sendDue()));
      } catch (RuntimeException e) {
        log.warn("Page reminders failed for a workspace: {}", e.toString());
      }
    }
  }
}
