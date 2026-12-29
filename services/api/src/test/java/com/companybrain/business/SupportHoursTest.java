package com.companybrain.business;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.shared.ApiException;
import java.time.Instant;
import java.time.ZoneId;
import org.junit.jupiter.api.Test;

/** Support hours in words, and reply times that count only within them (ADR 0055). */
class SupportHoursTest {
  private static final ZoneId NAIROBI = ZoneId.of("Africa/Nairobi");

  @Test
  void readsHoursInWords() {
    assertThat(SupportHours.parse("Mon-Fri 08:00-17:00", NAIROBI).describe()).isEqualTo("Monday to Friday, 08:00 to 17:00 (Africa/Nairobi)");
    assertThat(SupportHours.parse("24/7", NAIROBI).roundTheClock()).isTrue();
    assertThat(SupportHours.parse("every day 08:00-20:00", NAIROBI).days()).hasSize(7);
    assertThatThrownBy(() -> SupportHours.parse("sometimes", NAIROBI)).isInstanceOf(ApiException.class);
  }

  @Test
  void readsTimesInWords() {
    assertThat(SupportHours.minutes("4 hours")).isEqualTo(240);
    assertThat(SupportHours.minutes("30 minutes")).isEqualTo(30);
    assertThat(SupportHours.minutes("2 days")).isEqualTo(2_880);
    assertThat(SupportHours.say(240)).isEqualTo("4 hours");
  }

  @Test
  void countsOnlyWithinSupportHours() {
    var weekdays = SupportHours.parse("Mon-Fri 08:00-17:00", NAIROBI);
    // Friday 2027-01-08 16:00 in Nairobi (13:00 UTC): one hour on Friday, three on Monday.
    Instant friday = Instant.parse("2027-01-08T13:00:00Z");
    assertThat(weekdays.addMinutes(friday, 240)).isEqualTo(Instant.parse("2027-01-11T08:00:00Z"));
    // Saturday counts from Monday's opening.
    assertThat(weekdays.addMinutes(Instant.parse("2027-01-09T09:00:00Z"), 60)).isEqualTo(Instant.parse("2027-01-11T06:00:00Z"));
    var always = SupportHours.parse("24/7", NAIROBI);
    assertThat(always.addMinutes(friday, 240)).isEqualTo(friday.plusSeconds(4 * 3600));
  }
}
