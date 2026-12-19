package com.companybrain.meetings;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every few hours, in every active workspace, deletes transcripts older than the retention period (90 days by default, ADR 0032). */
@Component
@ConditionalOnProperty(name = "cb.transcripts.worker-enabled", havingValue = "true")
class TranscriptRetentionWorker {
  private static final Logger log = LoggerFactory.getLogger(TranscriptRetentionWorker.class);
  private final Transcripts transcripts;
  private final TenantDirectory tenants;
  private final int days;

  TranscriptRetentionWorker(Transcripts transcripts, TenantDirectory tenants, @Value("${cb.transcripts.retention-days:90}") int days) {
    this.transcripts = transcripts;
    this.tenants = tenants;
    this.days = days;
  }

  @Scheduled(fixedDelayString = "${cb.transcripts.poll-millis:21600000}", initialDelayString = "${cb.transcripts.poll-millis:21600000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), () -> transcripts.purgeOlderThan(days));
      } catch (RuntimeException e) {
        log.warn("Transcript retention failed for a workspace: {}", e.toString());
      }
    }
  }
}
