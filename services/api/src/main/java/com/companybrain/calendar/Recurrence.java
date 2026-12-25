package com.companybrain.calendar;

import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import com.companybrain.shared.Nullable;

/**
 * Expands a repeating event into the occurrences that fall in a range (ADR 0019 and its update).
 * A series repeats in its own time zone, so a 09:00 meeting stays at 09:00 across clock changes.
 */
final class Recurrence {
  static final int MAX_OCCURRENCES = 500;
  private static final int GUARD = 50_000;
  static final List<String> DAYS = List.of("MO", "TU", "WE", "TH", "FR", "SA", "SU");

  private Recurrence() {}

  /**
   * How a series repeats. {@code byDay} picks weekdays for a weekly series; {@code monthMode} is
   * "day" (the same date), "weekday" (the same nth weekday, such as the 2nd Tuesday) or "last" (the
   * last such weekday). A series ends on {@code until} (a date in its zone) or after {@code count}.
   */
  record Rule(String freq, int interval, @Nullable LocalDate until, @Nullable Integer count, List<String> byDay, String monthMode) {
    static Rule simple(String freq, int interval, @Nullable LocalDate until) {
      return new Rule(freq, interval, until, null, List.of(), "day");
    }

    boolean repeats() {
      return !"none".equals(freq);
    }
  }

  static boolean valid(String freq) {
    return List.of("none", "daily", "weekly", "monthly", "yearly").contains(freq);
  }

  /** The old form: a UTC series with no weekday rule. */
  static List<Instant> starts(Instant first, Duration length, String freq, int interval, @Nullable LocalDate until, Instant from, Instant to,
      Set<Instant> excluded) {
    return starts(first, length, ZoneOffset.UTC, Rule.simple(freq, interval, until), from, to, excluded);
  }

  /**
   * The start times of every occurrence overlapping [from, to). A single event returns itself if it
   * overlaps. Occurrences are counted from the first start, so "the 31st" doesn't drift after a short
   * month, and a count includes occurrences later removed, as in iCalendar.
   */
  static List<Instant> starts(Instant first, Duration length, ZoneId zone, Rule rule, Instant from, Instant to, Set<Instant> excluded) {
    var out = new ArrayList<Instant>();
    if (!rule.repeats()) {
      if (first.isBefore(to) && first.plus(length).isAfter(from) && !excluded.contains(first)) out.add(first);
      return out;
    }
    ZonedDateTime base = first.atZone(zone);
    LocalTime time = base.toLocalTime();
    int counted = 0;
    for (int i = 0; i < GUARD && out.size() < MAX_OCCURRENCES; i++) {
      for (ZonedDateTime at : candidates(base, time, zone, rule, i)) {
        if (at.isBefore(base)) continue;
        if (rule.until() != null && at.toLocalDate().isAfter(rule.until())) return out;
        if (rule.count() != null && counted >= rule.count()) return out;
        counted++;
        Instant start = at.toInstant();
        if (!start.isBefore(to)) return out;
        if (start.plus(length).isAfter(from) && !excluded.contains(start)) out.add(start);
        if (out.size() >= MAX_OCCURRENCES) return out;
      }
    }
    return out;
  }

  /** Whether {@code at} is one of the series' own start times (ignoring removals). */
  static boolean occursAt(Instant first, Duration length, ZoneId zone, Rule rule, Instant at) {
    return starts(first, length, zone, rule, at, at.plusSeconds(1), Set.of()).contains(at);
  }

  /** How many occurrences start before {@code before}; used when a series is split. */
  static int countBefore(Instant first, Duration length, ZoneId zone, Rule rule, Instant before) {
    return starts(first, Duration.ofSeconds(1), zone, rule, first, before, Set.of()).size();
  }

  /** The occurrences of step {@code i}: one for most rules, several for "weekly on these days". */
  private static List<ZonedDateTime> candidates(ZonedDateTime base, LocalTime time, ZoneId zone, Rule rule, int i) {
    long n = (long) i * rule.interval();
    return switch (rule.freq()) {
      case "daily" -> List.of(base.plusDays(n));
      case "weekly" -> {
        if (rule.byDay().isEmpty()) yield List.of(base.plusWeeks(n));
        LocalDate monday = base.toLocalDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).plusWeeks(n);
        var days = new TreeSet<Integer>();
        for (String d : rule.byDay()) days.add(DAYS.indexOf(d));
        var out = new ArrayList<ZonedDateTime>();
        for (int d : days) out.add(ZonedDateTime.of(monday.plusDays(d), time, zone));
        yield out;
      }
      case "monthly" -> {
        if ("day".equals(rule.monthMode())) yield List.of(base.plusMonths(n));
        LocalDate month = base.toLocalDate().withDayOfMonth(1).plusMonths(n);
        DayOfWeek dow = base.getDayOfWeek();
        LocalDate date = "last".equals(rule.monthMode())
            ? month.with(TemporalAdjusters.lastInMonth(dow))
            : month.with(TemporalAdjusters.dayOfWeekInMonth(nth(base.toLocalDate()), dow));
        // the 5th Tuesday doesn't exist in every month; that month is skipped
        yield date.getMonth() == month.getMonth() ? List.of(ZonedDateTime.of(date, time, zone)) : List.of();
      }
      default -> List.of(base.plusYears(n));
    };
  }

  /** Which weekday of its month a date is: 1 for the first Tuesday, up to 5. */
  static int nth(LocalDate d) {
    return (d.getDayOfMonth() - 1) / 7 + 1;
  }
}
