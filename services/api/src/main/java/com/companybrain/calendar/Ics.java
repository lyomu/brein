package com.companybrain.calendar;

import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** Writes iCalendar (RFC 5545) invitations and cancellations for outside guests. */
final class Ics {
  private static final DateTimeFormatter UTC = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
  private static final DateTimeFormatter LOCAL = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss");
  private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyyMMdd");

  private Ics() {}

  record Invite(UUID eventId, String domain, int sequence, String title, String location, @Nullable String videoUrl, Instant start, Instant end,
      boolean allDay, ZoneId zone, Recurrence.Rule rule, List<Instant> removed, String organizerName, String organizerEmail, String guestEmail,
      String guestName) {}

  /** METHOD:REQUEST for a new or changed event, METHOD:CANCEL when it is called off. */
  static String write(Invite i, boolean cancel) {
    var lines = new ArrayList<String>();
    lines.add("BEGIN:VCALENDAR");
    lines.add("PRODID:-//Company Brain//Calendar//EN");
    lines.add("VERSION:2.0");
    lines.add("CALSCALE:GREGORIAN");
    lines.add("METHOD:" + (cancel ? "CANCEL" : "REQUEST"));
    lines.add("BEGIN:VEVENT");
    lines.add("UID:" + i.eventId() + "@" + i.domain());
    lines.add("DTSTAMP:" + UTC.format(Instant.now()));
    lines.add("SEQUENCE:" + i.sequence());
    if (i.allDay()) {
      lines.add("DTSTART;VALUE=DATE:" + DATE.format(i.start().atZone(ZoneOffset.UTC)));
      lines.add("DTEND;VALUE=DATE:" + DATE.format(i.end().atZone(ZoneOffset.UTC)));
    } else if (i.rule().repeats() && !"UTC".equals(i.zone().getId())) {
      // a series is written in its own zone so calendar apps keep 09:00 at 09:00 across clock changes
      lines.add("DTSTART;TZID=" + i.zone().getId() + ":" + LOCAL.format(i.start().atZone(i.zone())));
      lines.add("DTEND;TZID=" + i.zone().getId() + ":" + LOCAL.format(i.end().atZone(i.zone())));
    } else {
      lines.add("DTSTART:" + UTC.format(i.start()));
      lines.add("DTEND:" + UTC.format(i.end()));
    }
    String rrule = rrule(i.rule());
    String monthly = monthlyByDay(i.rule(), i.start().atZone(i.allDay() ? ZoneOffset.UTC : i.zone()).toLocalDate());
    if (rrule != null) lines.add("RRULE:" + rrule + (monthly == null ? "" : ";BYDAY=" + monthly));
    for (Instant r : i.removed()) lines.add("EXDATE:" + UTC.format(r));
    lines.add("SUMMARY:" + text(i.title()));
    if (!i.location().isBlank()) lines.add("LOCATION:" + text(i.location()));
    if (i.videoUrl() != null) {
      lines.add("URL:" + text(i.videoUrl()));
      lines.add("DESCRIPTION:" + text("Join: " + i.videoUrl()));
    }
    lines.add("ORGANIZER;CN=" + param(i.organizerName()) + ":mailto:" + i.organizerEmail());
    lines.add("ATTENDEE;CN=" + param(i.guestName().isBlank() ? i.guestEmail() : i.guestName()) + ";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:"
        + i.guestEmail());
    lines.add("STATUS:" + (cancel ? "CANCELLED" : "CONFIRMED"));
    lines.add("END:VEVENT");
    lines.add("END:VCALENDAR");
    var out = new StringBuilder();
    for (String l : lines) out.append(fold(l)).append("\r\n");
    return out.toString();
  }

  /** The RRULE for a rule, or null when it doesn't repeat. */
  static @Nullable String rrule(Recurrence.Rule r) {
    if (!r.repeats()) return null;
    var s = new StringBuilder("FREQ=").append(r.freq().toUpperCase(java.util.Locale.ROOT));
    if (r.interval() > 1) s.append(";INTERVAL=").append(r.interval());
    if (!r.byDay().isEmpty()) s.append(";BYDAY=").append(String.join(",", r.byDay()));
    if (r.count() != null) s.append(";COUNT=").append(r.count());
    if (r.until() != null) s.append(";UNTIL=").append(DATE.format(r.until())).append("T235959Z");
    return s.toString();
  }

  /** The monthly weekday form, which needs the start: BYDAY=2TU or BYDAY=-1FR. */
  static @Nullable String monthlyByDay(Recurrence.Rule r, LocalDate first) {
    if (!"monthly".equals(r.freq()) || "day".equals(r.monthMode())) return null;
    String day = Recurrence.DAYS.get(first.getDayOfWeek().getValue() - 1);
    return ("last".equals(r.monthMode()) ? "-1" : String.valueOf(Recurrence.nth(first))) + day;
  }

  private static String text(String s) {
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n");
  }

  private static String param(String s) {
    return "\"" + s.replace("\"", "'").replace("\r", "").replace("\n", " ") + "\"";
  }

  /** Lines longer than 75 octets continue on the next line after a space. */
  private static String fold(String line) {
    byte[] b = line.getBytes(java.nio.charset.StandardCharsets.UTF_8);
    if (b.length <= 75) return line;
    var out = new StringBuilder();
    int count = 0;
    for (int i = 0; i < line.length(); ) {
      int cp = line.codePointAt(i);
      int size = new String(Character.toChars(cp)).getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
      if (count + size > 75) {
        out.append("\r\n ");
        count = 1;
      }
      out.appendCodePoint(cp);
      count += size;
      i += Character.charCount(cp);
    }
    return out.toString();
  }
}
