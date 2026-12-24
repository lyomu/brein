package com.companybrain.identity;

import java.time.Instant;
import java.util.UUID;

/** Whether a platform staff session still counts. Implemented by the platform module, which owns staff accounts. */
public interface StaffSessions {
  boolean stillValid(UUID staffId, Instant signedInAt);
}
