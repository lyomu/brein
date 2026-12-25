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
import java.net.URI;
import java.sql.Array;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Events on calendars: creating, changing (one occurrence, this and following, or all), inviting
 * people and outside guests, answering, reminders, and listing what falls in a range (ADR 0019).
 */
@Service
@Transactional
public class Events {
  static final int MAX_RANGE_DAYS = 100;
  static final List<Integer> REMINDER_CHOICES = List.of(0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080);

  public record RecurrenceRule(
      @Schema(allowableValues = {"none", "daily", "weekly", "monthly", "yearly"}) String freq,
      int interval,
      @Nullable LocalDate until,
      @Nullable Integer count,
      @Nullable @Schema(description = "Weekdays of a weekly series: MO, TU, WE, TH, FR, SA, SU") List<String> byDay,
      @Nullable @Schema(allowableValues = {"day", "weekday", "last"}) String monthMode) {
    public RecurrenceRule(String freq, int interval, @Nullable LocalDate until) {
      this(freq, interval, until, null, null, null);
    }
  }

  /** One occurrence of an event in the requested range. */
  public record CalendarEvent(
      UUID eventId,
      UUID calendarId,
      String calendarName,
      @Schema(allowableValues = {"personal", "team", "department", "organisation"}) String calendarKind,
      @Schema(allowableValues = {"event", "focus", "out_of_office"}) String kind,
      String title,
      String location,
      @Schema(description = "When the series put this occurrence; send it back to change or remove just this one") Instant occursAt,
      Instant startsAt,
      Instant endsAt,
      boolean allDay,
      String timeZone,
      boolean recurring,
      @Schema(description = "This occurrence was changed on its own") boolean changed,
      @Nullable String videoUrl,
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
      @Schema(allowableValues = {"event", "focus"}) String kind,
      String title,
      String description,
      String location,
      Instant startsAt,
      Instant endsAt,
      boolean allDay,
      String timeZone,
      RecurrenceRule recurrence,
      @Nullable String videoUrl,
      List<Integer> reminders,
      boolean myRemindersOff,
      UUID organizerId,
      String organizerName,
      @Nullable UUID roomId,
      @Nullable String roomName,
      List<EventAttendee> attendees,
      List<EventGuests.Guest> guests,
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
      @Nullable Boolean clearRoom,
      @Nullable @Schema(description = "An IANA time zone such as Africa/Nairobi; the organiser's own by default") String timeZone,
      @Nullable @Schema(description = "An https meeting link; empty removes it") String videoUrl,
      @Nullable @Schema(description = "Minutes before the start: 0, 5, 10, 15, 30, 60, 120, 1440, 2880 or 10080") List<Integer> reminders,
      @Nullable List<EventGuests.GuestInput> guests,
      @Nullable @Schema(allowableValues = {"event", "focus"}) String kind) {
    public EventInput(@Nullable UUID calendarId, @Nullable String title, @Nullable String description, @Nullable String location,
        @Nullable Instant startsAt, @Nullable Instant endsAt, @Nullable Boolean allDay, @Nullable RecurrenceRule recurrence,
        @Nullable List<UUID> attendeeIds, @Nullable UUID roomId, @Nullable Boolean clearRoom) {
      this(calendarId, title, description, location, startsAt, endsAt, allDay, recurrence, attendeeIds, roomId, clearRoom, null, null, null, null, null);
    }
  }

  record Row(Occurrences.Series series, UUID calendarId, String calendarName, String calendarKind, String title, String description,
      String location, UUID organizerId, String organizerName, @Nullable UUID roomId, @Nullable String roomName, @Nullable String videoUrl,
      List<Integer> reminders, String kind, int sequence) {
    UUID id() {
      return series.id();
    }
  }

  private static final String SELECT = "select " + Occurrences.COLUMNS + """
      , e.calendar_id, c.name, c.kind, e.title, e.description, e.location, e.organizer_id, ou.name, e.room_id, rm.name,
        e.video_url, e.reminders, e.kind, e.ics_sequence
      from events e join calendars c on c.id = e.calendar_id
      join memberships om on om.id = e.organizer_id join users ou on ou.id = om.user_id
      left join rooms rm on rm.id = e.room_id""";

  private final JdbcClient jdbc;
  private final Calendars calendars;
  private final Outbox outbox;
  private final Notifications notifications;
  private final AuditLog audit;
  private final Rooms rooms;
  private final Occurrences occurrences;
  private final EventGuests guests;
  private final ObjectProvider<OutOfOffice> away;

