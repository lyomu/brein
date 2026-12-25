package com.companybrain.integrations;

import com.companybrain.calendar.Events;
import com.companybrain.calendar.RRules;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Two-way calendar sync for one connected account (ADR 0025). Rules:
 * the person's personal calendar is the local side; events found outside are created here, events made here are created outside;
 * a change on one side is copied to the other; if both sides changed since the last sync, the outside copy wins;
 * a deletion on either side is copied.
 * All-day events and repeating series sync too: a series travels once, with its rule and removed dates. A date changed or
 * cancelled outside becomes a change to that one occurrence here. A series whose rule Company Brain can't express comes in
 * as single events, and the summary says so. One-date changes made here stay here (the series itself still syncs).
 * The outside calls happen between short transactions, never inside one.
 */
@Component
class CalendarSync {
  record Result(String summary) {}

  private record Link(String externalId, UUID eventId, String direction, String etag, String hash) {}

  private record Push(UUID eventId, Adapter.OutEvent out, String hash, String externalId) {}

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final Events events;

  CalendarSync(JdbcClient jdbc, PlatformTransactionManager tm, Events events) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(tm);
    this.events = events;
  }

  private static String hash(String title, Instant start, Instant end) {
    return Integer.toHexString((title + "|" + start + "|" + end).hashCode());
  }

  private static boolean repeats(Events.EventDetail l) {
    return l.recurrence() != null && !"none".equals(l.recurrence().freq());
  }

  /** A plain single event keeps the hash it always had, so links made before series synced stay valid. */
  private String localHash(Events.EventDetail l) {
    if (!l.allDay() && !repeats(l)) return hash(l.title(), l.startsAt(), l.endsAt());
    String rule = repeats(l) ? String.valueOf(RRules.write(l.recurrence(), l.startsAt(), l.allDay() ? ZoneOffset.UTC : ZoneId.of(l.timeZone()))) : "";
    String removed = repeats(l) ? events.removedOccurrences(l.id()).toString() : "";
    return Integer.toHexString((l.title() + "|" + l.startsAt() + "|" + l.endsAt() + "|" + l.allDay() + "|" + l.timeZone() + "|" + rule + "|" + removed).hashCode());
  }

  private Adapter.OutEvent out(Events.EventDetail l) {
    return new Adapter.OutEvent(l.title(), l.startsAt(), l.endsAt(), l.allDay(), l.timeZone(), repeats(l) ? l.recurrence() : null,
        repeats(l) ? events.removedOccurrences(l.id()) : List.of());
  }

  private static final class Plan {
    int newIn, updatedIn, deletedIn, conflicts, datesIn;
    final Set<String> flattened = new HashSet<>();
    final List<Push> inserts = new ArrayList<>();
    final List<Push> updates = new ArrayList<>();
    final List<String> externalDeletes = new ArrayList<>();
  }

  Result run(UUID integrationId, UUID me, Adapter a, IntegrationProperties.ProviderConfig cfg, String token) {
    Instant from = Instant.now().minus(Duration.ofDays(30));
    Instant to = Instant.now().plus(Duration.ofDays(60));
    List<Adapter.ExtEvent> ext = a.listEvents(cfg, token, from, to);
    Plan plan = tx.execute(s -> pull(integrationId, me, ext, from, to));

    int pushedNew = 0;
    int pushedUpdated = 0;
    int pushedDeleted = 0;
    var done = new ArrayList<Object[]>();
    try {
      for (Push p : plan.inserts) {
        var w = a.insertEvent(cfg, token, p.out());
        done.add(new Object[] {"insert", p.eventId(), w, p.hash()});
        pushedNew++;
      }
      for (Push p : plan.updates) {
        var w = a.updateEvent(cfg, token, p.externalId(), p.out());
        done.add(new Object[] {"update", p.eventId(), w, p.hash()});
        pushedUpdated++;
      }
      for (String id : plan.externalDeletes) {
        try {
          a.deleteEvent(cfg, token, id);
        } catch (Http.Failure f) {
          if (f.status != 404 && f.status != 410) throw f;
        }
        done.add(new Object[] {"delete", null, new Adapter.Written(id, ""), ""});
        pushedDeleted++;
      }
    } finally {
      // Whatever got through is recorded, even if a later call failed, so it is never done twice.
      tx.executeWithoutResult(s -> store(integrationId, done));
    }
    return new Result("Pulled " + plan.newIn + " new, " + plan.updatedIn + " changed, " + plan.deletedIn + " removed; pushed " + pushedNew + " new, "
        + pushedUpdated + " changed, " + pushedDeleted + " removed"
        + (plan.datesIn > 0 ? "; " + plan.datesIn + " single dates of repeating events changed or cancelled" : "")
        + (plan.conflicts > 0 ? "; " + plan.conflicts + " changed on both sides (the outside copy won)" : "")
        + (plan.flattened.isEmpty() ? "" : "; " + plan.flattened.size() + " repeating "
            + (plan.flattened.size() == 1 ? "event uses a rule" : "events use rules") + " Company Brain can't copy, so its dates came in one by one"));
  }

  private Events.EventInput input(Adapter.ExtEvent e, boolean creating) {
    var rule = e.rule() != null ? e.rule() : (creating ? null : new Events.RecurrenceRule("none", 1, null));
    return new Events.EventInput(null, e.title(), creating ? "" : null, creating ? "" : null, e.start(), e.end(), e.allDay(), rule, null, null, null,
        e.allDay() ? null : e.timeZone(), null, null, null, null);
  }

  /** Dates removed outside are removed here too (exclusions are cleared when a series' times change, so this runs after). */
  private void removeDates(UUID eventId, List<Instant> removed) {
    if (removed.isEmpty()) return;
    var already = new HashSet<>(events.removedOccurrences(eventId));
    for (Instant r : removed) {
      if (!already.contains(r) && events.hasOccurrence(eventId, r)) events.delete(eventId, "this", r);
    }
  }

  private Plan pull(UUID integrationId, UUID me, List<Adapter.ExtEvent> ext, Instant from, Instant to) {
    var plan = new Plan();
    var links = new HashMap<String, Link>();
    var byEvent = new HashSet<UUID>();
    for (var l : jdbc.sql("select external_id, event_id, direction, etag, local_hash from external_events where integration_id = ?").param(integrationId)
        .query((rs, n) -> new Link(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5))).list()) {
      links.put(l.externalId(), l);
      if (!"date".equals(l.direction())) byEvent.add(l.eventId());
    }
    Set<String> seen = new HashSet<>();
    // series before the dates that change them
    var ordered = new ArrayList<>(ext);
    ordered.sort(Comparator.comparing(e -> e.seriesId() != null));
    for (var e : ordered) {
      seen.add(e.id());
      if (e.flattenedFrom() != null) plan.flattened.add(e.flattenedFrom());
      if (e.seriesId() != null) {
        changeOneDate(integrationId, e, links, plan);
        continue;
      }
      var link = links.get(e.id());
      if (link == null) {
        var made = events.create(input(e, true));
        removeDates(made.id(), e.removed());
        var now = events.get(made.id());
        saveLink(integrationId, e.id(), made.id(), "in", e.etag(), localHash(now));
        links.put(e.id(), new Link(e.id(), made.id(), "in", e.etag(), localHash(now)));
        byEvent.add(made.id());
        plan.newIn++;
        continue;
      }
      var local = events.find(link.eventId());
      if (local.isEmpty()) {
        plan.externalDeletes.add(e.id());
        continue;
      }
      var l = local.get();
      boolean extChanged = !e.etag().equals(link.etag());
      boolean localChanged = !localHash(l).equals(link.hash());
      if (extChanged) {
        if (localChanged) plan.conflicts++;
        events.update(link.eventId(), input(e, false));
        removeDates(link.eventId(), e.removed());
        jdbc.sql("update external_events set etag = ?, local_hash = ? where integration_id = ? and external_id = ?")
            .params(e.etag(), localHash(events.get(link.eventId())), integrationId, e.id()).update();
        plan.updatedIn++;
      } else if (localChanged) {
        plan.updates.add(new Push(link.eventId(), out(l), localHash(l), e.id()));
      }
    }
    for (var link : links.values()) {
      if (seen.contains(link.externalId())) continue;
      if ("date".equals(link.direction())) {
        // a change to one date that is no longer reported; the change made here stays
        jdbc.sql("delete from external_events where integration_id = ? and external_id = ?").params(integrationId, link.externalId()).update();
        continue;
      }
      var local = events.find(link.eventId());
      if (local.isEmpty()) {
        jdbc.sql("delete from external_events where integration_id = ? and external_id = ?").params(integrationId, link.externalId()).update();
      } else if (inWindow(local.get(), from, to)) {
        // Gone outside, still here, and inside the window we looked at: it was deleted outside.
        events.delete(link.eventId());
        jdbc.sql("delete from external_events where integration_id = ? and external_id = ?").params(integrationId, link.externalId()).update();
        plan.deletedIn++;
      }
    }
    var pushed = new HashSet<UUID>();
    for (var c : events.between(from, to)) {
      if (!c.organizerId().equals(me) || !"personal".equals(c.calendarKind()) || "out_of_office".equals(c.kind()) || !c.canEdit()) continue;
      if (byEvent.contains(c.eventId()) || !pushed.add(c.eventId())) continue;
      var l = events.get(c.eventId());
      plan.inserts.add(new Push(c.eventId(), out(l), localHash(l), null));
    }
    return plan;
  }

  /** A series is in the window when any of its dates may fall in it; a single event when it starts in it. */
  private static boolean inWindow(Events.EventDetail l, Instant from, Instant to) {
    if (!repeats(l)) return !l.startsAt().isBefore(from) && l.startsAt().isBefore(to);
    var until = l.recurrence().until();
    return l.startsAt().isBefore(to) && (until == null || !until.isBefore(from.atZone(ZoneOffset.UTC).toLocalDate()));
  }

  /** A date of a series changed or cancelled outside becomes a change to that one occurrence here, once per change. */
  private void changeOneDate(UUID integrationId, Adapter.ExtEvent e, Map<String, Link> links, Plan plan) {
    var series = links.get(e.seriesId());
    if (series == null || "date".equals(series.direction())) return; // the series is outside the window, or came in date by date
    var known = links.get(e.id());
    if (known != null && known.etag().equals(e.etag())) return;
    if (e.originalStart() == null || !events.hasOccurrence(series.eventId(), e.originalStart())) return;
    if (e.cancelled()) {
      if (!events.removedOccurrences(series.eventId()).contains(e.originalStart())) events.delete(series.eventId(), "this", e.originalStart());
    } else {
      events.update(series.eventId(), new Events.EventInput(null, e.title(), null, null, e.start(), e.end(), null, null, null, null, null), "this",
          e.originalStart());
    }
    saveLink(integrationId, e.id(), series.eventId(), "date", e.etag(), "");
    // the series' own link keeps its hash in step, so this change isn't pushed back as a local edit
    var detail = events.get(series.eventId());
    jdbc.sql("update external_events set local_hash = ? where integration_id = ? and external_id = ?")
        .params(localHash(detail), integrationId, series.externalId()).update();
    plan.datesIn++;
  }

  private void saveLink(UUID integrationId, String externalId, UUID eventId, String direction, String etag, String hash) {
    jdbc.sql("""
            insert into external_events (tenant_id, integration_id, external_id, event_id, direction, etag, local_hash)
            values ((select tenant_id from integrations where id = ?), ?, ?, ?, ?, ?, ?)
            on conflict (integration_id, external_id) do update set etag = excluded.etag, local_hash = excluded.local_hash""")
        .params(integrationId, integrationId, externalId, eventId, direction, etag, hash).update();
  }

  private void store(UUID integrationId, List<Object[]> done) {
    for (var d : done) {
      var w = (Adapter.Written) d[2];
      switch ((String) d[0]) {
        case "insert" -> saveLink(integrationId, w.id(), (UUID) d[1], "out", w.etag(), (String) d[3]);
        case "update" -> jdbc.sql("update external_events set etag = ?, local_hash = ? where integration_id = ? and external_id = ?")
            .params(w.etag(), d[3], integrationId, w.id()).update();
        default -> jdbc.sql("delete from external_events where integration_id = ? and external_id = ?").params(integrationId, w.id()).update();
      }
    }
  }
}
