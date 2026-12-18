package com.companybrain.calendar;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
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
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Events on calendars: creating, changing, inviting, answering and listing what falls in a range (ADR 0019). */
@Service
@Transactional
public class Events {
  static final int MAX_RANGE_DAYS = 100;

  public record RecurrenceRule(
      @Schema(allowableValues = {"none", "daily", "weekly", "monthly", "yearly"}) String freq,
      int interval,
      @Nullable LocalDate until) {}

  /** One occurrence of an event in the requested range. */
  public record CalendarEvent(
      UUID eventId,
      UUID calendarId,
      String calendarName,
      @Schema(allowableValues = {"personal", "team", "department", "organisation"}) String calendarKind,
      String title,
      String location,
      Instant startsAt,
      Instant endsAt,
      boolean allDay,
      boolean recurring,
      UUID organizerId,
      String organizerName,
      @Nullable String roomName,
      @Nullable @Schema(allowableValues = {"pending", "accepted", "tentative", "declined"}) String myResponse,
      int attendeeCount,
      boolean canEdit) {}

  public record EventAttendee(UUID membershipId, String name,
      @Schema(allowableValues = {"pending", "accepted", "tentative", "declined"}) String response) {}

  public record EventDetail(
      UUID id,
      UUID calendarId,
      String calendarName,
      @Schema(allowableValues = {"personal", "team", "department", "organisation"}) String calendarKind,
      String title,
      String description,
      String location,
      Instant startsAt,
      Instant endsAt,
      boolean allDay,
      RecurrenceRule recurrence,
      UUID organizerId,
      String organizerName,
      @Nullable UUID roomId,
      @Nullable String roomName,
      List<EventAttendee> attendees,
      @Nullable @Schema(allowableValues = {"pending", "accepted", "tentative", "declined"}) String myResponse,
      boolean canEdit) {}

  /** Input for creating an event, or (every field optional) changing one. */
  public record EventInput(
      @Nullable UUID calendarId,
      @Nullable String title,
      @Nullable String description,
      @Nullable String location,
      @Nullable Instant startsAt,
      @Nullable Instant endsAt,
      @Nullable Boolean allDay,
      @Nullable RecurrenceRule recurrence,
      @Nullable List<UUID> attendeeIds,
      @Nullable UUID roomId,
      @Nullable Boolean clearRoom) {}

  private record Row(UUID id, UUID calendarId, String calendarName, String calendarKind, String title, String description,
      String location, Instant startsAt, Instant endsAt, boolean allDay, String freq, int interval, @Nullable LocalDate until,
      UUID organizerId, String organizerName, @Nullable UUID roomId, @Nullable String roomName) {}

  private static final String SELECT = """
      select e.id, e.calendar_id, c.name, c.kind, e.title, e.description, e.location, e.starts_at, e.ends_at, e.all_day,
             e.recur_freq, e.recur_interval, e.recur_until, e.organizer_id, ou.name, e.room_id, rm.name
      from events e join calendars c on c.id = e.calendar_id
      join memberships om on om.id = e.organizer_id join users ou on ou.id = om.user_id
      left join rooms rm on rm.id = e.room_id""";

  private final JdbcClient jdbc;
  private final Calendars calendars;
  private final Outbox outbox;
  private final Notifications notifications;
  private final AuditLog audit;
  private final Rooms rooms;

  Events(JdbcClient jdbc, Calendars calendars, Outbox outbox, Notifications notifications, AuditLog audit, Rooms rooms) {
    this.rooms = rooms;
    this.jdbc = jdbc;
    this.calendars = calendars;
    this.outbox = outbox;
    this.notifications = notifications;
    this.audit = audit;
  }

