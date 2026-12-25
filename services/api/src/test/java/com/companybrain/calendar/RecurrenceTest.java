package com.companybrain.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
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

  private static final ZoneId LONDON = ZoneId.of("Europe/London");

  private static Recurrence.Rule rule(String freq, Integer count, List<String> byDay, String mode) {
    return new Recurrence.Rule(freq, 1, null, count, byDay, mode);
  }

  @Test
  void aSeriesKeepsItsLocalTimeAcrossAClockChange() {
    // 09:00 in London is 09:00 UTC in March before the change on the 29th, 08:00 UTC after it.
    var start = Instant.parse("2026-03-27T09:00:00Z");
    var all = Recurrence.starts(start, HOUR, LONDON, rule("daily", null, List.of(), "day"), Instant.parse("2026-03-27T00:00:00Z"),
        Instant.parse("2026-03-31T00:00:00Z"), Set.of());
    assertThat(all).containsExactly(Instant.parse("2026-03-27T09:00:00Z"), Instant.parse("2026-03-28T09:00:00Z"),
        Instant.parse("2026-03-29T08:00:00Z"), Instant.parse("2026-03-30T08:00:00Z"));
  }

  @Test
  void weeklyOnChosenDaysEndsAfterACount() {
    var start = Instant.parse("2026-03-02T09:00:00Z"); // a Monday
    var all = Recurrence.starts(start, HOUR, java.time.ZoneOffset.UTC, rule("weekly", 5, List.of("MO", "WE"), "day"),
        Instant.parse("2026-03-01T00:00:00Z"), Instant.parse("2026-06-01T00:00:00Z"), Set.of());
    assertThat(all).containsExactly(Instant.parse("2026-03-02T09:00:00Z"), Instant.parse("2026-03-04T09:00:00Z"),
        Instant.parse("2026-03-09T09:00:00Z"), Instant.parse("2026-03-11T09:00:00Z"), Instant.parse("2026-03-16T09:00:00Z"));
  }

  @Test
  void monthlyOnTheLastFridayAndOnTheSecondTuesday() {
    var lastFriday = Recurrence.starts(Instant.parse("2026-01-30T15:00:00Z"), HOUR, java.time.ZoneOffset.UTC, rule("monthly", 3, List.of(), "last"),
        Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-12-01T00:00:00Z"), Set.of());
    assertThat(lastFriday).containsExactly(Instant.parse("2026-01-30T15:00:00Z"), Instant.parse("2026-02-27T15:00:00Z"),
        Instant.parse("2026-03-27T15:00:00Z"));
    var secondTuesday = Recurrence.starts(Instant.parse("2026-01-13T15:00:00Z"), HOUR, java.time.ZoneOffset.UTC, rule("monthly", 2, List.of(), "weekday"),
        Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-12-01T00:00:00Z"), Set.of());
    assertThat(secondTuesday).containsExactly(Instant.parse("2026-01-13T15:00:00Z"), Instant.parse("2026-02-10T15:00:00Z"));
  }

  @Test
  void aCountIncludesRemovedOccurrencesAndOccursAtIgnoresThem() {
    var start = Instant.parse("2026-03-02T09:00:00Z");
    var r = rule("daily", 3, List.of(), "day");
    var all = Recurrence.starts(start, HOUR, java.time.ZoneOffset.UTC, r, Instant.parse("2026-03-01T00:00:00Z"), Instant.parse("2026-04-01T00:00:00Z"),
        Set.of(Instant.parse("2026-03-03T09:00:00Z")));
    assertThat(all).containsExactly(Instant.parse("2026-03-02T09:00:00Z"), Instant.parse("2026-03-04T09:00:00Z"));
    assertThat(Recurrence.occursAt(start, HOUR, java.time.ZoneOffset.UTC, r, Instant.parse("2026-03-03T09:00:00Z"))).isTrue();
    assertThat(Recurrence.occursAt(start, HOUR, java.time.ZoneOffset.UTC, r, Instant.parse("2026-03-05T09:00:00Z"))).isFalse();
    assertThat(Recurrence.countBefore(start, HOUR, java.time.ZoneOffset.UTC, r, Instant.parse("2026-03-04T09:00:00Z"))).isEqualTo(2);
  }

  @Test
  void zonesAreNamedSoBrowsersAndCalendarFilesAcceptThem() {
    assertThat(Occurrences.zone(null).getId()).isEqualTo("UTC");
    assertThat(Occurrences.zone("Z").getId()).isEqualTo("UTC");
    assertThat(Occurrences.zone("Mars/Base").getId()).isEqualTo("UTC");
    assertThat(Occurrences.zone("Europe/London").getId()).isEqualTo("Europe/London");
  }
}
