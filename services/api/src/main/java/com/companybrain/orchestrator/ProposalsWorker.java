package com.companybrain.orchestrator;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every 15 minutes, in every workspace: expires AI proposals past their date and reminds people a day before (ADR 0054). */
@Component
@ConditionalOnProperty(name = "cb.agents.worker-enabled", havingValue = "true")
class ProposalsWorker {
  private static final Logger log = LoggerFactory.getLogger(ProposalsWorker.class);
  private final AiProposals proposals;
  private final TenantDirectory tenants;

  ProposalsWorker(AiProposals proposals, TenantDirectory tenants) {
    this.proposals = proposals;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.proposals.poll-millis:900000}", initialDelayString = "${cb.proposals.poll-millis:900000}")
  void tick() {
    for (var tenant : tenants.all()) {
      try {
        TenantContext.callAs(tenant.id(), () -> {
          proposals.expireAndRemind();
          return null;
        });
      } catch (RuntimeException e) {
        log.warn("Proposal expiry failed for a workspace: {}", e.toString());
      }
    }
  }
}
