package com.companybrain.identity;

import com.companybrain.audit.AuditLog;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Writes sign-in security events to the current workspace's audit log, in their own transaction. */
@Component
class SecurityEvents {
  private final AuditLog audit;

  SecurityEvents(AuditLog audit) {
    this.audit = audit;
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void record(String action, UUID userId, String userName, Map<String, ?> details) {
    audit.recordAs("user", userId, userName, action, "user", userId, details);
  }
}
