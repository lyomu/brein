package com.companybrain.automation;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;

/** When a scheduled workflow runs: daily, weekly or monthly at a time of day, in a time zone (ADR 0042). */
final class Schedules {
  private Schedules() {}

  public record Schedule(@Schema(allowableValues = {"daily", "weekly", "monthly"}) String frequency, String time,
      @Nullable @Schema(description = "1 is Monday, 7 is Sunday. Weekly only.") Integer weekday,
      @Nullable @Schema(description = "1 to 28. Monthly only.") Integer day, String timeZone) {}

  /** Throws a clear error when the schedule can't be used. */
  static void check(@Nullable Schedule s) {
    if (s == null) throw ApiException.badRequest("bad_schedule", "Say when the workflow runs.");
    switch (String.valueOf(s.frequency())) {
      case "daily" -> { }
      case "weekly" -> {
        if (s.weekday() == null || s.weekday() < 1 || s.weekday() > 7) throw ApiException.badRequest("bad_schedule", "Choose the day of the week.");
      }
      case "monthly" -> {
        if (s.day() == null || s.day() < 1 || s.day() > 28) throw ApiException.badRequest("bad_schedule", "Choose a day of the month from 1 to 28.");
      }
      default -> throw ApiException.badRequest("bad_schedule", "Run it daily, weekly or monthly.");
    }
    time(s);
    zone(s);
  }

  private static LocalTime time(Schedule s) {
    try {
      return LocalTime.parse(String.valueOf(s.time()));
    } catch (DateTimeParseException e) {
      throw ApiException.badRequest("bad_schedule", "Give the time as hours and minutes, for example 09:00.");
    }
  }

  private static ZoneId zone(Schedule s) {
    try {
      return ZoneId.of(String.valueOf(s.timeZone()));
    } catch (DateTimeException e) {
      throw ApiException.badRequest("bad_schedule", "That isn't a time zone we recognise, for example Europe/London.");
    }
  }

  /** The first time the schedule falls strictly after {@code after}. A time skipped by a clock change runs at the first moment that exists. */
  static Instant next(Schedule s, Instant after) {
    var zone = zone(s);
    var at = time(s);
    LocalDate day = after.atZone(zone).toLocalDate();
    for (int i = 0; i < 800; i++, day = day.plusDays(1)) {
      boolean fits = switch (s.frequency()) {
        case "weekly" -> day.getDayOfWeek().getValue() == s.weekday();
        case "monthly" -> day.getDayOfMonth() == s.day();
        default -> true;
      };
      if (!fits) continue;
      Instant when = ZonedDateTime.of(day, at, zone).toInstant();
      if (when.isAfter(after)) return when;
    }
    throw new IllegalStateException("No time found for the schedule");
  }
}
