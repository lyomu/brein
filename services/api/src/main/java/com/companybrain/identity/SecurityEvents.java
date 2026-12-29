package com.companybrain.identity;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.TenantContext;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Writes sign-in security events to the audit log, each in its own transaction. Inside a company the event goes to that
 * company's log. On the shared address before any company is open (a recovery code used at sign-in, ADR 0052), the event
 * concerns the whole account, so it goes to the log of every company the person belongs to.
 */
@Component
class SecurityEvents {
  private final AuditLog audit;
  private final Users users;
  private final TransactionTemplate tx;

  SecurityEvents(AuditLog audit, Users users, PlatformTransactionManager txManager) {
    this.audit = audit;
    this.users = users;
    this.tx = new TransactionTemplate(txManager);
    this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
  }

  public void record(String action, UUID userId, String userName, Map<String, ?> details) {
    if (TenantContext.current().isPresent()) {
      write(action, userId, userName, details);
      return;
    }
    for (var company : users.tenantsOf(userId)) {
      TenantContext.set(company.tenantId());
      try {
        write(action, userId, userName, details);
      } finally {
        TenantContext.clear();
      }
    }
  }

  // The tenant is set before the transaction begins, so row-level security sees it.
  private void write(String action, UUID userId, String userName, Map<String, ?> details) {
    tx.executeWithoutResult(st -> audit.recordAs("user", userId, userName, action, "user", userId, details));
  }
}
