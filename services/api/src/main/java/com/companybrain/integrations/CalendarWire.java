package com.companybrain.integrations;

import com.companybrain.calendar.Events;
import com.companybrain.calendar.RRules;
import com.companybrain.shared.Nullable;
import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import tools.jackson.databind.JsonNode;

/**
 * How events look on the wire for Google Calendar and Microsoft Graph (ADR 0025): single events, all-day
 * events (whole days, written as dates) and series with their repeat rule and removed dates.
 */
final class CalendarWire {
  private CalendarWire() {}

  private static final DateTimeFormatter LOCAL = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");
  private static final List<String> ORDINALS = List.of("first", "second", "third", "fourth");

  static String zoneOrUtc(@Nullable String id) {
    if (id == null || id.isBlank()) return "UTC";
    try {
      return ZoneId.of(id).getId();
    } catch (DateTimeException e) {
      return "UTC"; // e.g. a Windows zone name from Outlook; the series is then kept in UTC
    }
  }

  private static ZoneId expandZone(Adapter.OutEvent e) {
    return e.allDay() ? ZoneOffset.UTC : ZoneId.of(zoneOrUtc(e.timeZone()));
  }

  // ---- Google -------------------------------------------------------------------------------

  static Instant googleWhen(JsonNode t) {
    if (t.has("dateTime")) return OffsetDateTime.parse(t.path("dateTime").asString()).toInstant();
    return LocalDate.parse(t.path("date").asString()).atStartOfDay(ZoneOffset.UTC).toInstant();
  }

  /** Reads Google's events list (singleEvents=false); {@code instances} fetches a series' dates when its rule can't be kept. */
  static List<Adapter.ExtEvent> googleList(JsonNode items, java.util.function.Function<String, JsonNode> instances) {
    var out = new ArrayList<Adapter.ExtEvent>();
    for (JsonNode e : items) {
      String id = e.path("id").asString();
      String etag = e.path("etag").asString("");
      String seriesId = e.hasNonNull("recurringEventId") ? e.path("recurringEventId").asString() : null;
      boolean cancelled = "cancelled".equals(e.path("status").asString(""));
      if (seriesId != null) {
        Instant original = googleWhen(e.path("originalStartTime"));
        if (cancelled) {
          out.add(new Adapter.ExtEvent(id, "", original, original, etag, false, "UTC", null, List.of(), seriesId, original, true, null));
        } else {
          out.add(new Adapter.ExtEvent(id, e.path("summary").asString("(no title)"), googleWhen(e.path("start")), googleWhen(e.path("end")), etag,
              e.path("start").has("date"), "UTC", null, List.of(), seriesId, original, false, null));
        }
        continue;
      }
      if (cancelled) continue;
      boolean allDay = e.path("start").has("date");
      Instant start = googleWhen(e.path("start"));
      Instant end = googleWhen(e.path("end"));
      String zone = allDay ? "UTC" : zoneOrUtc(e.path("start").path("timeZone").asString(null));
      String title = e.path("summary").asString("(no title)");
      String rrule = null;
      boolean other = false;
      var removed = new ArrayList<Instant>();
      for (JsonNode line : e.path("recurrence")) {
        String l = line.asString("");
        if (l.startsWith("RRULE:")) {
          if (rrule != null) other = true;
          rrule = l.substring(6);
        } else if (l.startsWith("EXDATE")) {
          removed.addAll(exdates(l, allDay, ZoneId.of(zone)));
        } else {
          other = true; // RDATE and the like
        }
      }
      if (rrule == null) {
        out.add(new Adapter.ExtEvent(id, title, start, end, etag, allDay, zone, null, List.of(), null, null, false, null));
        continue;
      }
      var parsed = RRules.parse(rrule, start, allDay ? ZoneOffset.UTC : ZoneId.of(zone));
      if (!other && parsed.supported() && parsed.rule() != null) {
        out.add(new Adapter.ExtEvent(id, title, start, end, etag, allDay, zone, parsed.rule(), removed, null, null, false, null));
        continue;
      }
      for (JsonNode i : instances.apply(id).path("items")) {
        if ("cancelled".equals(i.path("status").asString(""))) continue;
        out.add(new Adapter.ExtEvent(i.path("id").asString(), i.path("summary").asString(title), googleWhen(i.path("start")), googleWhen(i.path("end")),
            i.path("etag").asString(""), i.path("start").has("date"), zone, null, List.of(), null, null, false, id));
      }
    }
    return out;
  }