  Events(JdbcClient jdbc, Calendars calendars, Outbox outbox, Notifications notifications, AuditLog audit, Rooms rooms, Occurrences occurrences,
      EventGuests guests, ObjectProvider<OutOfOffice> away) {
    this.rooms = rooms;
    this.jdbc = jdbc;
    this.calendars = calendars;
    this.outbox = outbox;
    this.notifications = notifications;
    this.audit = audit;
    this.occurrences = occurrences;
    this.guests = guests;
    this.away = away;
  }

  private static Row row(java.sql.ResultSet rs) throws java.sql.SQLException {
    Array rem = rs.getArray(23);
    var reminders = new ArrayList<Integer>();
    if (rem != null) for (Object o : (Object[]) rem.getArray()) reminders.add(((Number) o).intValue());
    return new Row(Occurrences.series(rs, 1), rs.getObject(12, UUID.class), rs.getString(13), rs.getString(14), rs.getString(15), rs.getString(16),
        rs.getString(17), rs.getObject(18, UUID.class), rs.getString(19), rs.getObject(20, UUID.class), rs.getString(21), rs.getString(22),
        reminders, rs.getString(24), rs.getInt(25));
  }

  private static OffsetDateTime at(Instant i) {
    return OffsetDateTime.ofInstant(i, ZoneOffset.UTC);
  }

