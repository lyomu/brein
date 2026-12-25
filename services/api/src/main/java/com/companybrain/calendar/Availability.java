package com.companybrain.calendar;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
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
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * When people are busy, and the first times everyone is free (ADR 0019). Only time ranges are
 * returned, never titles, so any member can plan a meeting around colleagues' private events.
 * Declined and all-day events don't make anyone busy; approved leave does.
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
  private final Occurrences occurrences;
  private final ObjectProvider<OutOfOffice> away;

  Availability(JdbcClient jdbc, Calendars calendars, Occurrences occurrences, ObjectProvider<OutOfOffice> away) {
    this.jdbc = jdbc;
    this.calendars = calendars;
    this.occurrences = occurrences;
    this.away = away;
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

  /**
   * Each person's busy blocks in the range, merged: their events (an occurrence changed on its own at
   * its new time) and their approved leave, as whole days in their own time zone. {@code ignoreEvent}
   * leaves one event out (when moving it).
   */
  public List<PersonBusy> busy(List<UUID> people, Instant from, Instant to, @Nullable UUID ignoreEvent) {
    check(people, from, to);
    var ids = new LinkedHashSet<>(people);
    var rows = jdbc.sql("select a.membership_id, " + Occurrences.COLUMNS + """

            from event_attendees a join events e on e.id = a.event_id
            where a.membership_id in (:people) and a.response <> 'declined' and not e.all_day
              and (cast(:ignore as uuid) is null or e.id <> cast(:ignore as uuid))
              and """ + Occurrences.MAY_OVERLAP)
        .param("people", ids).param("to", at(to)).param("from", at(from)).param("ignore", ignoreEvent)
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), Occurrences.series(rs, 2))).list();
    var byPerson = new HashMap<UUID, List<Block>>();
    for (var r : rows) {
      for (var o : occurrences.between(r.getValue(), from, to)) {
        byPerson.computeIfAbsent(r.getKey(), k -> new ArrayList<>()).add(new Block(o.startsAt(), o.endsAt()));
      }
    }
    var source = away.getIfAvailable();
    if (source != null) {
      var spans = source.approvedBetween(ids, from.atZone(ZoneOffset.UTC).toLocalDate().minusDays(1), to.atZone(ZoneOffset.UTC).toLocalDate().plusDays(1));
      for (var s : spans) {
        ZoneId z = zoneOf(s.membershipId());
        Instant start = s.from().atStartOfDay(z).toInstant();
        Instant end = s.to().plusDays(1).atStartOfDay(z).toInstant();
        if (start.isBefore(to) && end.isAfter(from)) {
          byPerson.computeIfAbsent(s.membershipId(), k -> new ArrayList<>()).add(new Block(start.isBefore(from) ? from : start, end.isAfter(to) ? to : end));
        }
      }
    }
    var out = new ArrayList<PersonBusy>();
    for (UUID id : ids) {
      String name = jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(id).query(String.class).single();
      out.add(new PersonBusy(id, name, merge(byPerson.getOrDefault(id, List.of()))));
    }
    return out;
  }

  private ZoneId zoneOf(UUID membershipId) {
    return Occurrences.zone(jdbc.sql("select u.time_zone from memberships m join users u on u.id = m.user_id where m.id = ?")
        .param(membershipId).query(String.class).optional().orElse(null));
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
