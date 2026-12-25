package com.companybrain.calendar;

import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;

/**
 * Repeat rules as RFC 5545 RRULE text, for calendar sync. Only what a Company Brain series can say is
 * read: daily, weekly (on chosen days), monthly (on a date, the nth or the last weekday) and yearly,
 * with an interval and an end date or count. Anything more (BYSETPOS, several monthly weekdays, hours)
 * is reported as unsupported, and the caller takes the occurrences one by one instead.
 */
public final class RRules {
  private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyyMMdd");
  private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss");

  private RRules() {}

  /** What a rule read from outside became. {@code rule} is null when it doesn't repeat or can't be expressed. */
  public record Parsed(@Nullable Events.RecurrenceRule rule, boolean supported) {}

  /** The RRULE (without "RRULE:") for a series starting at {@code start} in {@code zone}, or null when it doesn't repeat. */
  public static @Nullable String write(Events.RecurrenceRule r, Instant start, ZoneId zone) {
    var rule = new Recurrence.Rule(r.freq(), Math.max(1, r.interval()), r.until(), r.count(), r.byDay() == null ? List.of() : r.byDay(),
        r.monthMode() == null ? "day" : r.monthMode());
    String base = Ics.rrule(rule);
    if (base == null) return null;
    String monthly = Ics.monthlyByDay(rule, start.atZone(zone).toLocalDate());
    return monthly == null ? base : base + ";BYDAY=" + monthly;
  }

  public static Parsed parse(@Nullable String rrule, Instant start, ZoneId zone) {
    if (rrule == null || rrule.isBlank()) return new Parsed(null, true);
    String text = rrule.strip();
    if (text.regionMatches(true, 0, "RRULE:", 0, 6)) text = text.substring(6);
    var parts = new HashMap<String, String>();
    for (String p : text.split(";")) {
      int eq = p.indexOf('=');
      if (eq <= 0) return new Parsed(null, false);
      parts.put(p.substring(0, eq).toUpperCase(Locale.ROOT), p.substring(eq + 1).toUpperCase(Locale.ROOT));
    }
    parts.remove("WKST");
    String freq = parts.remove("FREQ");
    if (freq == null || !List.of("DAILY", "WEEKLY", "MONTHLY", "YEARLY").contains(freq)) return new Parsed(null, false);
    int interval = 1;
    LocalDate until = null;
    Integer count = null;
    try {
      if (parts.containsKey("INTERVAL")) interval = Integer.parseInt(parts.remove("INTERVAL"));
      if (parts.containsKey("COUNT")) count = Integer.parseInt(parts.remove("COUNT"));
      if (parts.containsKey("UNTIL")) until = untilDate(parts.remove("UNTIL"), zone);
    } catch (RuntimeException e) {
      return new Parsed(null, false);
    }
    if (interval < 1 || interval > 52 || (count != null && (count < 1 || count > 500)) || (count != null && until != null)) return new Parsed(null, false);
    LocalDate first = start.atZone(zone).toLocalDate();
    var byDay = new ArrayList<String>();
    String monthMode = "day";
    String days = parts.remove("BYDAY");
    String monthDay = parts.remove("BYMONTHDAY");
    String month = parts.remove("BYMONTH");
    if (!parts.isEmpty()) return new Parsed(null, false);
    String lower = freq.toLowerCase(Locale.ROOT);
    switch (freq) {
      case "DAILY" -> {
        if (days != null || monthDay != null || month != null) return new Parsed(null, false);
      }
      case "WEEKLY" -> {
        if (monthDay != null || month != null) return new Parsed(null, false);
        if (days != null) {
          for (String d : days.split(",")) {
            if (!Recurrence.DAYS.contains(d)) return new Parsed(null, false);
            if (!byDay.contains(d)) byDay.add(d);
          }
        }
      }
      case "MONTHLY" -> {
        if (month != null) return new Parsed(null, false);
        if (monthDay != null && (days != null || Integer.parseInt(monthDay) != first.getDayOfMonth())) return new Parsed(null, false);
        if (days != null) {
          if (days.contains(",") || days.length() < 3) return new Parsed(null, false);
          String day = days.substring(days.length() - 2);
          String ord = days.substring(0, days.length() - 2);
          if (!day.equals(Recurrence.DAYS.get(first.getDayOfWeek().getValue() - 1))) return new Parsed(null, false);
          if (ord.equals("-1")) {
            if (first.plusWeeks(1).getMonth() == first.getMonth()) return new Parsed(null, false);
            monthMode = "last";
          } else if (ord.matches("\\+?[1-4]") && Integer.parseInt(ord.replace("+", "")) == Recurrence.nth(first)) {
            monthMode = "weekday";
          } else {
            return new Parsed(null, false);
          }
        }
      }
      default -> { // YEARLY: only on the start's own date
        if (days != null || (monthDay != null && Integer.parseInt(monthDay) != first.getDayOfMonth())
            || (month != null && Integer.parseInt(month) != first.getMonthValue())) return new Parsed(null, false);
      }
    }
    return new Parsed(new Events.RecurrenceRule(lower, interval, until, count, byDay, monthMode), true);
  }

  private static LocalDate untilDate(String v, ZoneId zone) {
    if (v.length() == 8) return LocalDate.parse(v, DATE);
    if (v.endsWith("Z")) return java.time.LocalDateTime.parse(v.substring(0, 15), STAMP).toInstant(ZoneOffset.UTC).atZone(zone).toLocalDate();
    return java.time.LocalDateTime.parse(v.substring(0, 15), STAMP).toLocalDate();
  }

  /** MO, TU, ... SU. */
  public static String dayCode(java.time.DayOfWeek d) {
    return Recurrence.DAYS.get(d.getValue() - 1);
  }

  public static java.time.DayOfWeek dayOf(String code) {
    int i = Recurrence.DAYS.indexOf(code);
    if (i < 0) throw new IllegalArgumentException(code);
    return java.time.DayOfWeek.of(i + 1);
  }

  /** EXDATE lines for removed occurrences, in the form calendar apps read back exactly. */
  public static @Nullable String exdate(List<Instant> removed, boolean allDay, ZoneId zone) {
    if (removed.isEmpty()) return null;
    var values = new ArrayList<String>();
    for (Instant r : removed) values.add(allDay ? DATE.format(r.atZone(ZoneOffset.UTC)) : STAMP.format(r.atZone(zone)));
    return allDay ? "EXDATE;VALUE=DATE:" + String.join(",", values) : "EXDATE;TZID=" + zone.getId() + ":" + String.join(",", values);
  }
}
