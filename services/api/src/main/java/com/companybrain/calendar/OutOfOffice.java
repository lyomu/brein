package com.companybrain.calendar;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/**
 * Approved leave, read by the calendar to show "Out of office" and to count people as busy. The
 * operations module, which owns leave, implements it, so the calendar doesn't depend on operations.
 * Only dates come back: never the kind of leave or the reason.
 */
public interface OutOfOffice {
  record Away(UUID membershipId, LocalDate from, LocalDate to) {}

  /** Approved leave of these people overlapping [from, to], dates inclusive. */
  List<Away> approvedBetween(Collection<UUID> people, LocalDate from, LocalDate to);
}
