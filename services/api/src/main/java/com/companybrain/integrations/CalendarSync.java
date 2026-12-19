package com.companybrain.integrations;

import com.companybrain.calendar.Events;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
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
 * a deletion on either side is copied. Recurring and all-day events are not synced yet.
 * The outside calls happen between short transactions, never inside one.
 */
@Component
class CalendarSync {
  record Result(String summary) {}

  private record Link(String externalId, UUID eventId, String direction, String etag, String hash) {}

  private record Push(UUID eventId, String title, Instant start, Instant end, String externalId) {}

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

  private static OffsetDateTime at(Instant i) {
    return OffsetDateTime.ofInstant(i, ZoneOffset.UTC);
  }

  private static final class Plan {
    int newIn, updatedIn, deletedIn, conflicts;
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
        var w = a.insertEvent(cfg, token, p.title(), p.start(), p.end());
        done.add(new Object[] {"insert", p.eventId(), w, hash(p.title(), p.start(), p.end())});
        pushedNew++;
      }
      for (Push p : plan.updates) {
        var w = a.updateEvent(cfg, token, p.externalId(), p.title(), p.start(), p.end());
        done.add(new Object[] {"update", p.eventId(), w, hash(p.title(), p.start(), p.end())});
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
        + pushedUpdated + " changed, " + pushedDeleted + " removed" + (plan.conflicts > 0 ? "; " + plan.conflicts + " changed on both sides (the outside copy won)" : ""));
  }

  private Plan pull(UUID integrationId, UUID me, List<Adapter.ExtEvent> ext, Instant from, Instant to) {
    var plan = new Plan();
    var links = new HashMap<String, Link>();
    var byEvent = new HashSet<UUID>();
    for (var l : jdbc.sql("select external_id, event_id, direction, etag, local_hash from external_events where integration_id = ?").param(integrationId)
        .query((rs, n) -> new Link(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5))).list()) {
      links.put(l.externalId(), l);
      byEvent.add(l.eventId());
    }
    Set<String> seen = new HashSet<>();
    for (var e : ext) {
      seen.add(e.id());
      var link = links.get(e.id());
      if (link == null) {
        var made = events.create(new Events.EventInput(null, e.title(), "", "", e.start(), e.end(), false, null, null, null, null));
        saveLink(integrationId, e.id(), made.id(), "in", e.etag(), hash(made.title(), made.startsAt(), made.endsAt()));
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
      boolean localChanged = !hash(l.title(), l.startsAt(), l.endsAt()).equals(link.hash());
      if (extChanged) {
        if (localChanged) plan.conflicts++;
        var changed = events.update(link.eventId(), new Events.EventInput(null, e.title(), null, null, e.start(), e.end(), null, null, null, null, null));
        jdbc.sql("update external_events set etag = ?, local_hash = ? where integration_id = ? and external_id = ?")
            .params(e.etag(), hash(changed.title(), changed.startsAt(), changed.endsAt()), integrationId, e.id()).update();
        plan.updatedIn++;
      } else if (localChanged) {
        plan.updates.add(new Push(link.eventId(), l.title(), l.startsAt(), l.endsAt(), e.id()));
      }
    }
    for (var link : links.values()) {
      if (seen.contains(link.externalId())) continue;
      var local = events.find(link.eventId());
      if (local.isEmpty()) {
        jdbc.sql("delete from external_events where integration_id = ? and external_id = ?").params(integrationId, link.externalId()).update();
      } else if (!local.get().startsAt().isBefore(from) && local.get().startsAt().isBefore(to)) {
        // Gone outside, still here, and inside the window we looked at: it was deleted outside.
        events.delete(link.eventId());
        jdbc.sql("delete from external_events where integration_id = ? and external_id = ?").params(integrationId, link.externalId()).update();
        plan.deletedIn++;
      }
    }
    for (var c : events.between(from, to)) {
      if (!c.organizerId().equals(me) || !"personal".equals(c.calendarKind()) || c.recurring() || c.allDay() || !c.canEdit()) continue;
      if (byEvent.contains(c.eventId())) continue;
      plan.inserts.add(new Push(c.eventId(), c.title(), c.startsAt(), c.endsAt(), null));
    }
    return plan;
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
