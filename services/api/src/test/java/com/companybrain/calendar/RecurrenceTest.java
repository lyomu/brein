package com.companybrain.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Set;
import org.junit.jupiter.api.Test;

class RecurrenceTest {
  private static final Duration HOUR = Duration.ofHours(1);

  @Test
  void aSingleEventAppearsOnlyWhenItOverlapsTheRange() {
    var start = Instant.parse("2026-03-10T09:00:00Z");
    assertThat(Recurrence.starts(start, HOUR, "none", 1, null, Instant.parse("2026-03-01T00:00:00Z"), Instant.parse("2026-04-01T00:00:00Z"), Set.of()))
        .containsExactly(start);
    assertThat(Recurrence.starts(start, HOUR, "none", 1, null, Instant.parse("2026-04-01T00:00:00Z"), Instant.parse("2026-05-01T00:00:00Z"), Set.of()))
        .isEmpty();
  }

  @Test
  void weeklyEventsRepeatEveryNWeeksUntilTheEndDate() {
    var start = Instant.parse("2026-03-02T09:00:00Z"); // a Monday
    var all = Recurrence.starts(start, HOUR, "weekly", 2, LocalDate.parse("2026-04-15"), Instant.parse("2026-03-01T00:00:00Z"),
        Instant.parse("2026-06-01T00:00:00Z"), Set.of());
    assertThat(all).containsExactly(Instant.parse("2026-03-02T09:00:00Z"), Instant.parse("2026-03-16T09:00:00Z"),
        Instant.parse("2026-03-30T09:00:00Z"), Instant.parse("2026-04-13T09:00:00Z"));
  }

  @Test
  void monthlyEventsOnTheThirtyFirstDoNotDriftAfterAShortMonth() {
    var start = Instant.parse("2026-01-31T10:00:00Z");
    var all = Recurrence.starts(start, HOUR, "monthly", 1, null, Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-05-01T00:00:00Z"), Set.of());
    assertThat(all).containsExactly(Instant.parse("2026-01-31T10:00:00Z"), Instant.parse("2026-02-28T10:00:00Z"),
        Instant.parse("2026-03-31T10:00:00Z"), Instant.parse("2026-04-30T10:00:00Z"));
  }

  @Test
  void aSkippedOccurrenceIsLeftOutAndAnOngoingOneStillCounts() {
    var start = Instant.parse("2026-03-02T23:30:00Z");
    var skipped = Instant.parse("2026-03-03T23:30:00Z");
    var all = Recurrence.starts(start, HOUR, "daily", 1, null, Instant.parse("2026-03-03T00:00:00Z"), Instant.parse("2026-03-05T00:00:00Z"), Set.of(skipped));
    // The 2nd's occurrence runs to 00:30 on the 3rd, so it overlaps the range; the 3rd is skipped.
    assertThat(all).containsExactly(Instant.parse("2026-03-02T23:30:00Z"), Instant.parse("2026-03-04T23:30:00Z"));
  }
}
