package com.companybrain.calendar;

import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Reminds people of an event a set time before it starts: the organiser and every attendee who hasn't
 * declined or switched the event's reminders off. Each reminder is said once (event_reminders_sent),
 * and one that is more than {@link #LATE} overdue, because the worker was down, is dropped rather than
 * sent late.
 */
@Service
@Transactional
public class EventReminders {
  static final Duration LATE = Duration.ofMinutes(10);
  static final Duration LONGEST = Duration.ofDays(7);
  private final JdbcClient jdbc;
  private final Occurrences occurrences;
  private final Notifications notifications;

  EventReminders(JdbcClient jdbc, Occurrences occurrences, Notifications notifications) {
    this.jdbc = jdbc;
    this.occurrences = occurrences;
    this.notifications = notifications;
  }

  private record Row(Occurrences.Series series, String title, List<Integer> reminders) {}

  private record Person(UUID membershipId, ZoneId zone) {}

  /** Sends what is due at {@code now}; returns how many reminders went out. */
  public int run(Instant now) {
    Instant from = now.minus(LATE);
    Instant to = now.plus(LONGEST).plus(LATE);
    var rows = jdbc.sql("select " + Occurrences.COLUMNS + ", e.title, e.reminders from events e where cardinality(e.reminders) > 0 and "
            + Occurrences.MAY_OVERLAP)
        .param("from", from.atOffset(java.time.ZoneOffset.UTC)).param("to", to.atOffset(java.time.ZoneOffset.UTC))
        .query((rs, n) -> new Row(Occurrences.series(rs, 1), rs.getString(12), List.of((Integer[]) rs.getArray(13).getArray())))
        .list();
    int sent = 0;
    for (var r : rows) {
      for (var o : occurrences.between(r.series(), from, to)) {
        for (int minutes : r.reminders()) {
          Instant at = o.startsAt().minus(Duration.ofMinutes(minutes));
          if (at.isAfter(now) || at.isBefore(now.minus(LATE))) continue;
          String title = o.change() != null && o.change().title() != null ? o.change().title() : r.title();
          sent += remind(r.series().id(), o.occursAt(), o.startsAt(), r.series().allDay(), title, minutes);
        }
      }
    }
    return sent;
  }

  private int remind(UUID eventId, Instant occursAt, Instant start, boolean allDay, String title, int minutes) {
    var people = jdbc.sql("""
            select a.membership_id, u.time_zone from event_attendees a
            join memberships m on m.id = a.membership_id and m.status = 'active' join users u on u.id = m.user_id
            where a.event_id = ? and a.response <> 'declined' and not a.reminders_off""")
        .param(eventId)
        .query((rs, n) -> new Person(rs.getObject(1, UUID.class), Occurrences.zone(rs.getString(2))))
        .list();
    int sent = 0;
    for (var p : people) {
      int fresh = jdbc.sql("""
              insert into event_reminders_sent (tenant_id, event_id, occurs_at, recipient, minutes) values (?, ?, ?, ?, ?)
              on conflict do nothing""")
          .params(TenantContext.require(), eventId, occursAt.atOffset(java.time.ZoneOffset.UTC), p.membershipId(), minutes).update();
      if (fresh == 0) continue;
      String when = allDay ? "All day, " + start.atZone(java.time.ZoneOffset.UTC).format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH))
          : start.atZone(p.zone()).format(DateTimeFormatter.ofPattern("EEE d MMM, HH:mm", Locale.ENGLISH)) + " (" + p.zone().getId() + ")";
      notifications.notify(List.of(p.membershipId()), NotificationType.EVENT_REMINDER, title + " " + lead(minutes), when,
          "/calendar?event=" + eventId, null);
      sent++;
    }
    return sent;
  }

  static String lead(int minutes) {
    if (minutes == 0) return "is starting now";
    if (minutes < 60) return "starts in " + minutes + " minutes";
    if (minutes < 1440) return "starts in " + (minutes / 60) + (minutes == 60 ? " hour" : " hours");
    if (minutes < 10080) return "starts in " + (minutes / 1440) + (minutes == 1440 ? " day" : " days");
    return "starts in a week";
  }
}

/** Runs the reminders every minute for every active workspace. */
@Component
@ConditionalOnProperty(name = "cb.event-reminders.worker-enabled", havingValue = "true")
class EventReminderWorker {
  private static final Logger log = LoggerFactory.getLogger(EventReminderWorker.class);
  private final EventReminders reminders;
  private final TenantDirectory tenants;

  EventReminderWorker(EventReminders reminders, TenantDirectory tenants) {
    this.reminders = reminders;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.event-reminders.poll-millis:60000}", initialDelayString = "${cb.event-reminders.initial-millis:90000}")
  void tick() {
    Instant now = Instant.now();
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), () -> reminders.run(now));
      } catch (RuntimeException e) {
        log.warn("Event reminders failed for a workspace: {}", e.toString());
      }
    }
  }
}
