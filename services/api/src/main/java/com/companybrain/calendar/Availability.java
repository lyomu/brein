package com.companybrain.calendar;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * When people are busy, and the first times everyone is free (ADR 0019). Only time ranges are
 * returned, never titles, so any member can plan a meeting around colleagues' private events.
 * Declined and all-day events don't make anyone busy.
 */
@Service
@Transactional(readOnly = true)
public class Availability {
  static final int MAX_DAYS = 31;
  static final int MAX_SLOTS = 8;

  public record Block(Instant startsAt, Instant endsAt) {}

  public record PersonBusy(UUID membershipId, String name, List<Block> busy) {}

  private final JdbcClient jdbc;
  private final Calendars calendars;

  Availability(JdbcClient jdbc, Calendars calendars) {
    this.jdbc = jdbc;
    this.calendars = calendars;
  }

  private static OffsetDateTime at(Instant i) {
    return OffsetDateTime.ofInstant(i, ZoneOffset.UTC);
  }

  private void check(List<UUID> people, Instant from, Instant to) {
    CurrentUser.require();
    if (people == null || people.isEmpty() || people.size() > 30) throw ApiException.badRequest("bad_people", "Choose 1 to 30 people.");
    if (!to.isAfter(from) || Duration.between(from, to).toDays() > MAX_DAYS) {
      throw ApiException.badRequest("bad_range", "Ask about at most " + MAX_DAYS + " days at a time.");
    }
    for (UUID p : people) {
      if (!calendars.isMember(p)) throw ApiException.badRequest("bad_attendee", "You can only check members of this workspace.");
    }
  }

  /** Each person's busy blocks in the range, merged. {@code ignoreEvent} leaves one event out (when moving it). */
  public List<PersonBusy> busy(List<UUID> people, Instant from, Instant to, @Nullable UUID ignoreEvent) {
    check(people, from, to);
    var ids = new LinkedHashSet<>(people);
    var rows = jdbc.sql("""
            select a.membership_id, e.id, e.starts_at, e.ends_at, e.recur_freq, e.recur_interval, e.recur_until
            from event_attendees a join events e on e.id = a.event_id
            where a.membership_id in (:people) and a.response <> 'declined' and not e.all_day
              and e.starts_at < :to and (cast(:ignore as uuid) is null or e.id <> cast(:ignore as uuid))
              and (case when e.recur_freq = 'none' then e.ends_at > :from
                        else (e.recur_until is null or e.recur_until >= cast(:from as date)) end)""")
        .param("people", ids).param("to", at(to)).param("from", at(from)).param("ignore", ignoreEvent)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, OffsetDateTime.class).toInstant(),
            rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getString(5), rs.getInt(6), rs.getObject(7, LocalDate.class)}).list();
    var byPerson = new HashMap<UUID, List<Block>>();
    for (var r : rows) {
      Instant start = (Instant) r[2];
      Duration length = Duration.between(start, (Instant) r[3]);
      var skipped = new HashSet<Instant>();
      if (!"none".equals(r[4])) {
        jdbc.sql("select occurs_at from event_exclusions where event_id = ?").param(r[1])
            .query((rs, n) -> rs.getObject(1, OffsetDateTime.class).toInstant()).list().forEach(skipped::add);
      }
      for (Instant s : Recurrence.starts(start, length, (String) r[4], (Integer) r[5], (LocalDate) r[6], from, to, skipped)) {
        byPerson.computeIfAbsent((UUID) r[0], k -> new ArrayList<>()).add(new Block(s, s.plus(length)));
      }
    }
    var out = new ArrayList<PersonBusy>();
    for (UUID id : ids) {
      String name = jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(id).query(String.class).single();
      out.add(new PersonBusy(id, name, merge(byPerson.getOrDefault(id, List.of()))));
    }
    return out;
  }

  /** The first times, on weekdays inside working hours, when everyone asked is free for the whole duration. */
  public List<Block> suggest(List<UUID> people, int minutes, Instant from, Instant to, int dayStartHour, int dayEndHour, int offsetMinutes) {
    if (minutes < 15 || minutes > 480) throw ApiException.badRequest("bad_duration", "Meetings are 15 minutes to 8 hours.");
    if (dayStartHour < 0 || dayEndHour > 24 || dayEndHour <= dayStartHour) throw ApiException.badRequest("bad_hours", "Choose working hours such as 9 to 17.");
    var everyone = new ArrayList<Block>();
    for (var p : busy(people, from, to, null)) everyone.addAll(p.busy());
    return Slots.find(merge(everyone), minutes, from, to, dayStartHour, dayEndHour, offsetMinutes);
  }

  static List<Block> merge(List<Block> blocks) {
    var sorted = new ArrayList<>(blocks);
    sorted.sort(Comparator.comparing(Block::startsAt));
    var out = new ArrayList<Block>();
    for (Block b : sorted) {
      if (!out.isEmpty() && !b.startsAt().isAfter(out.get(out.size() - 1).endsAt())) {
        var last = out.remove(out.size() - 1);
        out.add(new Block(last.startsAt(), b.endsAt().isAfter(last.endsAt()) ? b.endsAt() : last.endsAt()));
      } else {
        out.add(b);
      }
    }
    return out;
  }

  /** Free-slot search on a 30-minute grid. Local time is UTC plus {@code offsetMinutes}. */
  static final class Slots {
    private Slots() {}

    static List<Block> find(List<Block> busy, int minutes, Instant from, Instant to, int startHour, int endHour, int offsetMinutes) {
      var out = new ArrayList<Block>();
      Duration length = Duration.ofMinutes(minutes);
      Instant firstDay = from.plus(offsetMinutes, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.DAYS).minus(offsetMinutes, ChronoUnit.MINUTES);
      for (Instant day = firstDay; day.isBefore(to) && out.size() < MAX_SLOTS; day = day.plus(1, ChronoUnit.DAYS)) {
        var local = day.plus(offsetMinutes, ChronoUnit.MINUTES).atZone(ZoneOffset.UTC);
        int dow = local.getDayOfWeek().getValue();
        if (dow >= 6) continue;
        Instant windowStart = day.plus(startHour, ChronoUnit.HOURS);
        Instant windowEnd = day.plus(endHour, ChronoUnit.HOURS);
        for (Instant s = windowStart; !s.plus(length).isAfter(windowEnd) && out.size() < MAX_SLOTS; s = s.plus(30, ChronoUnit.MINUTES)) {
          if (s.isBefore(from) || s.plus(length).isAfter(to)) continue;
          Instant e = s.plus(length);
          boolean clash = false;
          for (Block b : busy) {
            if (b.startsAt().isBefore(e) && b.endsAt().isAfter(s)) {
              clash = true;
              break;
            }
          }
          if (!clash) out.add(new Block(s, e));
        }
      }
      return out;
    }
  }
}