  Row load(UUID id) {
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

  /** A member's own time zone, or UTC. */
  ZoneId zoneOf(UUID membershipId) {
    return Occurrences.zone(jdbc.sql("select u.time_zone from memberships m join users u on u.id = m.user_id where m.id = ?")
        .param(membershipId).query(String.class).optional().orElse(null));
  }

  // ---- Reading -----------------------------------------------------------------------------

  /**
   * Every occurrence between from and to on calendars the person can see, or that they are invited to, plus who is away.
   * Not read-only: someone whose approved leave falls in range gets their personal calendar made, to show it on.
   */
  @Transactional
  public List<CalendarEvent> between(Instant from, Instant to) {
    var me = CurrentUser.require();
    if (!to.isAfter(from) || Duration.between(from, to).toDays() > MAX_RANGE_DAYS) {
      throw ApiException.badRequest("bad_range", "Ask for at most " + MAX_RANGE_DAYS + " days at a time.");
    }
    boolean member = calendars.isMember(me.membershipId());
    var rows = jdbc.sql(SELECT + " where " + Occurrences.MAY_OVERLAP + """

               and ((c.kind <> 'personal' and :member) or c.owner_id = :me
                    or exists (select 1 from event_attendees a where a.event_id = e.id and a.membership_id = :me))""")
        .param("to", at(to)).param("from", at(from)).param("member", member).param("me", me.membershipId())
        .query((rs, n) -> row(rs)).list();
    var out = new ArrayList<CalendarEvent>();
    var editableCalendar = new HashMap<UUID, Boolean>();
    for (var r : rows) {
      boolean canEdit = r.organizerId().equals(me.membershipId()) || editableCalendar.computeIfAbsent(r.calendarId(),
          c -> calendars.find(c).map(cal -> calendars.canEdit(cal, me.membershipId())).orElse(false));
      String mine = responseOf(r.id(), me.membershipId());
      int attendees = jdbc.sql("select count(*) from event_attendees where event_id = ?").param(r.id()).query(Integer.class).single();
      for (var o : occurrences.between(r.series(), from, to)) {
        var c = o.change();
        out.add(new CalendarEvent(r.id(), r.calendarId(), r.calendarName(), r.calendarKind(), r.kind(),
            c != null && c.title() != null ? c.title() : r.title(), c != null && c.location() != null ? c.location() : r.location(),
            o.occursAt(), o.startsAt(), o.endsAt(), r.series().allDay(), r.series().zone().getId(), r.series().rule().repeats(), c != null,
            c != null && c.videoUrl() != null ? c.videoUrl() : r.videoUrl(), r.organizerId(), r.organizerName(), r.roomName(), mine, attendees, canEdit));
      }
    }
    if (member) out.addAll(awayBetween(me.membershipId(), from, to));
    out.sort(Comparator.comparing(CalendarEvent::startsAt).thenComparing(CalendarEvent::title));
    return out;
  }

  /**
   * Approved leave as all-day "Out of office" blocks: the person's own on their personal calendar, and
   * teammates' on the team calendars they share. The type and reason of leave are never shown.
   */
  private List<CalendarEvent> awayBetween(UUID me, Instant from, Instant to) {
    var source = away.getIfAvailable();
    if (source == null) return List.of();
    // the team calendars this person can see, with their members
    var teamCalendars = jdbc.sql("""
            select c.id, c.name, tm.membership_id, u.name
            from calendars c join team_members tm on tm.team_id = c.team_id
            join memberships m on m.id = tm.membership_id join users u on u.id = m.user_id
            where c.kind = 'team' and m.status = 'active'""")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4)}).list();
    var people = new LinkedHashSet<UUID>();
    people.add(me);
    for (var t : teamCalendars) people.add((UUID) t[2]);
    LocalDate first = from.atZone(ZoneOffset.UTC).toLocalDate().minusDays(1);
    LocalDate last = to.atZone(ZoneOffset.UTC).toLocalDate().plusDays(1);
    var spans = source.approvedBetween(people, first, last);
    if (spans.isEmpty()) return List.of();
    var out = new ArrayList<CalendarEvent>();
    UUID personal = jdbc.sql("select id from calendars where owner_id = ?").param(me).query(UUID.class).optional().orElse(null);
    String myName = jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?").param(me).query(String.class).single();
    for (var s : spans) {
      Instant start = s.from().atStartOfDay(ZoneOffset.UTC).toInstant();
      Instant end = s.to().plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
      if (!start.isBefore(to) || !end.isAfter(from)) continue;
      if (s.membershipId().equals(me)) {
        if (personal == null) personal = calendars.ensurePersonal(me, myName);
        out.add(awayBlock(s, personal, "My calendar", "personal", "Out of office", start, end, me, myName));
      }
      for (var t : teamCalendars) {
        if (!t[2].equals(s.membershipId())) continue;
        out.add(awayBlock(s, (UUID) t[0], (String) t[1], "team", t[3] + " · Out of office", start, end, s.membershipId(), (String) t[3]));
      }
    }
    return out;
  }

  private static CalendarEvent awayBlock(OutOfOffice.Away s, UUID calendarId, String calendarName, String kind, String title, Instant start,
      Instant end, UUID who, String name) {
    UUID id = UUID.nameUUIDFromBytes(("away:" + s.membershipId() + ":" + s.from() + ":" + calendarId).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    return new CalendarEvent(id, calendarId, calendarName, kind, "out_of_office", title, "", start, start, end, true, "UTC", false, false, null,
        who, name, null, null, 0, false);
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
    boolean remindersOff = jdbc.sql("select reminders_off from event_attendees where event_id = ? and membership_id = ?").params(r.id(), me)
        .query(Boolean.class).optional().orElse(false);
    boolean canEdit = editable(r, me);
    var rule = r.series().rule();
    return new EventDetail(r.id(), r.calendarId(), r.calendarName(), r.calendarKind(), r.kind(), r.title(), r.description(), r.location(),
        r.series().first(), r.series().end(), r.series().allDay(), r.series().zone().getId(),
        new RecurrenceRule(rule.freq(), rule.interval(), rule.until(), rule.count(), rule.byDay(), rule.monthMode()), r.videoUrl(), r.reminders(),
        remindersOff, r.organizerId(), r.organizerName(), r.roomId(), r.roomName(), attendees, canEdit ? guests.list(r.id()) : List.of(),
        responseOf(r.id(), me), canEdit);
  }

  // ---- Creating ----------------------------------------------------------------------------

  public EventDetail create(EventInput in) {
    var me = CurrentUser.require();
    UUID calendarId = in.calendarId() != null ? in.calendarId() : calendars.ensurePersonal(me.membershipId(), me.name());
    var cal = calendars.find(calendarId).orElseThrow(() -> ApiException.notFound("That calendar doesn't exist."));
    if (!calendars.canView(cal, me.membershipId())) throw ApiException.notFound("That calendar doesn't exist.");
    if (!calendars.canEdit(cal, me.membershipId())) throw ApiException.forbidden("You can see this calendar but not add events to it.");
    String kind = kind(in.kind());
    if ("focus".equals(kind) && !"personal".equals(cal.kind())) throw ApiException.badRequest("bad_kind", "Focus time goes on your own calendar.");
    var fields = new Fields(
        clean(in.title(), 200, "bad_title", "Give the event a title under 200 characters.", true),
        clean(in.description(), 5000, "bad_description", "Keep the description under 5,000 characters.", false),
        clean(in.location(), 200, "bad_location", "Keep the place under 200 characters.", false),
        video(in.videoUrl()),
        in.timeZone() == null ? zoneOf(me.membershipId()) : zone(in.timeZone()),
        in.reminders() == null ? List.of(10) : reminders(in.reminders()));
    boolean allDay = Boolean.TRUE.equals(in.allDay());
    var times = times(in.startsAt(), in.endsAt(), allDay);
    var rule = rule(in.recurrence(), times[0], allDay ? ZoneOffset.UTC : fields.zone());
    UUID id = insert(calendarId, fields, times, allDay, rule, me.membershipId(), in.roomId(), kind, null);
    jdbc.sql("insert into event_attendees (tenant_id, event_id, membership_id, response) values (?, ?, ?, 'accepted')")
        .params(TenantContext.require(), id, me.membershipId()).update();
    var invited = addAttendees(id, in.attendeeIds(), me.membershipId());
    if (in.guests() != null && !in.guests().isEmpty()) guests.invite(id, in.guests());
    audit.record("calendar.event_created", "event", id, Map.of("title", fields.title()));
    announce(id, fields.title(), times[0], invited, NotificationType.EVENT_INVITED, me.name() + " invited you to " + fields.title());
    return get(id);
  }

  record Fields(String title, String description, String location, @Nullable String videoUrl, ZoneId zone, List<Integer> reminders) {}

  private UUID insert(UUID calendarId, Fields f, Instant[] times, boolean allDay, Recurrence.Rule rule, UUID organizer, @Nullable UUID roomId,
      String kind, @Nullable UUID ignoreForRoom) {
    UUID id = UUID.randomUUID();
    if (roomId != null) {
      rooms.requireFree(roomId, new Occurrences.Series(id, times[0], times[1], allDay, f.zone(), rule), ignoreForRoom);
    }
    jdbc.sql("""
            insert into events (id, tenant_id, calendar_id, title, description, location, starts_at, ends_at, all_day,
                                recur_freq, recur_interval, recur_until, recur_count, recur_by_day, recur_month_mode,
                                time_zone, video_url, reminders, kind, organizer_id, room_id)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), calendarId, f.title(), f.description(), f.location(), at(times[0]), at(times[1]), allDay,
            rule.freq(), rule.interval(), rule.until(), rule.count(), rule.byDay().toArray(new String[0]), rule.monthMode(),
            f.zone().getId(), f.videoUrl(), f.reminders().toArray(new Integer[0]), kind, organizer, roomId).update();
    return id;
  }

  // ---- Changing ----------------------------------------------------------------------------

  /**
   * Changes an event. For a repeating one, {@code scope} says what changes: "this" occurrence (at
   * {@code occursAt}), "following" (that one and later ones become a new series) or "all" (the default).
   */
  public EventDetail update(UUID id, EventInput in, @Nullable String scope, @Nullable Instant occursAt) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!seen(r, me.membershipId())) throw ApiException.notFound("That event doesn't exist.");
    if (!editable(r, me.membershipId())) throw ApiException.forbidden("You can see this event but not change it.");
    String s = scope(scope);
    if (!r.series().rule().repeats() || "all".equals(s)) return updateAll(r, in);
    Instant when = requireOccurrence(r, occursAt);
    if ("this".equals(s)) return updateOne(r, in, when);
    if (when.equals(r.series().first())) return updateAll(r, in);
    return split(r, in, when);
  }

  public EventDetail update(UUID id, EventInput in) {
    return update(id, in, null, null);
  }

  private EventDetail updateAll(Row r, EventInput in) {
    var me = CurrentUser.require();
    UUID id = r.id();
    var f = merged(r, in);
    boolean allDay = in.allDay() == null ? r.series().allDay() : in.allDay();
    Instant start = in.startsAt() == null ? r.series().first() : in.startsAt();
    Instant end = in.endsAt() != null ? in.endsAt() : in.startsAt() != null ? in.startsAt().plus(r.series().length()) : r.series().end();
    var times = times(start, end, allDay);
    var rule = in.recurrence() == null ? r.series().rule() : rule(in.recurrence(), times[0], allDay ? ZoneOffset.UTC : f.zone());
    UUID room = Boolean.TRUE.equals(in.clearRoom()) ? null : in.roomId() != null ? in.roomId() : r.roomId();
    if (room != null) rooms.requireFree(room, new Occurrences.Series(id, times[0], times[1], allDay, f.zone(), rule), id);
    boolean moved = !times[0].equals(r.series().first()) || !times[1].equals(r.series().end()) || !f.location().equals(r.location())
        || !rule.equals(r.series().rule()) || !f.zone().equals(r.series().zone());
    jdbc.sql("""
            update events set title = ?, description = ?, location = ?, starts_at = ?, ends_at = ?, all_day = ?,
                   recur_freq = ?, recur_interval = ?, recur_until = ?, recur_count = ?, recur_by_day = ?, recur_month_mode = ?,
                   time_zone = ?, video_url = ?, reminders = ?, room_id = ?, ics_sequence = ics_sequence + 1, updated_at = now()
            where id = ?""")
        .params(f.title(), f.description(), f.location(), at(times[0]), at(times[1]), allDay, rule.freq(), rule.interval(), rule.until(),
            rule.count(), rule.byDay().toArray(new String[0]), rule.monthMode(), f.zone().getId(), f.videoUrl(), f.reminders().toArray(new Integer[0]),
            room, id).update();
    if (!times[0].equals(r.series().first()) || !rule.equals(r.series().rule()) || !f.zone().equals(r.series().zone())) {
      // the old dates no longer exist
      jdbc.sql("delete from event_exclusions where event_id = ?").param(id).update();
      jdbc.sql("delete from event_overrides where event_id = ?").param(id).update();
    }
    var invited = in.attendeeIds() == null ? List.<UUID>of() : replaceAttendees(id, in.attendeeIds(), r.organizerId());
    if (in.guests() != null) guests.replace(id, in.guests());
    else if (moved) guests.announceChange(id);
    audit.record("calendar.event_updated", "event", id, Map.of());
    announce(id, f.title(), times[0], invited, NotificationType.EVENT_INVITED, me.name() + " invited you to " + f.title());
    if (moved) tellAttendees(id, invited, f.title(), times[0], me.name() + " changed " + f.title());
    return get(id);
  }

  /** Changes one occurrence only: its time, title, place, description or link. */
  private EventDetail updateOne(Row r, EventInput in, Instant occursAt) {
    var me = CurrentUser.require();
    if (in.recurrence() != null || in.attendeeIds() != null || in.guests() != null || in.roomId() != null || in.clearRoom() != null
        || in.calendarId() != null || in.timeZone() != null || in.reminders() != null || in.allDay() != null) {
      throw ApiException.badRequest("whole_series", "Change the repeat, people, guests, room or calendar for all events in the series.");
    }
    var old = jdbc.sql("select starts_at, ends_at from event_overrides where event_id = ? and occurs_at = ?").params(r.id(), at(occursAt))
        .query((rs, n) -> new Instant[] {rs.getObject(1, OffsetDateTime.class).toInstant(), rs.getObject(2, OffsetDateTime.class).toInstant()})
        .optional().orElse(new Instant[] {occursAt, occursAt.plus(r.series().length())});
    Instant start = in.startsAt() == null ? old[0] : in.startsAt();
    Instant end = in.endsAt() != null ? in.endsAt() : in.startsAt() != null ? in.startsAt().plus(Duration.between(old[0], old[1])) : old[1];
    var times = times(start, end, r.series().allDay());
    String title = in.title() == null ? null : clean(in.title(), 200, "bad_title", "Give the event a title under 200 characters.", true);
    String description = in.description() == null ? null : clean(in.description(), 5000, "bad_description", "Keep the description under 5,000 characters.", false);
    String location = in.location() == null ? null : clean(in.location(), 200, "bad_location", "Keep the place under 200 characters.", false);
    String videoUrl = in.videoUrl() == null ? null : video(in.videoUrl());
    jdbc.sql("""
            insert into event_overrides (tenant_id, event_id, occurs_at, starts_at, ends_at, title, description, location, video_url)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?)
            on conflict (event_id, occurs_at) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at,
              title = coalesce(excluded.title, event_overrides.title), description = coalesce(excluded.description, event_overrides.description),
              location = coalesce(excluded.location, event_overrides.location), video_url = coalesce(excluded.video_url, event_overrides.video_url),
              updated_at = now()""")
        .params(TenantContext.require(), r.id(), at(occursAt), at(times[0]), at(times[1]), title, description, location, videoUrl).update();
    jdbc.sql("update events set ics_sequence = ics_sequence + 1, updated_at = now() where id = ?").param(r.id()).update();
    audit.record("calendar.event_updated", "event", r.id(), Map.of("occurrence", occursAt.toString()));
    guests.announceChange(r.id());
    tellAttendees(r.id(), List.of(), title == null ? r.title() : title, times[0], me.name() + " changed one " + r.title());
    return get(r.id());
  }

  /** Ends the series before {@code occursAt} and starts a new one there with the changes. Returns the new series. */
  private EventDetail split(Row r, EventInput in, Instant occursAt) {
    var me = CurrentUser.require();
    var s = r.series();
    var oldRule = s.rule();
    LocalDate lastDay = occursAt.atZone(s.expandZone()).toLocalDate().minusDays(1);
    Integer remaining = oldRule.count() == null ? null : Math.max(1, oldRule.count() - Recurrence.countBefore(s.first(), s.length(), s.expandZone(), oldRule, occursAt));
    jdbc.sql("update events set recur_until = ?, recur_count = null, ics_sequence = ics_sequence + 1, updated_at = now() where id = ?")
        .params(lastDay, r.id()).update();
    jdbc.sql("delete from event_exclusions where event_id = ? and occurs_at >= ?").params(r.id(), at(occursAt)).update();
    jdbc.sql("delete from event_overrides where event_id = ? and occurs_at >= ?").params(r.id(), at(occursAt)).update();

    var f = merged(r, in);
    boolean allDay = in.allDay() == null ? s.allDay() : in.allDay();
    Instant start = in.startsAt() == null ? occursAt : in.startsAt();
    Instant end = in.endsAt() != null ? in.endsAt() : start.plus(s.length());
    var times = times(start, end, allDay);
    var rule = in.recurrence() != null ? rule(in.recurrence(), times[0], allDay ? ZoneOffset.UTC : f.zone())
        : new Recurrence.Rule(oldRule.freq(), oldRule.interval(), oldRule.until(), remaining, oldRule.byDay(), oldRule.monthMode());
    UUID room = Boolean.TRUE.equals(in.clearRoom()) ? null : in.roomId() != null ? in.roomId() : r.roomId();
    UUID next = insert(r.calendarId(), f, times, allDay, rule, r.organizerId(), room, r.kind(), r.id());
    // the people come along with their answers
    jdbc.sql("""
            insert into event_attendees (tenant_id, event_id, membership_id, response, reminders_off)
            select tenant_id, ?, membership_id, response, reminders_off from event_attendees where event_id = ?""").params(next, r.id()).update();
    var invited = in.attendeeIds() == null ? List.<UUID>of() : replaceAttendees(next, in.attendeeIds(), r.organizerId());
    if (in.guests() != null) guests.invite(next, in.guests());
    else guests.copy(r.id(), next);
    guests.announceChange(r.id());
    audit.record("calendar.event_split", "event", r.id(), Map.of("newEventId", next.toString(), "from", occursAt.toString()));
    announce(next, f.title(), times[0], invited, NotificationType.EVENT_INVITED, me.name() + " invited you to " + f.title());
    tellAttendees(next, invited, f.title(), times[0], me.name() + " changed " + f.title() + " from " + day(occursAt, s.expandZone()));
    return get(next);
  }

  /** Deletes an event, or for a repeating one just this occurrence ("this") or this and later ones ("following"). */
  public void delete(UUID id, @Nullable String scope, @Nullable Instant occursAt) {
    var me = CurrentUser.require();
    var r = load(id);
    if (!seen(r, me.membershipId())) throw ApiException.notFound("That event doesn't exist.");
    if (!editable(r, me.membershipId())) throw ApiException.forbidden("You can see this event but not delete it.");
    String s = scope(scope);
    if (r.series().rule().repeats() && !"all".equals(s)) {
      Instant when = requireOccurrence(r, occursAt);
      if ("this".equals(s)) {
        jdbc.sql("insert into event_exclusions (tenant_id, event_id, occurs_at) values (?, ?, ?) on conflict do nothing")
            .params(TenantContext.require(), id, at(when)).update();
        jdbc.sql("delete from event_overrides where event_id = ? and occurs_at = ?").params(id, at(when)).update();
        jdbc.sql("update events set ics_sequence = ics_sequence + 1, updated_at = now() where id = ?").param(id).update();
        guests.announceChange(id);
        outbox.publish("calendar.event_changed", Map.of("eventId", id));
        return;
      }
      if (!when.equals(r.series().first())) {
        LocalDate lastDay = when.atZone(r.series().expandZone()).toLocalDate().minusDays(1);
        jdbc.sql("update events set recur_until = ?, recur_count = null, ics_sequence = ics_sequence + 1, updated_at = now() where id = ?")
            .params(lastDay, id).update();
        jdbc.sql("delete from event_overrides where event_id = ? and occurs_at >= ?").params(id, at(when)).update();
        guests.announceChange(id);
        outbox.publish("calendar.event_changed", Map.of("eventId", id));
        return;
      }
    }
    guests.cancelAll(id);
    tellAttendees(id, List.of(), r.title(), r.series().first(), me.name() + " cancelled " + r.title());
    jdbc.sql("delete from events where id = ?").param(id).update();
    audit.record("calendar.event_deleted", "event", id, Map.of("title", r.title()));
    outbox.publish("calendar.event_changed", Map.of("eventId", id));
  }

  public void delete(UUID id) {
    delete(id, null, null);
  }

  /** Whether {@code occursAt} is one of the series' own dates (before any change to it), for sync. */
  @Transactional(readOnly = true)
  public boolean hasOccurrence(UUID id, Instant occursAt) {
    var r = jdbc.sql(SELECT + " where e.id = ?").param(id).query((rs, n) -> row(rs)).optional().orElse(null);
    if (r == null || !r.series().rule().repeats()) return false;
    var s = r.series();
    return Recurrence.occursAt(s.first(), s.length(), s.expandZone(), s.rule(), occursAt);
  }

  /** The occurrences removed from a series, oldest first, for sync. */
  @Transactional(readOnly = true)
  public List<Instant> removedOccurrences(UUID id) {
    return jdbc.sql("select occurs_at from event_exclusions where event_id = ? order by occurs_at").param(id)
        .query((rs, n) -> rs.getObject(1, OffsetDateTime.class).toInstant()).list();
  }

  /** Removes one occurrence of a repeating event. */
  public void skip(UUID id, Instant occursAt) {
    var r = load(id);
    if (!r.series().rule().repeats()) throw ApiException.badRequest("not_repeating", "This event doesn't repeat; delete it instead.");
    delete(id, "this", occursAt);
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

  /** Turns this event's reminders off (or back on) for the asker only. */
  public EventDetail setMyReminders(UUID id, boolean off) {
    var me = CurrentUser.require();
    int changed = jdbc.sql("update event_attendees set reminders_off = ? where event_id = ? and membership_id = ?")
        .params(off, id, me.membershipId()).update();
    if (changed == 0) throw ApiException.notFound("You aren't invited to that event.");
    return get(id);
  }

  // ---- Helpers -----------------------------------------------------------------------------

  private static String scope(@Nullable String scope) {
    if (scope == null || scope.isBlank()) return "all";
    if (!Set.of("this", "following", "all").contains(scope)) throw ApiException.badRequest("bad_scope", "Change this event, the following ones, or all.");
    return scope;
  }

  private static String kind(@Nullable String kind) {
    if (kind == null || kind.isBlank()) return "event";
    if (!Set.of("event", "focus").contains(kind)) throw ApiException.badRequest("bad_kind", "An event is an event or focus time.");
    return kind;
  }

  private Instant requireOccurrence(Row r, @Nullable Instant occursAt) {
    if (occursAt == null) throw ApiException.badRequest("bad_occurrence", "Say which occurrence: send occursAt.");
    var s = r.series();
    if (!Recurrence.occursAt(s.first(), s.length(), s.expandZone(), s.rule(), occursAt)) {
      throw ApiException.badRequest("bad_occurrence", "That isn't one of this event's dates.");
    }
    return occursAt;
  }

  private Fields merged(Row r, EventInput in) {
    return new Fields(
        in.title() == null ? r.title() : clean(in.title(), 200, "bad_title", "Give the event a title under 200 characters.", true),
        in.description() == null ? r.description() : clean(in.description(), 5000, "bad_description", "Keep the description under 5,000 characters.", false),
        in.location() == null ? r.location() : clean(in.location(), 200, "bad_location", "Keep the place under 200 characters.", false),
        in.videoUrl() == null ? r.videoUrl() : video(in.videoUrl()),
        in.timeZone() == null ? r.series().zone() : zone(in.timeZone()),
        in.reminders() == null ? r.reminders() : reminders(in.reminders()));
  }

  private static String clean(@Nullable String text, int max, String code, String message, boolean required) {
    String s = text == null ? "" : text.strip();
    if ((required && s.isEmpty()) || s.length() > max) throw ApiException.badRequest(code, message);
    return s;
  }

  static ZoneId zone(String id) {
    try {
      var z = ZoneId.of(id.strip());
      if (!"UTC".equals(z.getId()) && !ZoneId.getAvailableZoneIds().contains(z.getId())) throw new DateTimeException(id);
      return z;
    } catch (DateTimeException e) {
      throw ApiException.badRequest("bad_time_zone", "Choose a time zone such as Africa/Nairobi or Europe/London.");
    }
  }

  /** A meeting link: https only, or null when empty. */
  static @Nullable String video(@Nullable String url) {
    if (url == null || url.isBlank()) return null;
    String u = url.strip();
    try {
      var uri = URI.create(u);
      if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || u.length() > 500) throw new IllegalArgumentException();
      return u;
    } catch (IllegalArgumentException e) {
      throw ApiException.badRequest("bad_video_url", "Paste the meeting link starting with https://.");
    }
  }

  static List<Integer> reminders(List<Integer> in) {
    var set = new TreeSet<Integer>();
    for (Integer m : in) {
      if (m == null || !REMINDER_CHOICES.contains(m)) throw ApiException.badRequest("bad_reminder", "Remind 0, 5, 10, 15 or 30 minutes, 1 or 2 hours, 1 or 2 days, or a week before.");
      set.add(m);
    }
    if (set.size() > 5) throw ApiException.badRequest("bad_reminder", "Keep to five reminders.");
    return List.copyOf(set);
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
    if (Duration.between(start, e).toDays() > 31) throw ApiException.badRequest("bad_time", "An event can last at most 31 days.");
    return new Instant[] {start, e};
  }

  static Recurrence.Rule rule(@Nullable RecurrenceRule in, Instant first, ZoneId zone) {
    if (in == null || in.freq() == null || "none".equals(in.freq())) return Recurrence.Rule.simple("none", 1, null);
    if (!Recurrence.valid(in.freq())) throw ApiException.badRequest("bad_recurrence", "Repeat daily, weekly, monthly or yearly.");
    if (in.interval() < 1 || in.interval() > 52) throw ApiException.badRequest("bad_recurrence", "Repeat every 1 to 52 days, weeks, months or years.");
    if (in.count() != null && in.until() != null) throw ApiException.badRequest("bad_recurrence", "End on a date or after a number of times, not both.");
    if (in.count() != null && (in.count() < 1 || in.count() > 500)) throw ApiException.badRequest("bad_recurrence", "Repeat 1 to 500 times.");
    var days = new ArrayList<String>();
    if (in.byDay() != null && !in.byDay().isEmpty()) {
      if (!"weekly".equals(in.freq())) throw ApiException.badRequest("bad_recurrence", "Choose weekdays only for a weekly repeat.");
      var set = new TreeSet<Integer>();
      for (String d : in.byDay()) {
        int i = Recurrence.DAYS.indexOf(d == null ? "" : d.toUpperCase(Locale.ROOT));
        if (i < 0) throw ApiException.badRequest("bad_recurrence", "Weekdays are MO, TU, WE, TH, FR, SA and SU.");
        set.add(i);
      }
      set.add(first.atZone(zone).getDayOfWeek().getValue() - 1); // the first occurrence is always one of the days
      for (int i : set) days.add(Recurrence.DAYS.get(i));
    }
    String mode = in.monthMode() == null || in.monthMode().isBlank() ? "day" : in.monthMode();
    if (!Set.of("day", "weekday", "last").contains(mode)) throw ApiException.badRequest("bad_recurrence", "Repeat monthly on the date, the weekday or the last weekday.");
    if (!"day".equals(mode) && !"monthly".equals(in.freq())) mode = "day";
    if (in.until() != null && in.until().isBefore(first.atZone(zone).toLocalDate())) {
      throw ApiException.badRequest("bad_recurrence", "The repeat can't end before the event starts.");
    }
    return new Recurrence.Rule(in.freq(), in.interval(), in.until(), in.count(), List.copyOf(days), mode);
  }

  /** Invites people (never twice) and returns the ones newly added. */
  private List<UUID> addAttendees(UUID eventId, @Nullable List<UUID> ids, UUID organizer) {
    var added = new ArrayList<UUID>();
    if (ids == null) return added;
    if (ids.size() > 200) throw ApiException.badRequest("bad_attendee", "Invite at most 200 people.");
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

  private void tellAttendees(UUID eventId, List<UUID> skip, String title, Instant start, String headline) {
    var me = CurrentUser.require().membershipId();
    var others = new ArrayList<>(jdbc.sql("select membership_id from event_attendees where event_id = ? and response <> 'declined'")
        .param(eventId).query(UUID.class).list());
    others.removeAll(skip);
    others.remove(me);
    announce(eventId, title, start, others, NotificationType.EVENT_CHANGED, headline);
  }

  private static String day(Instant i, ZoneId zone) {
    return i.atZone(zone).format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH));
  }

  private void announce(UUID eventId, String title, Instant start, List<UUID> people, NotificationType type, String headline) {
    outbox.publish("calendar.event_changed", Map.of("eventId", eventId));
    if (people.isEmpty()) return;
    // each person reads the time in their own zone
    for (UUID who : people) {
      ZoneId z = zoneOf(who);
      String when = start.atZone(z).format(DateTimeFormatter.ofPattern("EEE d MMM yyyy, HH:mm", Locale.ENGLISH)) + " (" + z.getId() + ")";
      notifications.notify(List.of(who), type, headline, when, "/calendar?event=" + eventId, CurrentUser.require().membershipId());
    }
  }
}