  static Map<String, Object> googleBody(Adapter.OutEvent e) {
    var m = new LinkedHashMap<String, Object>();
    m.put("summary", e.title());
    if (e.allDay()) {
      m.put("start", Map.of("date", e.start().atZone(ZoneOffset.UTC).toLocalDate().toString()));
      m.put("end", Map.of("date", e.end().atZone(ZoneOffset.UTC).toLocalDate().toString()));
    } else {
      String zone = zoneOrUtc(e.timeZone());
      m.put("start", Map.of("dateTime", e.start().toString(), "timeZone", zone));
      m.put("end", Map.of("dateTime", e.end().toString(), "timeZone", zone));
    }
    var recurrence = new ArrayList<String>();
    String rrule = e.rule() == null ? null : RRules.write(e.rule(), e.start(), expandZone(e));
    if (rrule != null) {
      recurrence.add("RRULE:" + rrule);
      String ex = RRules.exdate(e.removed(), e.allDay(), expandZone(e));
      if (ex != null) recurrence.add(ex);
    }
    m.put("recurrence", recurrence);
    return m;
  }

  /** EXDATE;TZID=Europe/Berlin:20270105T090000,... or EXDATE;VALUE=DATE:20270105 or EXDATE:20270105T080000Z */
  static List<Instant> exdates(String line, boolean allDay, ZoneId seriesZone) {
    int colon = line.indexOf(':');
    if (colon < 0) return List.of();
    String params = line.substring(0, colon);
    ZoneId zone = seriesZone;
    for (String p : params.split(";")) if (p.startsWith("TZID=")) zone = ZoneId.of(zoneOrUtc(p.substring(5)));
    var out = new ArrayList<Instant>();
    for (String v : line.substring(colon + 1).split(",")) {
      try {
        if (v.length() == 8) {
          out.add(LocalDate.parse(v, DateTimeFormatter.BASIC_ISO_DATE).atStartOfDay(allDay ? ZoneOffset.UTC : zone).toInstant());
        } else if (v.endsWith("Z")) {
          out.add(LocalDateTime.parse(v.substring(0, 15), DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss")).toInstant(ZoneOffset.UTC));
        } else {
          out.add(LocalDateTime.parse(v.substring(0, 15), DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss")).atZone(zone).toInstant());
        }
      } catch (RuntimeException ignored) {
        // an unreadable date is left out; the occurrence then simply stays
      }
    }
    return out;
  }

  // ---- Microsoft Graph ----------------------------------------------------------------------

  static Instant graphUtc(JsonNode t) {
    return LocalDateTime.parse(t.path("dateTime").asString().replaceAll("\\.\\d+$", "")).toInstant(ZoneOffset.UTC);
  }

  /**
   * Reads a calendarView (times in UTC): single events as they are, a series once from its master
   * (fetched with {@code master}), changed dates as changes. A series whose pattern can't be kept
   * comes as its dates one by one.
   */
  static List<Adapter.ExtEvent> graphList(JsonNode view, java.util.function.Function<String, JsonNode> master) {
    var out = new ArrayList<Adapter.ExtEvent>();
    var bySeries = new LinkedHashMap<String, List<JsonNode>>();
    for (JsonNode e : view.path("value")) {
      if (e.path("isCancelled").asBoolean(false)) continue;
      String type = e.path("type").asString("singleInstance");
      if (type.equals("singleInstance")) {
        out.add(graphSingle(e, null));
      } else if (e.hasNonNull("seriesMasterId")) {
        bySeries.computeIfAbsent(e.path("seriesMasterId").asString(), k -> new ArrayList<>()).add(e);
      }
    }
    for (var entry : bySeries.entrySet()) {
      JsonNode m = master.apply(entry.getKey());
      boolean allDay = m.path("isAllDay").asBoolean(false);
      String zone = allDay ? "UTC" : zoneOrUtc(m.path("recurrence").path("range").path("recurrenceTimeZone").asString(m.path("originalStartTimeZone").asString(null)));
      Instant start = graphUtc(m.path("start"));
      Events.RecurrenceRule rule = graphRule(m.path("recurrence"), start.atZone(allDay ? ZoneOffset.UTC : ZoneId.of(zone)).toLocalDate());
      if (rule == null) {
        for (JsonNode o : entry.getValue()) out.add(graphSingle(o, entry.getKey()));
        continue;
      }
      out.add(new Adapter.ExtEvent(entry.getKey(), m.path("subject").asString("(no title)"), start, graphUtc(m.path("end")), m.path("changeKey").asString(""), allDay,
          zone, rule, List.of(), null, null, false, null));
      for (JsonNode o : entry.getValue()) {
        if (!"exception".equals(o.path("type").asString(""))) continue;
        Instant original = OffsetDateTime.parse(o.path("originalStart").asString()).toInstant();
        out.add(new Adapter.ExtEvent(o.path("id").asString(), o.path("subject").asString("(no title)"), graphUtc(o.path("start")), graphUtc(o.path("end")),
            o.path("changeKey").asString(""), allDay, "UTC", null, List.of(), entry.getKey(), original, false, null));
      }
    }
    return out;
  }

  private static Adapter.ExtEvent graphSingle(JsonNode e, @Nullable String flattenedFrom) {
    return new Adapter.ExtEvent(e.path("id").asString(), e.path("subject").asString("(no title)"), graphUtc(e.path("start")), graphUtc(e.path("end")),
        e.path("changeKey").asString(""), e.path("isAllDay").asBoolean(false), "UTC", null, List.of(), null, null, false, flattenedFrom);
  }

  private static String day(DayOfWeek d) {
    return d.name().toLowerCase(Locale.ROOT);
  }

  private static @Nullable Events.RecurrenceRule graphRule(JsonNode rec, LocalDate first) {
    JsonNode p = rec.path("pattern");
    JsonNode r = rec.path("range");
    int interval = Math.max(1, p.path("interval").asInt(1));
    if (interval > 52) return null;
    LocalDate until = null;
    Integer count = null;
    switch (r.path("type").asString("noEnd")) {
      case "endDate" -> until = LocalDate.parse(r.path("endDate").asString());
      case "numbered" -> {
        count = r.path("numberOfOccurrences").asInt(0);
        if (count < 1 || count > 500) return null;
      }
      case "noEnd" -> { }
      default -> {
        return null;
      }
    }
    var days = new LinkedHashSet<String>();
    for (JsonNode d : p.path("daysOfWeek")) {
      try {
        days.add(com.companybrain.calendar.RRules.dayCode(DayOfWeek.valueOf(d.asString("").toUpperCase(Locale.ROOT))));
      } catch (IllegalArgumentException e) {
        return null;
      }
    }
    String startDay = RRules.dayCode(first.getDayOfWeek());
    return switch (p.path("type").asString("")) {
      case "daily" -> new Events.RecurrenceRule("daily", interval, until, count, List.of(), "day");
      case "weekly" -> new Events.RecurrenceRule("weekly", interval, until, count, List.copyOf(days), "day");
      case "absoluteMonthly" -> p.path("dayOfMonth").asInt() == first.getDayOfMonth()
          ? new Events.RecurrenceRule("monthly", interval, until, count, List.of(), "day") : null;
      case "relativeMonthly" -> {
        String index = p.path("index").asString("first");
        if (days.size() != 1 || !days.contains(startDay)) yield null;
        if (index.equals("last")) yield first.plusWeeks(1).getMonth() != first.getMonth()
            ? new Events.RecurrenceRule("monthly", interval, until, count, List.of(), "last") : null;
        int n = ORDINALS.indexOf(index) + 1;
        yield n > 0 && n == (first.getDayOfMonth() - 1) / 7 + 1 ? new Events.RecurrenceRule("monthly", interval, until, count, List.of(), "weekday") : null;
      }
      case "absoluteYearly" -> p.path("month").asInt() == first.getMonthValue() && p.path("dayOfMonth").asInt() == first.getDayOfMonth()
          ? new Events.RecurrenceRule("yearly", interval, until, count, List.of(), "day") : null;
      default -> null;
    };
  }

  static Map<String, Object> graphBody(Adapter.OutEvent e) {
    var m = new HashMap<String, Object>();
    m.put("subject", e.title());
    boolean repeats = e.rule() != null && !"none".equals(e.rule().freq());
    if (e.allDay()) {
      m.put("isAllDay", true);
      m.put("start", Map.of("dateTime", LOCAL.format(e.start().atZone(ZoneOffset.UTC)), "timeZone", "UTC"));
      m.put("end", Map.of("dateTime", LOCAL.format(e.end().atZone(ZoneOffset.UTC)), "timeZone", "UTC"));
    } else if (repeats) {
      ZoneId zone = expandZone(e);
      m.put("isAllDay", false);
      m.put("start", Map.of("dateTime", LOCAL.format(e.start().atZone(zone)), "timeZone", zone.getId()));
      m.put("end", Map.of("dateTime", LOCAL.format(e.end().atZone(zone)), "timeZone", zone.getId()));
    } else {
      m.put("isAllDay", false);
      m.put("start", Map.of("dateTime", e.start().toString().replace("Z", ""), "timeZone", "UTC"));
      m.put("end", Map.of("dateTime", e.end().toString().replace("Z", ""), "timeZone", "UTC"));
    }
    m.put("recurrence", repeats ? graphRecurrence(e) : null);
    return m;
  }

  private static Map<String, Object> graphRecurrence(Adapter.OutEvent e) {
    var r = e.rule();
    ZoneId zone = expandZone(e);
    LocalDate first = e.start().atZone(zone).toLocalDate();
    var pattern = new LinkedHashMap<String, Object>();
    pattern.put("interval", Math.max(1, r.interval()));
    switch (r.freq()) {
      case "daily" -> pattern.put("type", "daily");
      case "weekly" -> {
        pattern.put("type", "weekly");
        var days = new ArrayList<String>();
        var codes = r.byDay() == null || r.byDay().isEmpty() ? List.of(RRules.dayCode(first.getDayOfWeek())) : r.byDay();
        for (String c : codes) days.add(day(RRules.dayOf(c)));
        pattern.put("daysOfWeek", days);
        pattern.put("firstDayOfWeek", "monday");
      }
      case "monthly" -> {
        if ("weekday".equals(r.monthMode()) || "last".equals(r.monthMode())) {
          pattern.put("type", "relativeMonthly");
          pattern.put("daysOfWeek", List.of(day(first.getDayOfWeek())));
          pattern.put("index", "last".equals(r.monthMode()) ? "last" : ORDINALS.get(Math.min(3, (first.getDayOfMonth() - 1) / 7)));
        } else {
          pattern.put("type", "absoluteMonthly");
          pattern.put("dayOfMonth", first.getDayOfMonth());
        }
      }
      default -> {
        pattern.put("type", "absoluteYearly");
        pattern.put("month", first.getMonthValue());
        pattern.put("dayOfMonth", first.getDayOfMonth());
      }
    }
    var range = new LinkedHashMap<String, Object>();
    range.put("startDate", first.toString());
    range.put("recurrenceTimeZone", zone.getId());
    if (r.until() != null) {
      range.put("type", "endDate");
      range.put("endDate", r.until().toString());
    } else if (r.count() != null) {
      range.put("type", "numbered");
      range.put("numberOfOccurrences", r.count());
    } else {
      range.put("type", "noEnd");
    }
    return Map.of("pattern", pattern, "range", range);
  }
}
