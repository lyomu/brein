package com.companybrain.mail;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every minute, sends what is queued, syncs the mailboxes that are due in every active workspace, and clears out long-disconnected ones. */
@Component
@ConditionalOnProperty(name = "cb.mail.worker-enabled", havingValue = "true")
class MailSyncWorker {
  private static final Logger log = LoggerFactory.getLogger(MailSyncWorker.class);
  private final MailSync sync;
  private final MailOutbox outbox;
  private final MailAttachments attachments;
  private final TenantDirectory tenants;
  private final MailUploads uploads;
  private final MailThreads threads;

  private final com.companybrain.tenancy.Pauses pauses;

  MailSyncWorker(MailSync sync, MailOutbox outbox, MailAttachments attachments, TenantDirectory tenants, MailUploads uploads,
      com.companybrain.tenancy.Pauses pauses, MailThreads threads) {
    this.pauses = pauses;
    this.threads = threads;
    this.uploads = uploads;
    this.attachments = attachments;
    this.sync = sync;
    this.outbox = outbox;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.mail.sync-poll-millis:60000}", initialDelayString = "${cb.mail.sync-poll-millis:60000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), () -> {
          sync.syncDue();
          sync.purgeDisconnected();
          uploads.purgeUnsent();
          attachments.scanPending();
          threads.warnRepliesDue();
          return null;
        });
      } catch (RuntimeException e) {
        log.warn("Mail sync failed for a workspace: {}", e.toString());
      }
    }
  }

  /** Sending is checked every few seconds so the undo window is the only delay people notice. */
  @Scheduled(fixedDelayString = "${cb.mail.send-poll-millis:5000}", initialDelayString = "${cb.mail.send-poll-millis:5000}")
  void sendTick() {
    for (var tenant : tenants.all()) {
      if (!tenant.writable()) continue; // read-only while a payment is late: mail waits instead of going out (ADR 0041)
      if (pauses.mailPaused(tenant.id())) continue; // held by the platform team: mail stays queued and goes out when the pause ends
      try {
        TenantContext.callAs(tenant.id(), outbox::processDue);
      } catch (RuntimeException e) {
        log.warn("Mail sending failed for a workspace: {}", e.toString());
      }
    }
  }
}
