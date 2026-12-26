package com.companybrain.organisation;

import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.UUID;

/**
 * Whether someone is on approved leave on a day, for the "Out today" badge on a profile. Operations,
 * which owns leave, implements it, so this module doesn't depend on operations. Dates only: never the
 * kind of leave or the reason.
 */
public interface PersonAway {
  /** The last day of the approved leave covering this day, or null when the person is in. */
  @Nullable
  LocalDate awayUntil(UUID membershipId, LocalDate day);
}
