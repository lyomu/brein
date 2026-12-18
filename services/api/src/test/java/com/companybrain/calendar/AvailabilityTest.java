package com.companybrain.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.calendar.Availability.Block;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class AvailabilityTest {
  private static Block b(String from, String to) {
    return new Block(Instant.parse(from), Instant.parse(to));
  }

  @Test
  void overlappingAndTouchingBlocksMergeIntoOne() {
    var merged = Availability.merge(List.of(b("2026-03-10T10:00:00Z", "2026-03-10T11:00:00Z"), b("2026-03-10T09:00:00Z", "2026-03-10T10:00:00Z"),
        b("2026-03-10T10:30:00Z", "2026-03-10T10:45:00Z"), b("2026-03-10T13:00:00Z", "2026-03-10T14:00:00Z")));
    assertThat(merged).containsExactly(b("2026-03-10T09:00:00Z", "2026-03-10T11:00:00Z"), b("2026-03-10T13:00:00Z", "2026-03-10T14:00:00Z"));
  }

  @Test
  void slotsSkipBusyTimeAndWeekendsAndStayInsideWorkingHours() {
    // Friday 6 March 2026 and the weekend after it; working hours 9 to 12 UTC; busy 9:00 to 10:30 on Friday.
    var busy = List.of(b("2026-03-06T09:00:00Z", "2026-03-06T10:30:00Z"));
    var slots = Availability.Slots.find(busy, 60, Instant.parse("2026-03-06T00:00:00Z"), Instant.parse("2026-03-10T00:00:00Z"), 9, 12, 0);
    assertThat(slots.get(0)).isEqualTo(b("2026-03-06T10:30:00Z", "2026-03-06T11:30:00Z"));
    assertThat(slots.get(1)).isEqualTo(b("2026-03-06T11:00:00Z", "2026-03-06T12:00:00Z"));
    assertThat(slots.get(2).startsAt()).isEqualTo(Instant.parse("2026-03-09T09:00:00Z")); // Saturday and Sunday are skipped
  }

  @Test
  void workingHoursFollowTheAskersOffset() {
    // 9 to 11 in a zone two hours ahead of UTC means 7:00 to 9:00 UTC.
    var slots = Availability.Slots.find(List.of(), 60, Instant.parse("2026-03-09T00:00:00Z"), Instant.parse("2026-03-10T00:00:00Z"), 9, 11, 120);
    assertThat(slots.get(0)).isEqualTo(b("2026-03-09T07:00:00Z", "2026-03-09T08:00:00Z"));
  }
}
