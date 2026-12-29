package com.companybrain.business;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.TextStyle;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

/**
 * When a client's clock runs (ADR 0055): round the clock, or some weekdays between two times, in one
 * time zone. Counting time "in support hours" skips nights and days off. No holiday calendar yet.
 */
public record SupportHours(ZoneId zone, boolean roundTheClock, Set<DayOfWeek> days, @Nullable LocalTime from, @Nullable LocalTime to) {
  private static final List<String> NAMES = List.of("mon", "tue", "wed", "thu", "fri", "sat", "sun");
  private static final Pattern RANGE = Pattern.compile("(\\d{1,2})[:.](\\d{2})\\s*[-–to]+\\s*(\\d{1,2})[:.](\\d{2})");

  public SupportHours {
    days = days.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(days);
    if (!roundTheClock && (days.isEmpty() || from == null || to == null || !from.isBefore(to))) {
      throw ApiException.badRequest("bad_hours", "Give support hours such as Mon-Fri 08:00-17:00, or 24/7.");
    }
  }

  public static ZoneId zone(@Nullable String name) {
    try {
      return ZoneId.of(name == null || name.isBlank() ? "UTC" : name.strip());
    } catch (DateTimeException e) {
      throw ApiException.badRequest("bad_time_zone", "Give a time zone such as Africa/Nairobi.");
    }
  }

  /** Reads "24/7", "Mon-Fri 08:00-17:00", "Mon, Wed 09:00-12:00" or "every day 08:00-20:00". */
  public static SupportHours parse(String text, ZoneId zone) {
    String t = text == null ? "" : text.strip().toLowerCase(Locale.ROOT);
    if (t.isEmpty()) throw ApiException.badRequest("bad_hours", "Give support hours such as Mon-Fri 08:00-17:00, or 24/7.");
    if (t.equals("24/7") || t.contains("round the clock") || t.contains("24 hours")) return new SupportHours(zone, true, EnumSet.allOf(DayOfWeek.class), null, null);
    var m = RANGE.matcher(t);
    if (!m.find()) throw ApiException.badRequest("bad_hours", "Give support hours such as Mon-Fri 08:00-17:00, or 24/7.");
    LocalTime from;
    LocalTime to;
    try {
      from = LocalTime.of(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)));
      to = LocalTime.of(Integer.parseInt(m.group(3)), Integer.parseInt(m.group(4)));
    } catch (DateTimeException e) {
      throw ApiException.badRequest("bad_hours", "Give support hours such as Mon-Fri 08:00-17:00, or 24/7.");
    }
    String dayPart = t.substring(0, m.start()).strip();
    var days = EnumSet.noneOf(DayOfWeek.class);
    if (dayPart.isEmpty() || dayPart.contains("every day") || dayPart.contains("daily")) {
      days = EnumSet.allOf(DayOfWeek.class);
    } else if (dayPart.contains("weekday")) {
      days = EnumSet.range(DayOfWeek.MONDAY, DayOfWeek.FRIDAY);
    } else {
      for (String part : dayPart.split("[,;&]|\\band\\b")) {
        String p = part.strip();
        if (p.isEmpty()) continue;
        String[] ends = p.split("\\s*[-–]\\s*|\\s+to\\s+");
        DayOfWeek a = day(ends[0]);
        DayOfWeek b = ends.length > 1 ? day(ends[1]) : a;
        for (DayOfWeek d = a; ; d = d.plus(1)) {
          days.add(d);
          if (d == b) break;
        }
      }
    }
    return new SupportHours(zone, false, days, from, to);
  }

  private static DayOfWeek day(String word) {
    String w = word.strip();
    for (int i = 0; i < NAMES.size(); i++) if (w.startsWith(NAMES.get(i))) return DayOfWeek.of(i + 1);
    throw ApiException.badRequest("bad_hours", "Name days as Mon to Sun, such as Mon-Fri 08:00-17:00.");
  }

  /** The days as stored: 1 for Monday to 7 for Sunday. */
  public Integer[] dayNumbers() {
    return days.stream().map(DayOfWeek::getValue).toArray(Integer[]::new);
  }

  public static SupportHours of(ZoneId zone, boolean roundTheClock, @Nullable Object[] days, @Nullable LocalTime from, @Nullable LocalTime to) {
    var set = EnumSet.noneOf(DayOfWeek.class);
    if (days != null) for (Object d : days) set.add(DayOfWeek.of(((Number) d).intValue()));
    return new SupportHours(zone, roundTheClock, roundTheClock ? EnumSet.allOf(DayOfWeek.class) : set, from, to);
  }

  /** In plain words, such as "Monday to Friday, 08:00 to 17:00 (Africa/Nairobi)". */
  public String describe() {
    if (roundTheClock) return "round the clock, every day";
    var sorted = new TreeSet<>(days);
    String d;
    boolean run = sorted.last().getValue() - sorted.first().getValue() + 1 == sorted.size();
    if (sorted.size() == 7) d = "every day";
    else if (run && sorted.size() > 2) d = name(sorted.first()) + " to " + name(sorted.last());
    else d = String.join(", ", sorted.stream().map(SupportHours::name).toList());
    return d + ", " + from + " to " + to + " (" + zone.getId() + ")";
  }

  private static String name(DayOfWeek d) {
    return d.getDisplayName(TextStyle.FULL, Locale.ENGLISH);
  }

  /** The moment {@code minutes} of support time have passed after {@code start}. */
  public Instant addMinutes(Instant start, long minutes) {
    if (roundTheClock) return start.plus(Duration.ofMinutes(minutes));
    long left = minutes;
    ZonedDateTime t = start.atZone(zone);
    for (int guard = 0; guard < 3_700; guard++) {
      if (days.contains(t.getDayOfWeek())) {
        ZonedDateTime open = t.toLocalDate().atTime(from).atZone(zone);
        ZonedDateTime close = t.toLocalDate().atTime(to).atZone(zone);
        ZonedDateTime begin = t.isBefore(open) ? open : t;
        if (begin.isBefore(close)) {
          long available = Duration.between(begin, close).toMinutes();
          if (left <= available) return begin.plusMinutes(left).toInstant();
          left -= available;
        }
      }
      t = t.toLocalDate().plusDays(1).atStartOfDay(zone);
    }
    throw new IllegalStateException("Support hours never open");
  }

  /** "4 hours", "30 minutes" or "2 days" into minutes. */
  public static int minutes(String text) {
    String t = text == null ? "" : text.strip().toLowerCase(Locale.ROOT);
    var m = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)\\b").matcher(t);
    if (!m.find()) throw ApiException.badRequest("bad_time", "Give a time such as 4 hours or 30 minutes.");
    double n = Double.parseDouble(m.group(1));
    String unit = m.group(2);
    double minutes = unit.startsWith("m") ? n : unit.startsWith("h") ? n * 60 : n * 60 * 24;
    if (minutes < 1 || minutes > 525_600) throw ApiException.badRequest("bad_time", "Give a time between a minute and a year.");
    return (int) Math.round(minutes);
  }

  /** Minutes as people say them: "30 minutes", "4 hours", "1 day 2 hours". */
  public static String say(int minutes) {
    if (minutes % (60 * 24) == 0) return plural(minutes / (60 * 24), "day");
    if (minutes % 60 == 0) return plural(minutes / 60, "hour");
    if (minutes > 60) return plural(minutes / 60, "hour") + " " + plural(minutes % 60, "minute");
    return plural(minutes, "minute");
  }

  private static String plural(int n, String unit) {
    return n + " " + unit + (n == 1 ? "" : "s");
  }
}