  private static Row row(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
        rs.getString(6), rs.getString(7), rs.getObject(8, OffsetDateTime.class).toInstant(), rs.getObject(9, OffsetDateTime.class).toInstant(),
        rs.getBoolean(10), rs.getString(11), rs.getInt(12), rs.getObject(13, LocalDate.class), rs.getObject(14, UUID.class), rs.getString(15), rs.getObject(16, UUID.class), rs.getString(17));
  }

  private static OffsetDateTime at(Instant i) {
    return OffsetDateTime.ofInstant(i, ZoneOffset.UTC);
  }

  private Row load(UUID id) {
    return jdbc.sql(SELECT + " where e.id = ?").param(id).query((rs, n) -> row(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("That event doesn't exist."));
  }

  private String responseOf(UUID eventId, UUID me) {
    return jdbc.sql("select response from event_attendees where event_id = ? and membership_id = ?").params(eventId, me)
        .query(String.class).optional().orElse(null);
  }

  private boolean seen(Row r, UUID me) {
    return responseOf(r.id(), me) != null || calendars.find(r.calendarId()).map(c -> calendars.canView(c, me)).orElse(false);
  }

  private boolean editable(Row r, UUID me) {
    return r.organizerId().equals(me) || calendars.find(r.calendarId()).map(c -> calendars.canEdit(c, me)).orElse(false);
  }

  // ---- Reading -----------------------------------------------------------------------------

  /** Every occurrence between from and to on calendars the person can see, or that they are invited to. */
  @Transactional(readOnly = true)
  public List<CalendarEvent> between(Instant from, Instant to) {
    var me = CurrentUser.require();
    if (!to.isAfter(from) || Duration.between(from, to).toDays() > MAX_RANGE_DAYS) {
      throw ApiException.badRequest("bad_range", "Ask for at most " + MAX_RANGE_DAYS + " days at a time.");
    }
    boolean member = calendars.isMember(me.membershipId());
    var rows = jdbc.sql(SELECT + """

             where e.starts_at < :to
               and (case when e.recur_freq = 'none' then e.ends_at > :from
                         else (e.recur_until is null or e.recur_until >= cast(:from as date)) end)
               and ((c.kind <> 'personal' and :member) or c.owner_id = :me
                    or exists (select 1 from event_attendees a where a.event_id = e.id and a.membership_id = :me))""")
        .param("to", at(to)).param("from", at(from)).param("member", member).param("me", me.membershipId())
        .query((rs, n) -> row(rs)).list();
    var out = new ArrayList<CalendarEvent>();
    var editableCalendar = new HashMap<UUID, Boolean>();
    for (var r : rows) {
      var excluded = new HashSet<Instant>();
      if (!"none".equals(r.freq())) {
        jdbc.sql("select occurs_at from event_exclusions where event_id = ?").param(r.id())
            .query((rs, n) -> rs.getObject(1, OffsetDateTime.class).toInstant()).list().forEach(excluded::add);
      }
      boolean canEdit = r.organizerId().equals(me.membershipId()) || editableCalendar.computeIfAbsent(r.calendarId(),
          c -> calendars.find(c).map(cal -> calendars.canEdit(cal, me.membershipId())).orElse(false));
      String mine = responseOf(r.id(), me.membershipId());
      int attendees = jdbc.sql("select count(*) from event_attendees where event_id = ?").param(r.id()).query(Integer.class).single();
      Duration length = Duration.between(r.startsAt(), r.endsAt());
      for (Instant start : Recurrence.starts(r.startsAt(), length, r.freq(), r.interval(), r.until(), from, to, excluded)) {
        out.add(new CalendarEvent(r.id(), r.calendarId(), r.calendarName(), r.calendarKind(), r.title(), r.location(), start, start.plus(length),
            r.allDay(), !"none".equals(r.freq()), r.organizerId(), r.organizerName(), r.roomName(), mine, attendees, canEdit));
      }
    }
    out.sort(Comparator.comparing(CalendarEvent::startsAt).thenComparing(CalendarEvent::title));
    return out;
  }

  @Transactional(readOnly = true)
  public EventDetail get(UUID id) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!seen(r, me.membershipId())) throw ApiException.notFound("That event doesn't exist.");
    return detail(r, me.membershipId());
  }

  /** The event if it exists and the asker can see it; empty otherwise (never throws, safe to call inside another transaction). */
  @Transactional(readOnly = true)
  public java.util.Optional<EventDetail> find(UUID id) {
    var me = CurrentUser.require();
    var row = jdbc.sql(SELECT + " where e.id = ?").param(id).query((rs, n) -> row(rs)).optional();
    if (row.isEmpty() || !seen(row.get(), me.membershipId())) return java.util.Optional.empty();
    return java.util.Optional.of(detail(row.get(), me.membershipId()));
  }

  private EventDetail detail(Row r, UUID me) {
    var attendees = jdbc.sql("""
            select a.membership_id, u.name, a.response from event_attendees a
            join memberships m on m.id = a.membership_id join users u on u.id = m.user_id
            where a.event_id = ? order by lower(u.name)""").param(r.id())
        .query((rs, n) -> new EventAttendee(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list();
    return new EventDetail(r.id(), r.calendarId(), r.calendarName(), r.calendarKind(), r.title(), r.description(), r.location(),
        r.startsAt(), r.endsAt(), r.allDay(), new RecurrenceRule(r.freq(), r.interval(), r.until()), r.organizerId(), r.organizerName(), r.roomId(), r.roomName(),
        attendees, responseOf(r.id(), me), editable(r, me));
  }

  // ---- Changing ----------------------------------------------------------------------------

  public EventDetail create(EventInput in) {
    var me = CurrentUser.require();
    UUID calendarId = in.calendarId() != null ? in.calendarId() : calendars.ensurePersonal(me.membershipId(), me.name());
    var cal = calendars.find(calendarId).orElseThrow(() -> ApiException.notFound("That calendar doesn't exist."));
    if (!calendars.canView(cal, me.membershipId())) throw ApiException.notFound("That calendar doesn't exist.");
    if (!calendars.canEdit(cal, me.membershipId())) throw ApiException.forbidden("You can see this calendar but not add events to it.");
    String title = clean(in.title(), 200, "bad_title", "Give the event a title under 200 characters.", true);
    var times = times(in.startsAt(), in.endsAt(), Boolean.TRUE.equals(in.allDay()));
    var rule = rule(in.recurrence());
    if (in.roomId() != null) rooms.requireFree(in.roomId(), times[0], Duration.between(times[0], times[1]), rule.freq(), rule.interval(), rule.until(), null);
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into events (id, tenant_id, calendar_id, title, description, location, starts_at, ends_at, all_day,
                                recur_freq, recur_interval, recur_until, organizer_id, room_id)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), calendarId, title, clean(in.description(), 5000, "bad_description", "Keep the description under 5,000 characters.", false),
            clean(in.location(), 200, "bad_location", "Keep the place under 200 characters.", false), at(times[0]), at(times[1]),
            Boolean.TRUE.equals(in.allDay()), rule.freq(), rule.interval(), rule.until(), me.membershipId(), in.roomId()).update();
    jdbc.sql("insert into event_attendees (tenant_id, event_id, membership_id, response) values (?, ?, ?, 'accepted')")
        .params(TenantContext.require(), id, me.membershipId()).update();
    var invited = addAttendees(id, in.attendeeIds(), me.membershipId());
    audit.record("calendar.event_created", "event", id, Map.of("title", title));
    announce(id, title, times[0], invited, NotificationType.EVENT_INVITED, me.name() + " invited you to " + title);
    return get(id);
  }

  public EventDetail update(UUID id, EventInput in) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!seen(r, me.membershipId())) throw ApiException.notFound("That event doesn't exist.");
    if (!editable(r, me.membershipId())) throw ApiException.forbidden("You can see this event but not change it.");
    String title = in.title() == null ? r.title() : clean(in.title(), 200, "bad_title", "Give the event a title under 200 characters.", true);
    String description = in.description() == null ? r.description() : clean(in.description(), 5000, "bad_description", "Keep the description under 5,000 characters.", false);
    String location = in.location() == null ? r.location() : clean(in.location(), 200, "bad_location", "Keep the place under 200 characters.", false);
    boolean allDay = in.allDay() == null ? r.allDay() : in.allDay();
    var times = times(in.startsAt() == null ? r.startsAt() : in.startsAt(), in.endsAt() == null ? r.endsAt() : in.endsAt(), allDay);
    var rule = in.recurrence() == null ? new RecurrenceRule(r.freq(), r.interval(), r.until()) : rule(in.recurrence());
    UUID room = Boolean.TRUE.equals(in.clearRoom()) ? null : in.roomId() != null ? in.roomId() : r.roomId();
    if (room != null) rooms.requireFree(room, times[0], Duration.between(times[0], times[1]), rule.freq(), rule.interval(), rule.until(), id);
    boolean moved = !times[0].equals(r.startsAt()) || !times[1].equals(r.endsAt()) || !location.equals(r.location());
    jdbc.sql("""
            update events set title = ?, description = ?, location = ?, starts_at = ?, ends_at = ?, all_day = ?,
                   recur_freq = ?, recur_interval = ?, recur_until = ?, room_id = ?, updated_at = now() where id = ?""")
        .params(title, description, location, at(times[0]), at(times[1]), allDay, rule.freq(), rule.interval(), rule.until(), room, id).update();
    if (!times[0].equals(r.startsAt()) || !rule.freq().equals(r.freq())) {
      jdbc.sql("delete from event_exclusions where event_id = ?").param(id).update(); // the old dates no longer exist
    }
    var invited = in.attendeeIds() == null ? List.<UUID>of() : replaceAttendees(id, in.attendeeIds(), r.organizerId());
    audit.record("calendar.event_updated", "event", id, Map.of());
    announce(id, title, times[0], invited, NotificationType.EVENT_INVITED, me.name() + " invited you to " + title);
    if (moved) {
      var others = new ArrayList<>(jdbc.sql("select membership_id from event_attendees where event_id = ?").param(id).query(UUID.class).list());
      others.removeAll(invited);
      others.remove(me.membershipId());
      announce(id, title, times[0], others, NotificationType.EVENT_CHANGED, me.name() + " changed " + title);
    }
    return get(id);
  }

  public void delete(UUID id) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!seen(r, me.membershipId())) throw ApiException.notFound("That event doesn't exist.");
    if (!editable(r, me.membershipId())) throw ApiException.forbidden("You can see this event but not delete it.");
    jdbc.sql("delete from events where id = ?").param(id).update();
    audit.record("calendar.event_deleted", "event", id, Map.of("title", r.title()));
    outbox.publish("calendar.event_changed", Map.of("eventId", id));
  }

  /** Removes one occurrence of a repeating event. */
  public void skip(UUID id, Instant occursAt) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!seen(r, me.membershipId())) throw ApiException.notFound("That event doesn't exist.");
    if (!editable(r, me.membershipId())) throw ApiException.forbidden("You can see this event but not change it.");
    if ("none".equals(r.freq())) throw ApiException.badRequest("not_repeating", "This event doesn't repeat; delete it instead.");
    jdbc.sql("insert into event_exclusions (tenant_id, event_id, occurs_at) values (?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), id, at(occursAt)).update();
    outbox.publish("calendar.event_changed", Map.of("eventId", id));
  }

  /** The person's answer to an invitation. */
  public EventDetail respond(UUID id, String response) {
    var me = CurrentUser.require();
    if (!Set.of("accepted", "tentative", "declined").contains(response)) {
      throw ApiException.badRequest("bad_response", "Answer accepted, tentative or declined.");
    }
    int changed = jdbc.sql("update event_attendees set response = ? where event_id = ? and membership_id = ?")
        .params(response, id, me.membershipId()).update();
    if (changed == 0) throw ApiException.notFound("You aren't invited to that event.");
    outbox.publish("calendar.event_changed", Map.of("eventId", id));
    return get(id);
  }

  // ---- Helpers -----------------------------------------------------------------------------

  private static String clean(@Nullable String text, int max, String code, String message, boolean required) {
    String s = text == null ? "" : text.strip();
    if ((required && s.isEmpty()) || s.length() > max) throw ApiException.badRequest(code, message);
    return s;
  }

  /** Start and end as stored. All-day events cover whole UTC days; the end is the first moment after the last day. */
  static Instant[] times(@Nullable Instant start, @Nullable Instant end, boolean allDay) {
    if (start == null) throw ApiException.badRequest("bad_time", "Say when the event starts.");
    Instant e = end == null ? start.plus(1, ChronoUnit.HOURS) : end;
    if (allDay) {
      Instant s = start.truncatedTo(ChronoUnit.DAYS);
      Instant last = e.truncatedTo(ChronoUnit.DAYS);
      if (!last.isAfter(s)) last = s.plus(1, ChronoUnit.DAYS);
      return new Instant[] {s, last};
    }
    if (e.isBefore(start)) throw ApiException.badRequest("bad_time", "The event can't end before it starts.");
    return new Instant[] {start, e};
  }

  private static RecurrenceRule rule(@Nullable RecurrenceRule in) {
    if (in == null || in.freq() == null || "none".equals(in.freq())) return new RecurrenceRule("none", 1, null);
    if (!Recurrence.valid(in.freq())) throw ApiException.badRequest("bad_recurrence", "Repeat daily, weekly, monthly or yearly.");
    if (in.interval() < 1 || in.interval() > 52) throw ApiException.badRequest("bad_recurrence", "Repeat every 1 to 52 days, weeks, months or years.");
    return new RecurrenceRule(in.freq(), in.interval(), in.until());
  }

  /** Invites people (never twice) and returns the ones newly added. */
  private List<UUID> addAttendees(UUID eventId, @Nullable List<UUID> ids, UUID organizer) {
    var added = new ArrayList<UUID>();
    if (ids == null) return added;
    for (UUID who : new HashSet<>(ids)) {
      if (who.equals(organizer)) continue;
      if (!calendars.isMember(who)) throw ApiException.badRequest("bad_attendee", "You can only invite members of this workspace.");
      int n = jdbc.sql("""
              insert into event_attendees (tenant_id, event_id, membership_id) values (?, ?, ?)
              on conflict do nothing""").params(TenantContext.require(), eventId, who).update();
      if (n > 0) added.add(who);
    }
    return added;
  }

  private List<UUID> replaceAttendees(UUID eventId, List<UUID> ids, UUID organizer) {
    var wanted = new HashSet<>(ids);
    wanted.add(organizer);
    for (UUID existing : jdbc.sql("select membership_id from event_attendees where event_id = ?").param(eventId).query(UUID.class).list()) {
      if (!wanted.contains(existing)) {
        jdbc.sql("delete from event_attendees where event_id = ? and membership_id = ?").params(eventId, existing).update();
      }
    }
    return addAttendees(eventId, ids, organizer);
  }

  private void announce(UUID eventId, String title, Instant start, List<UUID> people, NotificationType type, String headline) {
    outbox.publish("calendar.event_changed", Map.of("eventId", eventId));
    if (people.isEmpty()) return;
    notifications.notify(people, type, headline, start.toString().replace("T", " ").replace(":00Z", " UTC").replace("Z", " UTC"),
        "/calendar/me?event=" + eventId, CurrentUser.require().membershipId());
  }
}
