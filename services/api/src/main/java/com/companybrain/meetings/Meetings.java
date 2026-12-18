package com.companybrain.meetings;

import com.companybrain.audit.AuditLog;
import com.companybrain.calendar.Events;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.wiki.WikiPages;
import com.companybrain.wiki.WikiSharing;
import com.companybrain.work.Tasks;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A meeting is a calendar event you can open. Anyone who can see the event sees the agenda,
 * notes link, actions and decisions; the organiser and calendar editors change them. Notes are a
 * wiki page created on demand and shared with the attendees as editors, so the wiki's own access
 * rules still decide who can open it (ADR 0021).
 */
@Service
@Transactional
public class Meetings {
  private final JdbcClient jdbc;
  private final Events events;
  private final WikiPages pages;
  private final WikiSharing sharing;
  private final Tasks tasks;
  private final AuditLog audit;

  Meetings(JdbcClient jdbc, Events events, WikiPages pages, WikiSharing sharing, Tasks tasks, AuditLog audit) {
    this.jdbc = jdbc;
    this.events = events;
    this.pages = pages;
    this.sharing = sharing;
    this.tasks = tasks;
    this.audit = audit;
  }

  public record AgendaItem(UUID id, String title, @Nullable Integer minutes, @Nullable UUID ownerId, @Nullable String ownerName, boolean done) {}

  public record Action(UUID id, String title, @Nullable UUID assigneeId, @Nullable String assigneeName, @Nullable LocalDate dueDate,
      @Nullable UUID taskId, @Nullable String taskKey) {}

  public record MeetingDecision(UUID id, String title, String status, LocalDate decidedOn) {}

  public record MeetingDetail(UUID id, UUID eventId, String title, Instant startsAt, Instant endsAt, @Nullable UUID notesPageId,
      List<AgendaItem> agenda, List<Action> actions, List<MeetingDecision> decisions, boolean canEdit) {}

  public record MeetingRef(UUID id, UUID eventId, String title, Instant startsAt) {}

  /** The meeting behind an event the asker can see. */
  @Transactional(readOnly = true)
  public MeetingDetail forEvent(UUID eventId) {
    var event = events.get(eventId);
    var id = jdbc.sql("select id from meetings where event_id = ?").param(eventId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("This event isn't set up as a meeting."));
    return detail(id, event);
  }

  /** Meetings in the next and last weeks that the asker can see, for the meetings list and for linking decisions. */
  @Transactional(readOnly = true)
  public List<MeetingRef> recent(Instant from, Instant to) {
    CurrentUser.require();
    return events.between(from, to).stream().map(e -> jdbc.sql("select id from meetings where event_id = ?").param(e.eventId())
        .query(UUID.class).optional().map(id -> new MeetingRef(id, e.eventId(), e.title(), e.startsAt())).orElse(null))
        .filter(java.util.Objects::nonNull).distinct().toList();
  }

  public MeetingDetail create(UUID eventId) {
    var me = CurrentUser.require();
    var event = events.get(eventId);
    if (!event.canEdit()) throw ApiException.forbidden("Only the organiser can turn an event into a meeting.");
    if (jdbc.sql("select count(*) from meetings where event_id = ?").param(eventId).query(Integer.class).single() > 0) {
      throw ApiException.conflict("already_meeting", "This event already is a meeting.");
    }
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into meetings (id, tenant_id, event_id, created_by) values (?, ?, ?, ?)")
        .params(id, TenantContext.require(), eventId, me.membershipId()).update();
    audit.record("meeting.created", "meeting", id, Map.of("event", eventId.toString()));
    return detail(id, event);
  }

