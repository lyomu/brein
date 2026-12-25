package com.companybrain.calendar;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import com.companybrain.shared.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Turns stored series into the occurrences that fall in a range, applying removed occurrences and
 * occurrences changed on their own. Events, availability and rooms all go through here, so they agree.
 */
@Component
class Occurrences {
  /** The series columns, in the order {@link #series(ResultSet, int)} reads them, for an events row aliased {@code e}. */
  static final String COLUMNS = "e.id, e.starts_at, e.ends_at, e.all_day, e.time_zone, e.recur_freq, e.recur_interval, e.recur_until, "
      + "e.recur_count, e.recur_by_day, e.recur_month_mode";

  /** A query condition (for {@code e}), padded with spaces because text blocks drop trailing ones, that keeps only series that may have an occurrence after {@code :from} and start before {@code :to}. */
  static final String MAY_OVERLAP = " " + """
      e.starts_at < :to
      and (case when e.recur_freq = 'none' then e.ends_at > :from
                else (e.recur_until is null or e.recur_until >= cast(:from as date) - 1) end)""" + " ";

  record Series(UUID id, Instant first, Instant end, boolean allDay, ZoneId zone, Recurrence.Rule rule) {
    Duration length() {
      return Duration.between(first, end);
    }

    /** All-day events cover whole UTC dates, so they repeat in UTC whatever the zone. */
    ZoneId expandZone() {
      return allDay ? ZoneOffset.UTC : zone;
    }
  }

  /** A change to one occurrence. Null fields keep the series' value. */
  record Change(Instant startsAt, Instant endsAt, @Nullable String title, @Nullable String description, @Nullable String location,
      @Nullable String videoUrl) {}

  /** One occurrence: when the series put it ({@code occursAt}), when it really is, and its change, if any. */
  record Occurrence(Instant occursAt, Instant startsAt, Instant endsAt, @Nullable Change change) {}

  private final JdbcClient jdbc;

  Occurrences(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** UTC by its name: ZoneOffset.UTC is called "Z", which browsers and calendar files don't accept as a zone. */
  static final ZoneId UTC = ZoneId.of("UTC");

  static ZoneId zone(@Nullable String id) {
    try {
      if (id == null || id.isBlank()) return UTC;
      ZoneId z = ZoneId.of(id);
      return z.equals(ZoneOffset.UTC) ? UTC : z; // rows saved as "Z" read back as UTC
    } catch (DateTimeException e) {
      return UTC;
    }
  }

  static Series series(ResultSet rs, int i) throws SQLException {
    Array days = rs.getArray(i + 9);
    var byDay = days == null ? List.<String>of() : List.of((String[]) days.getArray());
    Integer count = rs.getObject(i + 8) == null ? null : rs.getInt(i + 8);
    var rule = new Recurrence.Rule(rs.getString(i + 5), rs.getInt(i + 6), rs.getObject(i + 7, LocalDate.class), count, byDay, rs.getString(i + 10));
    return new Series(rs.getObject(i, UUID.class), rs.getObject(i + 1, OffsetDateTime.class).toInstant(),
        rs.getObject(i + 2, OffsetDateTime.class).toInstant(), rs.getBoolean(i + 3), zone(rs.getString(i + 4)), rule);
  }

  /** Every occurrence of the series overlapping [from, to), in time order. */
  List<Occurrence> between(Series s, Instant from, Instant to) {
    if (!s.rule().repeats()) {
      var out = new ArrayList<Occurrence>();
      if (s.first().isBefore(to) && s.end().isAfter(from)) out.add(new Occurrence(s.first(), s.first(), s.end(), null));
      return out;
    }
    var removed = new HashSet<Instant>();
    jdbc.sql("select occurs_at from event_exclusions where event_id = ?").param(s.id())
        .query((rs, n) -> rs.getObject(1, OffsetDateTime.class).toInstant()).list().forEach(removed::add);
    Map<Instant, Change> changes = changes(s.id());
    var out = new ArrayList<Occurrence>();
    for (Instant start : Recurrence.starts(s.first(), s.length(), s.expandZone(), s.rule(), from, to, removed)) {
      var c = changes.get(start);
      if (c == null) out.add(new Occurrence(start, start, start.plus(s.length()), null));
      else if (c.startsAt().isBefore(to) && c.endsAt().isAfter(from)) out.add(new Occurrence(start, c.startsAt(), c.endsAt(), c));
    }
    // a changed occurrence moved into the range from outside it
    for (var e : changes.entrySet()) {
      Instant at = e.getKey();
      var c = e.getValue();
      boolean already = out.stream().anyMatch(o -> o.occursAt().equals(at));
      if (already || removed.contains(at) || !c.startsAt().isBefore(to) || !c.endsAt().isAfter(from)) continue;
      if (Recurrence.occursAt(s.first(), s.length(), s.expandZone(), s.rule(), at)) out.add(new Occurrence(at, c.startsAt(), c.endsAt(), c));
    }
    out.sort(Comparator.comparing(Occurrence::startsAt));
    return out;
  }

  private Map<Instant, Change> changes(UUID eventId) {
    var out = new HashMap<Instant, Change>();
    jdbc.sql("select occurs_at, starts_at, ends_at, title, description, location, video_url from event_overrides where event_id = ?")
        .param(eventId)
        .query((rs, n) -> {
          out.put(rs.getObject(1, OffsetDateTime.class).toInstant(), new Change(rs.getObject(2, OffsetDateTime.class).toInstant(),
              rs.getObject(3, OffsetDateTime.class).toInstant(), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7)));
          return null;
        }).list();
    return out;
  }
}
