package com.companybrain.calendar;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What AI actions need from the calendar (AA-1): the calendars the person can add to, their time
 * zone, and creating an event through the same {@link Events#create} as the screen, as them.
 */
@Service
@Transactional
public class CalendarForAi {
  public record CalendarHit(UUID id, String name, String kind) {}

  public record Created(UUID id, String title, String link) {}

  private final Calendars calendars;
  private final Events events;
  private final JdbcClient jdbc;

  CalendarForAi(Calendars calendars, Events events, JdbcClient jdbc) {
    this.calendars = calendars;
    this.events = events;
    this.jdbc = jdbc;
  }

  /** Calendars the signed-in person can add events to: their own first. */
  public List<CalendarHit> calendars() {
    return calendars.list().stream().filter(Calendars.CalendarInfo::canEdit).map(c -> new CalendarHit(c.id(), c.name(), c.kind())).toList();
  }

  /** Refuses unless the signed-in person could add an event to this calendar; null means their own. */
  @Transactional(readOnly = true)
  public void requireCanAdd(@Nullable UUID calendarId) {
    var me = CurrentUser.require();
    if (!me.isTenantUser() || !calendars.isMember(me.membershipId())) throw ApiException.forbidden("The calendar is for workspace members.");
    if (calendarId == null) return;
    var cal = calendars.find(calendarId).orElseThrow(() -> ApiException.notFound("That calendar doesn't exist."));
    if (!calendars.canView(cal, me.membershipId())) throw ApiException.notFound("That calendar doesn't exist.");
    if (!calendars.canEdit(cal, me.membershipId())) throw ApiException.forbidden("You can see this calendar but not add events to it.");
  }

  @Transactional(readOnly = true)
  public boolean canOpen(@Nullable UUID calendarId, UUID membershipId) {
    if (calendarId == null) return true;
    return calendars.find(calendarId).map(c -> calendars.canView(c, membershipId)).orElse(false);
  }

  @Transactional(readOnly = true)
  public String label(@Nullable UUID calendarId) {
    if (calendarId == null) return "your own calendar";
    return calendars.find(calendarId).map(Calendars.Cal::name).orElseThrow(() -> ApiException.notFound("That calendar doesn't exist."));
  }

  /** The signed-in person's own time zone, which times without one are read in. */
  @Transactional(readOnly = true)
  public ZoneId zone() {
    return events.zoneOf(CurrentUser.require().membershipId());
  }

  /** A time as the model or the card wrote it: with an offset, or local to {@code zone}. */
  public static Instant at(String text, ZoneId zone) {
    String t = text == null ? "" : text.strip();
    try {
      return OffsetDateTime.parse(t).toInstant();
    } catch (DateTimeParseException e) {
      try {
        return LocalDateTime.parse(t).atZone(zone).toInstant();
      } catch (DateTimeParseException e2) {
        throw ApiException.badRequest("bad_time", "Give the time as a date and time, such as 2027-01-05T14:00.");
      }
    }
  }

  /** An active workspace member's name, for the card. Not found otherwise. */
  @Transactional(readOnly = true)
  public String personName(UUID membershipId) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ? and m.status = 'active'")
        .param(membershipId).query(String.class).optional().orElseThrow(() -> ApiException.notFound("Person not found."));
  }

  public Created create(@Nullable UUID calendarId, String title, Instant start, Instant end, @Nullable String location, @Nullable String description,
      List<UUID> attendeeIds, List<String> guestAddresses) {
    var guests = guestAddresses.stream().map(a -> new EventGuests.GuestInput(a, null)).toList();
    var e = events.create(new Events.EventInput(calendarId, title, description, location, start, end, false, null, attendeeIds, null, null,
        null, null, null, guests.isEmpty() ? null : guests, "event"));
    String date = start.atZone(zone()).toLocalDate().toString();
    return new Created(e.id(), title, "/calendar?view=week&date=" + date);
  }
}