  private MeetingDetail detail(UUID id, Events.EventDetail event) {
    var agenda = jdbc.sql("""
            select a.id, a.title, a.minutes, a.owner_id, u.name, a.done from meeting_agenda_items a
            left join memberships m on m.id = a.owner_id left join users u on u.id = m.user_id
            where a.meeting_id = ? order by a.position""").param(id)
        .query((rs, n) -> new AgendaItem(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, Integer.class), rs.getObject(4, UUID.class),
            rs.getString(5), rs.getBoolean(6))).list();
    var actions = jdbc.sql("""
            select a.id, a.title, a.assignee_id, u.name, a.due_date, a.task_id from meeting_actions a
            left join memberships m on m.id = a.assignee_id left join users u on u.id = m.user_id
            where a.meeting_id = ? order by a.created_at""").param(id)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
            rs.getObject(5, LocalDate.class), rs.getObject(6, UUID.class)}).list().stream().map(r -> new Action((UUID) r[0], (String) r[1], (UUID) r[2],
            (String) r[3], (LocalDate) r[4], (UUID) r[5], taskKey((UUID) r[5]))).toList();
    var decisions = jdbc.sql("select id, title, status, decided_on from decisions where meeting_id = ? order by created_at").param(id)
        .query((rs, n) -> new MeetingDecision(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, LocalDate.class))).list();
    UUID notes = notesPage(id);
    return new MeetingDetail(id, event.id(), event.title(), event.startsAt(), event.endsAt(), notes, agenda, actions, decisions, event.canEdit());
  }

  private @Nullable UUID notesPage(UUID meetingId) {
    return jdbc.sql("select notes_page_id from meetings where id = ?").param(meetingId)
        .query((rs, n) -> java.util.Optional.ofNullable(rs.getObject(1, UUID.class))).single().orElse(null);
  }

  /** A task's key if the asker can open it; otherwise nothing (the action still shows its text). */
  private @Nullable String taskKey(@Nullable UUID taskId) {
    if (taskId == null) return null;
    return tasks.find(taskId).map(Tasks.WorkTask::key).orElse(null);
  }

  private UUID eventOf(UUID meetingId) {
    return jdbc.sql("select event_id from meetings where id = ?").param(meetingId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That meeting doesn't exist."));
  }

  /** The meeting for editing: the event must be visible, and the asker must be able to change it. */
  private Events.EventDetail editable(UUID meetingId) {
    var event = events.get(eventOf(meetingId));
    if (!event.canEdit()) throw ApiException.forbidden("You can view this meeting but not change it.");
    return event;
  }

  // ---- Agenda ------------------------------------------------------------------------------

  public MeetingDetail addAgenda(UUID meetingId, String title, @Nullable Integer minutes, @Nullable UUID ownerId) {
    var event = editable(meetingId);
    if (minutes != null && (minutes < 1 || minutes > 600)) throw ApiException.badRequest("bad_minutes", "A topic runs 1 to 600 minutes.");
    double pos = jdbc.sql("select coalesce(max(position), 0) + 1 from meeting_agenda_items where meeting_id = ?").param(meetingId).query(Double.class).single();
    jdbc.sql("insert into meeting_agenda_items (id, tenant_id, meeting_id, position, title, minutes, owner_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), meetingId, pos, clean(title), minutes, ownerId).update();
    return detail(meetingId, event);
  }

  public MeetingDetail updateAgenda(UUID itemId, @Nullable String title, @Nullable Boolean done) {
    UUID meeting = jdbc.sql("select meeting_id from meeting_agenda_items where id = ?").param(itemId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That agenda item doesn't exist."));
    var event = editable(meeting);
    if (title != null) jdbc.sql("update meeting_agenda_items set title = ? where id = ?").params(clean(title), itemId).update();
    if (done != null) jdbc.sql("update meeting_agenda_items set done = ? where id = ?").params(done, itemId).update();
    return detail(meeting, event);
  }

  public MeetingDetail deleteAgenda(UUID itemId) {
    UUID meeting = jdbc.sql("select meeting_id from meeting_agenda_items where id = ?").param(itemId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That agenda item doesn't exist."));
    var event = editable(meeting);
    jdbc.sql("delete from meeting_agenda_items where id = ?").param(itemId).update();
    return detail(meeting, event);
  }

  // ---- Notes (a wiki page) -----------------------------------------------------------------

  /** Creates the notes page once, and shares it with the organiser (owner) and the attendees (editors). */
  public MeetingDetail startNotes(UUID meetingId) {
    var me = CurrentUser.require();
    var event = editable(meetingId);
    var existing = notesPage(meetingId);
    if (existing != null) return detail(meetingId, event);
    var page = pages.create(null, "Notes: " + event.title());
    var grants = new ArrayList<WikiSharing.WikiGrantRequest>();
    grants.add(new WikiSharing.WikiGrantRequest("membership", me.membershipId(), "owner"));
    for (var a : event.attendees()) {
      if (!a.membershipId().equals(me.membershipId())) grants.add(new WikiSharing.WikiGrantRequest("membership", a.membershipId(), "editor"));
    }
    sharing.put(page.id(), "none", grants, false);
    jdbc.sql("update meetings set notes_page_id = ? where id = ?").params(page.id(), meetingId).update();
    audit.record("meeting.notes_started", "meeting", meetingId, Map.of("page", page.id().toString()));
    return detail(meetingId, event);
  }

  // ---- Action items ------------------------------------------------------------------------

  public MeetingDetail addAction(UUID meetingId, String title, @Nullable UUID assigneeId, @Nullable LocalDate dueDate) {
    var event = editable(meetingId);
    jdbc.sql("insert into meeting_actions (id, tenant_id, meeting_id, title, assignee_id, due_date) values (?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), meetingId, clean(title), assigneeId, dueDate).update();
    return detail(meetingId, event);
  }

  public MeetingDetail deleteAction(UUID actionId) {
    UUID meeting = jdbc.sql("select meeting_id from meeting_actions where id = ?").param(actionId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That action doesn't exist."));
    var event = editable(meeting);
    jdbc.sql("delete from meeting_actions where id = ?").param(actionId).update();
    return detail(meeting, event);
  }

  /** Turns an action item into a task in a project the asker can edit; the task keeps the assignee and due date. */
  public MeetingDetail makeTask(UUID actionId, UUID projectId) {
    record A(UUID meeting, String title, UUID assignee, LocalDate due, UUID task) {}
    var a = jdbc.sql("select meeting_id, title, assignee_id, due_date, task_id from meeting_actions where id = ?").param(actionId)
        .query((rs, n) -> new A(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getObject(4, LocalDate.class),
            rs.getObject(5, UUID.class))).optional().orElseThrow(() -> ApiException.notFound("That action doesn't exist."));
    var event = editable(a.meeting());
    if (a.task() != null) throw ApiException.conflict("already_task", "This action already became a task.");
    var task = tasks.create(projectId, a.title(), null, "From the meeting “" + event.title() + "”.", null, null, a.assignee(), a.due(), List.of("meeting"), null);
    jdbc.sql("update meeting_actions set task_id = ? where id = ?").params(task.id(), actionId).update();
    audit.record("meeting.action_to_task", "meeting", a.meeting(), Map.of("task", task.key()));
    return detail(a.meeting(), event);
  }

  private static String clean(@Nullable String s) {
    String t = s == null ? "" : s.strip();
    if (t.isEmpty() || t.length() > 300) throw ApiException.badRequest("bad_title", "Give it a text under 300 characters.");
    return t;
  }
}
