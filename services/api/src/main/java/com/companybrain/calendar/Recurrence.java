package com.companybrain.calendar;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Expands a repeating event into the occurrences that fall in a date range (ADR 0019). */
final class Recurrence {
  static final int MAX_OCCURRENCES = 500;
  private static final int GUARD = 50_000;

  private Recurrence() {}

  static boolean valid(String freq) {
    return List.of("none", "daily", "weekly", "monthly", "yearly").contains(freq);
  }

  /**
   * The start times of every occurrence overlapping [from, to). A single event returns itself if it
   * overlaps. Occurrence i is the first start moved on by i × interval units, always counted from
   * the first start, so "the 31st" doesn't drift after a short month.
   */
  static List<Instant> starts(Instant first, Duration length, String freq, int interval, LocalDate until, Instant from, Instant to,
      Set<Instant> excluded) {
    var out = new ArrayList<Instant>();
    if ("none".equals(freq)) {
      if (first.isBefore(to) && first.plus(length).isAfter(from) && !excluded.contains(first)) out.add(first);
      return out;
    }
    ZonedDateTime base = first.atZone(ZoneOffset.UTC);
    for (int i = 0; i < GUARD && out.size() < MAX_OCCURRENCES; i++) {
      long n = (long) i * interval;
      ZonedDateTime at = switch (freq) {
        case "daily" -> base.plusDays(n);
        case "weekly" -> base.plusWeeks(n);
        case "monthly" -> base.plusMonths(n);
        default -> base.plusYears(n);
      };
      Instant start = at.toInstant();
      if (!start.isBefore(to)) break;
      if (until != null && at.toLocalDate().isAfter(until)) break;
      if (start.plus(length).isAfter(from) && !excluded.contains(start)) out.add(start);
    }
    return out;
  }
}
