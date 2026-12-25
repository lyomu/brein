package com.companybrain.calendar;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Rooms people can book through an event. A room can't be booked twice at the same time (ADR 0019). */
@Service
@Transactional
public class Rooms {
  static final int HORIZON_DAYS = 365;

  public record Room(UUID id, String name, @Nullable Integer capacity, boolean active) {}

  /** A booking, without the event's title: who has the room, and when. */
  public record Booking(UUID roomId, UUID eventId, Instant startsAt, Instant endsAt, String bookedBy) {}

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Calendars calendars;

  private final Occurrences occurrences;

  Rooms(JdbcClient jdbc, PermissionService permissions, Calendars calendars, Occurrences occurrences) {
    this.occurrences = occurrences;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.calendars = calendars;
  }

  private static OffsetDateTime at(Instant i) {
    return OffsetDateTime.ofInstant(i, ZoneOffset.UTC);
  }

  private void requireManager() {
    var me = CurrentUser.require();
    if (!permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.ORG_MANAGE)) {
      throw ApiException.forbidden("Only people who manage the organisation can change rooms.");
    }
  }

  @Transactional(readOnly = true)
  public List<Room> list() {
    var me = CurrentUser.require();
    if (!calendars.isMember(me.membershipId())) return List.of();
    return jdbc.sql("select id, name, capacity, active from rooms order by active desc, lower(name)")
        .query((rs, n) -> new Room(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, Integer.class), rs.getBoolean(4))).list();
  }

  public Room create(String name, @Nullable Integer capacity) {
    requireManager();
    String title = clean(name);
    check(capacity);
    UUID id = UUID.randomUUID();
    try {
      jdbc.sql("insert into rooms (id, tenant_id, name, capacity) values (?, ?, ?, ?)").params(id, TenantContext.require(), title, capacity).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("room_exists", "There is already a room with that name.");
    }
    return new Room(id, title, capacity, true);
  }

  public Room update(UUID id, @Nullable String name, @Nullable Integer capacity, boolean clearCapacity, @Nullable Boolean active) {
    requireManager();
    var room = jdbc.sql("select id, name, capacity, active from rooms where id = ?").param(id)
        .query((rs, n) -> new Room(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, Integer.class), rs.getBoolean(4))).optional()
        .orElseThrow(() -> ApiException.notFound("That room doesn't exist."));
    String title = name == null ? room.name() : clean(name);
    Integer cap = clearCapacity ? null : capacity != null ? capacity : room.capacity();
    check(cap);
    try {
      jdbc.sql("update rooms set name = ?, capacity = ?, active = ? where id = ?").params(title, cap, active == null ? room.active() : active, id).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("room_exists", "There is already a room with that name.");
    }
    return new Room(id, title, cap, active == null ? room.active() : active);
  }

  private static String clean(String name) {
    String s = name == null ? "" : name.strip();
    if (s.isEmpty() || s.length() > 80) throw ApiException.badRequest("bad_name", "Give the room a name under 80 characters.");
    return s;
  }

  private static void check(@Nullable Integer capacity) {
    if (capacity != null && (capacity < 1 || capacity > 10_000)) throw ApiException.badRequest("bad_capacity", "Capacity is how many people fit, from 1 up.");
  }

  /** Every room booking that overlaps the range, with who booked it. */
  @Transactional(readOnly = true)
  public List<Booking> bookings(Instant from, Instant to) {
    CurrentUser.require();
    if (!to.isAfter(from) || Duration.between(from, to).toDays() > Events.MAX_RANGE_DAYS) {
      throw ApiException.badRequest("bad_range", "Ask for at most " + Events.MAX_RANGE_DAYS + " days at a time.");
    }
    var out = new ArrayList<Booking>();
    for (var r : roomEvents(null, from, to, null)) {
      for (var o : occurrences.between(r.series(), from, to)) out.add(new Booking(r.roomId(), r.series().id(), o.startsAt(), o.endsAt(), r.bookedBy()));
    }
    out.sort(Comparator.comparing(Booking::startsAt));
    return out;
  }

  private record RoomEvent(UUID roomId, Occurrences.Series series, String bookedBy) {}

  private List<RoomEvent> roomEvents(@Nullable UUID roomId, Instant from, Instant to, @Nullable UUID ignore) {
    return jdbc.sql("select e.room_id, " + Occurrences.COLUMNS + ", u.name" + """

            from events e join rooms r on r.id = e.room_id
            join memberships m on m.id = e.organizer_id join users u on u.id = m.user_id
            where e.room_id is not null and (cast(:room as uuid) is null or e.room_id = cast(:room as uuid))
              and (cast(:ignore as uuid) is null or e.id <> cast(:ignore as uuid)) and """ + Occurrences.MAY_OVERLAP)
        .param("room", roomId).param("ignore", ignore).param("from", at(from)).param("to", at(to))
        .query((rs, n) -> new RoomEvent(rs.getObject(1, UUID.class), Occurrences.series(rs, 2), rs.getString(13))).list();
  }

  /**
   * Refuses the booking when the room is taken at any time the event occurs (a repeating event is
   * checked for the next year). {@code ignore} is the event being changed.
   */
  void requireFree(UUID roomId, Occurrences.Series mine, @Nullable UUID ignore) {
    var room = jdbc.sql("select name, active from rooms where id = ?").param(roomId)
        .query((rs, n) -> new Object[] {rs.getString(1), rs.getBoolean(2)}).optional()
        .orElseThrow(() -> ApiException.notFound("That room doesn't exist."));
    if (!(Boolean) room[1]) throw ApiException.badRequest("room_inactive", "That room isn't available to book.");
    Instant start = mine.first();
    Instant horizon = start.plus(Duration.ofDays(mine.rule().repeats() ? HORIZON_DAYS : 1)).plus(mine.length());
    var starts = Recurrence.starts(start, mine.length(), mine.expandZone(), mine.rule(), start, horizon, Set.of());
    for (var other : roomEvents(roomId, start, horizon, ignore)) {
      for (var theirs : occurrences.between(other.series(), start, horizon)) {
        for (Instant s : starts) {
          if (s.isBefore(theirs.endsAt()) && s.plus(mine.length()).isAfter(theirs.startsAt())) {
            throw ApiException.conflict("room_booked", room[0] + " is booked by " + other.bookedBy() + " from " + theirs.startsAt() + " to " + theirs.endsAt() + ".");
          }
        }
      }
    }
  }
}
