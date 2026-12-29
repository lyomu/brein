package com.companybrain.calendar;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import com.companybrain.tenancy.Pauses;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * People outside the workspace invited to an event by email. Each gets an iCalendar invitation and a
 * private link to answer; only the link's hash is kept. Guests see the title, time, place and
 * organiser, never the description or who else is invited, and they never count in availability.
 */
@Service
@Transactional
public class EventGuests {
  static final int MAX_GUESTS = 50;
  private static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]+\\.[^@\\s]{2,}$");

  public record GuestInput(String email, @Nullable String name) {}

  public record Guest(UUID id, String email, String name,
      @Schema(allowableValues = {"pending", "accepted", "tentative", "declined"}) String response, @Nullable Instant answeredAt) {}

  /** What a guest sees on their answer page. */
  public record PublicEvent(String title, Instant startsAt, Instant endsAt, boolean allDay, String timeZone, String location,
      @Nullable String videoUrl, boolean recurring, String organizerName, String workspaceName, String guestName,
      @Schema(allowableValues = {"pending", "accepted", "tentative", "declined"}) String response) {}

  private record EventInfo(UUID id, String title, String location, @Nullable String videoUrl, Occurrences.Series series, int sequence,
      String organizerName, String organizerEmail) {}

  private final JdbcClient jdbc;
  private final Mailer mailer;
  private final CbProperties props;
  private final Pauses pauses;

  EventGuests(JdbcClient jdbc, Mailer mailer, CbProperties props, Pauses pauses) {
    this.jdbc = jdbc;
    this.mailer = mailer;
    this.props = props;
    this.pauses = pauses;
  }

  @Transactional(readOnly = true)
  public List<Guest> list(UUID eventId) {
    return jdbc.sql("select id, email, name, response, answered_at from event_guests where event_id = ? order by lower(coalesce(nullif(name, ''), email))")
        .param(eventId)
        .query((rs, n) -> new Guest(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getObject(5, OffsetDateTime.class) == null ? null : rs.getObject(5, OffsetDateTime.class).toInstant()))
        .list();
  }

  /** Invites new guests (an address already invited is left alone) and mails each one. */
  void invite(UUID eventId, List<GuestInput> in) {
    var clean = validate(in);
    int existing = jdbc.sql("select count(*) from event_guests where event_id = ?").param(eventId).query(Integer.class).single();
    var fresh = new ArrayList<String[]>();
    for (var g : clean) {
      String token = Tokens.random();
      int added = jdbc.sql("""
              insert into event_guests (id, tenant_id, event_id, email, name, token_hash) values (?, ?, ?, ?, ?, ?)
              on conflict (event_id, lower(email)) do nothing""")
          .params(UUID.randomUUID(), TenantContext.require(), eventId, g.email(), g.name() == null ? "" : g.name(), Tokens.sha256(token)).update();
      if (added > 0) fresh.add(new String[] {g.email(), g.name() == null ? "" : g.name(), token});
    }
    if (existing + fresh.size() > MAX_GUESTS) throw ApiException.badRequest("too_many_guests", "Invite at most " + MAX_GUESTS + " guests.");
    if (!fresh.isEmpty()) mail(eventId, fresh, false);
  }

  /** Makes the guest list exactly {@code in}: removed guests get a cancellation, the rest an updated invitation. */
  void replace(UUID eventId, List<GuestInput> in) {
    var clean = validate(in);
    var wanted = new HashSet<String>();
    for (var g : clean) wanted.add(g.email().toLowerCase(Locale.ROOT));
    var gone = new ArrayList<String[]>();
    for (var g : list(eventId)) {
      if (!wanted.contains(g.email().toLowerCase(Locale.ROOT))) {
        gone.add(new String[] {g.email(), g.name(), null});
        jdbc.sql("delete from event_guests where id = ?").param(g.id()).update();
      }
    }
    if (!gone.isEmpty()) mail(eventId, gone, true);
    announceChange(eventId);
    invite(eventId, clean);
  }

  /** The guests of a series move to its new half with new links. */
  void copy(UUID from, UUID to) {
    var old = list(from);
    if (old.isEmpty()) return;
    invite(to, old.stream().map(g -> new GuestInput(g.email(), g.name())).toList());
  }

  /** Sends every guest who hasn't declined the event as it now is. Their links stay the same. */
  void announceChange(UUID eventId) {
    var people = jdbc.sql("select email, name from event_guests where event_id = ? and response <> 'declined'").param(eventId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), null}).list();
    if (!people.isEmpty()) mail(eventId, people, false);
  }

  /** Tells every guest the event is called off. Call before deleting it. */
  void cancelAll(UUID eventId) {
    var people = jdbc.sql("select email, name from event_guests where event_id = ?").param(eventId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), null}).list();
    if (!people.isEmpty()) mail(eventId, people, true);
  }

  // ---- The guest's own page (no sign-in; the link is the key) -------------------------------

  @Transactional(readOnly = true)
  public PublicEvent view(String token) {
    var g = guestByToken(token);
    var e = info((UUID) g[1]);
    String workspace = jdbc.sql("select name from tenants where id = ?").param(TenantContext.require()).query(String.class).single();
    return new PublicEvent(e.title(), e.series().first(), e.series().end(), e.series().allDay(), e.series().zone().getId(), e.location(),
        e.videoUrl(), e.series().rule().repeats(), e.organizerName(), workspace, (String) g[2], (String) g[3]);
  }

  public PublicEvent respond(String token, String response) {
    if (!Set.of("accepted", "tentative", "declined").contains(response)) throw ApiException.badRequest("bad_response", "Answer accepted, tentative or declined.");
    var g = guestByToken(token);
    jdbc.sql("update event_guests set response = ?, answered_at = now() where id = ?").params(response, g[0]).update();
    return view(token);
  }

  /** id, event id, name, response; refused once the event is over. */
  private Object[] guestByToken(String token) {
    if (token == null || token.length() < 20 || token.length() > 200) throw ApiException.notFound("This invitation link isn't valid.");
    var g = jdbc.sql("select id, event_id, name, response from event_guests where token_hash = ?").param(Tokens.sha256(token))
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)}).optional()
        .orElseThrow(() -> ApiException.notFound("This invitation link isn't valid."));
    var e = info((UUID) g[1]);
    if (over(e.series())) throw new ApiException(org.springframework.http.HttpStatus.GONE, "expired", "This event is over, so the invitation link no longer works.");
    return g;
  }

  /** Over when its last occurrence has ended; a series with no end never is. */
  private static boolean over(Occurrences.Series s) {
    Instant now = Instant.now();
    if (!s.rule().repeats()) return s.end().isBefore(now);
    if (s.rule().until() != null) return s.rule().until().plusDays(2).atStartOfDay(ZoneOffset.UTC).toInstant().isBefore(now);
    if (s.rule().count() != null) {
      var all = Recurrence.starts(s.first(), s.length(), s.expandZone(), s.rule(), s.first(), now.plus(java.time.Duration.ofDays(3650)), Set.of());
      return !all.isEmpty() && all.get(all.size() - 1).plus(s.length()).isBefore(now);
    }
    return false;
  }

  // ---- Mail --------------------------------------------------------------------------------

  private EventInfo info(UUID eventId) {
    return jdbc.sql("select " + Occurrences.COLUMNS + """
            , e.title, e.location, e.video_url, e.ics_sequence, u.name, u.email
            from events e join memberships m on m.id = e.organizer_id join users u on u.id = m.user_id where e.id = ?""")
        .param(eventId)
        .query((rs, n) -> new EventInfo(rs.getObject(1, UUID.class), rs.getString(12), rs.getString(13), rs.getString(14), Occurrences.series(rs, 1),
            rs.getInt(15), rs.getString(16), rs.getString(17)))
        .optional().orElseThrow(() -> ApiException.notFound("That event doesn't exist."));
  }

  /** people: email, name, token (null when the guest already has their link). Sent after the change is saved. */
  private void mail(UUID eventId, List<String[]> people, boolean cancel) {
    UUID tenantId = TenantContext.require();
    if (pauses.mailPaused(tenantId)) return; // held by the platform team (ADR 0041); nothing goes out
    var e = info(eventId);
    var removed = jdbc.sql("select occurs_at from event_exclusions where event_id = ?").param(eventId)
        .query((rs, n) -> rs.getObject(1, OffsetDateTime.class).toInstant()).list();
    String[] tenant = jdbc.sql("select slug, name from tenants where id = ?").param(tenantId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).single();
    String base = props.workspaceUrl(tenant[0]);
    String domain = java.net.URI.create(props.appUrl()).getHost();
    String when = when(e);
    var messages = new ArrayList<Runnable>();
    for (String[] p : people) {
      var invite = new Ics.Invite(e.id(), domain == null ? "company-brain" : domain, e.sequence(), e.title(), e.location(), e.videoUrl(),
          e.series().first(), e.series().end(), e.series().allDay(), e.series().zone(), e.series().rule(), removed, e.organizerName(),
          e.organizerEmail(), p[0], p[1] == null ? "" : p[1]);
      byte[] ics = Ics.write(invite, cancel).getBytes(StandardCharsets.UTF_8);
      String subject = (cancel ? "Cancelled: " : "Invitation: ") + e.title() + " · " + when;
      var body = new StringBuilder();
      body.append(e.organizerName()).append(cancel ? " cancelled " : " invited you to ").append(e.title()).append(" (").append(tenant[1]).append(").\n\n");
      body.append("When: ").append(when).append('\n');
      if (!e.location().isBlank()) body.append("Where: ").append(e.location()).append('\n');
      if (e.videoUrl() != null && !cancel) body.append("Join: ").append(e.videoUrl()).append('\n');
      if (!cancel && p[2] != null) body.append("\nAnswer here: ").append(base).append("/event-invite/").append(p[2]).append('\n');
      if (!cancel) body.append("\nThe attached calendar file adds it to your calendar.\n");
      String to = p[0];
      messages.add(() -> mailer.send(to, subject, body.toString(), cancel ? "cancel.ics" : "invite.ics", "text/calendar; charset=UTF-8; method="
          + (cancel ? "CANCEL" : "REQUEST"), ics));
    }
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          messages.forEach(Runnable::run);
        }
      });
    } else {
      messages.forEach(Runnable::run);
    }
  }

  private static String when(EventInfo e) {
    var s = e.series();
    if (s.allDay()) {
      LocalDate d = s.first().atZone(ZoneOffset.UTC).toLocalDate();
      return d.format(DateTimeFormatter.ofPattern("EEE d MMM yyyy", Locale.ENGLISH)) + " (all day)";
    }
    return s.first().atZone(s.zone()).format(DateTimeFormatter.ofPattern("EEE d MMM yyyy, HH:mm", Locale.ENGLISH)) + "–"
        + s.end().atZone(s.zone()).format(DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)) + " (" + s.zone().getId() + ")"
        + (s.rule().repeats() ? ", repeating" : "");
  }

  private static List<GuestInput> validate(List<GuestInput> in) {
    if (in.size() > MAX_GUESTS) throw ApiException.badRequest("too_many_guests", "Invite at most " + MAX_GUESTS + " guests.");
    var out = new ArrayList<GuestInput>();
    var seen = new HashSet<String>();
    for (var g : in) {
      String email = g == null || g.email() == null ? "" : g.email().strip();
      if (email.length() > 254 || !EMAIL.matcher(email).matches()) throw ApiException.badRequest("bad_guest", "\"" + email + "\" isn't an email address.");
      String name = g.name() == null ? "" : g.name().strip();
      if (name.length() > 120) throw ApiException.badRequest("bad_guest", "Keep guest names under 120 characters.");
      if (seen.add(email.toLowerCase(Locale.ROOT))) out.add(new GuestInput(email, name));
    }
    return out;
  }
}
