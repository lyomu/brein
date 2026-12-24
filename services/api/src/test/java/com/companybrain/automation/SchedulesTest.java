package com.companybrain.automation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.shared.ApiException;
import java.time.Instant;
import org.junit.jupiter.api.Test;

/** When scheduled workflows run, in their own time zone, across clock changes (ADR 0042). */
class SchedulesTest {
  private static Schedules.Schedule s(String frequency, String time, Integer weekday, Integer day, String zone) {
    return new Schedules.Schedule(frequency, time, weekday, day, zone);
  }

  @Test
  void dailyRunsAtTheLocalTimeTodayOrTomorrow() {
    var daily = s("daily", "09:00", null, null, "Africa/Lagos"); // UTC+1
    assertThat(Schedules.next(daily, Instant.parse("2027-01-04T07:00:00Z"))).isEqualTo(Instant.parse("2027-01-04T08:00:00Z"));
    assertThat(Schedules.next(daily, Instant.parse("2027-01-04T08:00:00Z"))).isEqualTo(Instant.parse("2027-01-05T08:00:00Z"));
  }

  @Test
  void weeklyAndMonthlyPickTheirDay() {
    // 2027-01-04 is a Monday
    assertThat(Schedules.next(s("weekly", "17:30", 5, null, "UTC"), Instant.parse("2027-01-04T00:00:00Z"))).isEqualTo(Instant.parse("2027-01-08T17:30:00Z"));
    assertThat(Schedules.next(s("monthly", "06:00", null, 1, "UTC"), Instant.parse("2027-01-04T00:00:00Z"))).isEqualTo(Instant.parse("2027-02-01T06:00:00Z"));
  }

  @Test
  void aTimeSkippedByTheClockChangeRunsAtTheFirstMomentThatExists() {
    // London skips 01:00-02:00 on 2027-03-28
    var night = s("daily", "01:30", null, null, "Europe/London");
    assertThat(Schedules.next(night, Instant.parse("2027-03-27T12:00:00Z"))).isEqualTo(Instant.parse("2027-03-28T01:30:00Z"));
    assertThat(Schedules.next(night, Instant.parse("2027-06-01T12:00:00Z"))).isEqualTo(Instant.parse("2027-06-02T00:30:00Z"));
  }

  @Test
  void badSchedulesAreRefusedWithAReason() {
    assertThatThrownBy(() -> Schedules.check(s("hourly", "09:00", null, null, "UTC"))).isInstanceOf(ApiException.class);
    assertThatThrownBy(() -> Schedules.check(s("weekly", "09:00", 8, null, "UTC"))).hasMessageContaining("day of the week");
    assertThatThrownBy(() -> Schedules.check(s("monthly", "09:00", null, 31, "UTC"))).hasMessageContaining("1 to 28");
    assertThatThrownBy(() -> Schedules.check(s("daily", "9am", null, null, "UTC"))).hasMessageContaining("09:00");
    assertThatThrownBy(() -> Schedules.check(s("daily", "09:00", null, null, "Mars/Base"))).hasMessageContaining("time zone");
  }
}
