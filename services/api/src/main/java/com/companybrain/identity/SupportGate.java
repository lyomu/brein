package com.companybrain.identity;

import com.companybrain.shared.SupportContext;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Support sessions, as the security chain sees them (ADR 0041 decisions 30-32). Implemented by the support module, which owns grants
 * and sessions; identity only asks.
 */
public interface SupportGate {
  /** The session, if it is still open in this workspace: not left, not revoked and not past its end. Checked on every request. */
  Optional<SupportContext.Session> check(UUID sessionId, UUID tenantId);

  /** Whether this support session, with the areas and repairs it was given, may make this request. Anything not listed is refused. */
  boolean allows(String method, String path, SupportContext.Session session);

  /** Records a read the session made, in the workspace's and the staff audit logs. */
  void viewed(SupportContext.Session session, String path);
}
