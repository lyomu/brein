package com.companybrain.operations;

import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The employee lifecycle (ADR 0023): onboarding and offboarding checklists, leave with balances and
 * manager approval, review cycles, and one-to-ones. One-to-ones are private to the two people in them;
 * a review is seen by its reviewer, by its subject once submitted, and by organisation managers.
 */
@Service
@Transactional
public class Lifecycle {
  static final List<String> ONBOARDING = List.of("Sign the handbook|person", "Set up accounts and devices|manager", "Meet the team|manager", "Agree the first 30 days|manager");
  static final List<String> OFFBOARDING = List.of("Return devices and badges|person", "Hand over work|person", "Remove access|manager", "Exit conversation|manager");

  private final JdbcClient jdbc;
  private final Staff staff;
  private final Notifications notifications;
  private final AuditLog audit;

  Lifecycle(JdbcClient jdbc, Staff staff, Notifications notifications, AuditLog audit) {
    this.audit = audit;
    this.jdbc = jdbc;
    this.staff = staff;
    this.notifications = notifications;
  }

  public record Item(UUID id, String title, @Nullable UUID assigneeId, @Nullable String assigneeName, @Nullable LocalDate dueDate, boolean done) {}

  public record Process(UUID id, UUID personId, String personName, @Schema(allowableValues = {"onboarding", "offboarding"}) String kind, LocalDate startDate, String status, List<Item> items) {}

  public record LeaveType(UUID id, String name, int daysPerYear) {}

  public record Balance(UUID typeId, String type, int allowed, int used, int remaining) {}

  public record Leave(UUID id, UUID personId, String personName, String type, LocalDate from, LocalDate to, int days, String reason,
      @Schema(allowableValues = {"pending", "approved", "rejected", "cancelled"}) String status, boolean canDecide, UUID typeId, String decisionNote,
      @Nullable String approverName) {}

  public record Cycle(UUID id, String name, LocalDate startsOn, LocalDate endsOn, String status) {}

  public record Review(UUID id, UUID cycleId, String cycleName, UUID revieweeId, String revieweeName, UUID reviewerId, String reviewerName,
      @Nullable Integer rating, @Nullable String notes, String status) {}

  public record OneOnOne(UUID id, UUID managerId, String managerName, UUID reportId, String reportName, LocalDate scheduledFor, String agenda, String notes) {}

  private UUID me() {
    return CurrentUser.require().membershipId();
  }

  private void requireManager() {
    if (!staff.manages(me())) throw ApiException.forbidden("Only people who manage the organisation can do that.");
  }

  // ---- Onboarding and offboarding ----------------------------------------------------------

  public Process start(UUID personId, String kind, @Nullable LocalDate startDate) {
    requireManager();
    if (!List.of("onboarding", "offboarding").contains(kind)) throw ApiException.badRequest("bad_kind", "Choose onboarding or offboarding.");
    if (!staff.activeMember(personId)) throw ApiException.badRequest("bad_person", "Choose someone in this workspace.");
    UUID id = UUID.randomUUID();
    LocalDate start = startDate == null ? LocalDate.now() : startDate;
    jdbc.sql("insert into lifecycle_processes (id, tenant_id, person_id, kind, start_date, created_by) values (?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), personId, kind, start, me()).update();
    UUID manager = staff.managerOf(personId);
    for (String spec : "onboarding".equals(kind) ? ONBOARDING : OFFBOARDING) {
      String[] parts = spec.split("\\|");
      UUID owner = "person".equals(parts[1]) ? personId : manager;
      jdbc.sql("insert into lifecycle_items (id, tenant_id, process_id, title, assignee_id, due_date) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), id, parts[0], owner, start.plusDays(7)).update();
      if (owner != null) notifications.notify(owner, NotificationType.LIFECYCLE_TASK, parts[0] + " (" + kind + " for " + staff.name(personId) + ")", null, "/operations/people", me());
    }
    audit.record("lifecycle." + kind + "_started", "membership", personId, java.util.Map.of("process", id.toString()));
    return process(id);
  }

  @Transactional(readOnly = true)
  public List<Process> processes() {
    UUID me = me();
    var ids = jdbc.sql("select id from lifecycle_processes p where (? or p.person_id = ? or exists (select 1 from lifecycle_items i where i.process_id = p.id and i.assignee_id = ?)) order by p.created_at desc limit 100")
        .params(staff.manages(me), me, me).query(UUID.class).list();
    return ids.stream().map(this::process).toList();
  }

  private Process process(UUID id) {
    var items = jdbc.sql("select i.id, i.title, i.assignee_id, u.name, i.due_date, i.done from lifecycle_items i left join memberships m on m.id = i.assignee_id left join users u on u.id = m.user_id where i.process_id = ? order by i.due_date, i.title")
        .param(id).query((rs, n) -> new Item(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4), rs.getObject(5, LocalDate.class), rs.getBoolean(6))).list();
    return jdbc.sql("select p.id, p.person_id, u.name, p.kind, p.start_date, p.status from lifecycle_processes p join memberships m on m.id = p.person_id join users u on u.id = m.user_id where p.id = ?").param(id)
        .query((rs, n) -> new Process(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getObject(5, LocalDate.class), rs.getString(6), items)).single();
  }

  public Process tick(UUID itemId, boolean done) {
    UUID me = me();
    var row = jdbc.sql("select process_id, assignee_id from lifecycle_items where id = ?").param(itemId)
        .query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).optional().orElseThrow(() -> ApiException.notFound("That step doesn't exist."));
    if (!me.equals(row[1]) && !staff.manages(me)) throw ApiException.forbidden("Only the person it's assigned to, or a manager, can tick this.");
    jdbc.sql("update lifecycle_items set done = ?, done_at = case when ? then now() end where id = ?").params(done, done, itemId).update();
    return settle(row[0]);
  }

  /** Adds a step to one person's checklist, which opens it again if it was finished. */
  public Process addItem(UUID processId, String title, @Nullable UUID assigneeId, @Nullable LocalDate dueDate) {
    requireManager();
    var p = jdbc.sql("select id from lifecycle_processes where id = ?").param(processId).query(UUID.class).optional().map(this::process).orElseThrow(() -> ApiException.notFound("That checklist doesn't exist."));
    if (title == null || title.isBlank() || title.strip().length() > 200) throw ApiException.badRequest("bad_step", "Give the step a title under 200 characters.");
    if (assigneeId != null && !staff.activeMember(assigneeId)) throw ApiException.badRequest("bad_person", "Choose someone in this workspace.");
    jdbc.sql("insert into lifecycle_items (id, tenant_id, process_id, title, assignee_id, due_date) values (?, ?, ?, ?, ?, ?)").params(UUID.randomUUID(), TenantContext.require(), processId, title.strip(), assigneeId, dueDate).update();
    if (assigneeId != null) notifications.notify(assigneeId, NotificationType.LIFECYCLE_TASK, title.strip() + " (" + p.kind() + " for " + p.personName() + ")", null, "/operations/people?tab=onboarding", me());
    return settle(processId);
  }

  public Process deleteItem(UUID itemId) {
    requireManager();
    UUID process = jdbc.sql("delete from lifecycle_items where id = ? returning process_id").param(itemId).query(UUID.class).optional().orElseThrow(() -> ApiException.notFound("That step doesn't exist."));
    return settle(process);
  }

  /** A checklist is done when it has no open steps. */
  private Process settle(UUID processId) {
    int open = jdbc.sql("select count(*) from lifecycle_items where process_id = ? and not done").param(processId).query(Integer.class).single();
    jdbc.sql("update lifecycle_processes set status = ? where id = ?").params(open == 0 ? "done" : "open", processId).update();
    return process(processId);
  }

  // ---- Leave -------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<LeaveType> leaveTypes() {
    if (!staff.isMember(me())) return List.of();
    return jdbc.sql("select id, name, days_per_year from leave_types order by lower(name)").query((rs, n) -> new LeaveType(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3))).list();
  }

  public List<LeaveType> addLeaveType(String name, int daysPerYear) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 60 || daysPerYear < 0 || daysPerYear > 366) throw ApiException.badRequest("bad_type", "Name the leave type and give days from 0 to 366.");
    try {
      jdbc.sql("insert into leave_types (id, tenant_id, name, days_per_year) values (?, ?, ?, ?)").params(UUID.randomUUID(), TenantContext.require(), name.strip(), daysPerYear).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("type_exists", "There is already a leave type with that name.");
    }
    return leaveTypes();
  }

  public List<LeaveType> updateLeaveType(UUID id, String name, int daysPerYear) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 60 || daysPerYear < 0 || daysPerYear > 366) throw ApiException.badRequest("bad_type", "Name the leave type and give days from 0 to 366.");
    try {
      if (jdbc.sql("update leave_types set name = ?, days_per_year = ? where id = ?").params(name.strip(), daysPerYear, id).update() == 0) throw ApiException.notFound("That leave type doesn't exist.");
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("type_exists", "There is already a leave type with that name.");
    }
    audit.record("leave_type.updated", "leave_type", id, java.util.Map.of("name", name.strip(), "daysPerYear", daysPerYear));
    return leaveTypes();
  }

  @Transactional(readOnly = true)
  public List<Balance> balances() {
    int year = LocalDate.now().getYear();
    return jdbc.sql("""
            select t.id, t.name, t.days_per_year, coalesce((select sum(l.days) from leave_requests l where l.person_id = ? and l.leave_type_id = t.id
                   and l.status = 'approved' and extract(year from l.from_date) = ?), 0) from leave_types t order by lower(t.name)""").params(me(), year)
        .query((rs, n) -> new Balance(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3), rs.getInt(4), rs.getInt(3) - rs.getInt(4))).list();
  }

  static int workingDays(LocalDate from, LocalDate to) {
    int n = 0;
    for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) if (d.getDayOfWeek() != DayOfWeek.SATURDAY && d.getDayOfWeek() != DayOfWeek.SUNDAY) n++;
    return n;
  }

  public Leave requestLeave(UUID typeId, LocalDate from, LocalDate to, @Nullable String reason) {
    UUID me = me();
    if (!staff.isMember(me)) throw ApiException.forbidden("Leave is for members of the workspace.");
    if (from == null || to == null || to.isBefore(from)) throw ApiException.badRequest("bad_dates", "Choose a start and an end, the end not before the start.");
    int days = workingDays(from, to);
    if (days < 1) throw ApiException.badRequest("no_working_days", "That range has no working days.");
    var type = jdbc.sql("select name, days_per_year from leave_types where id = ?").param(typeId).query((rs, n) -> new Object[] {rs.getString(1), rs.getInt(2)}).optional()
        .orElseThrow(() -> ApiException.notFound("That leave type doesn't exist."));
    int used = balances().stream().filter(b -> b.typeId().equals(typeId)).findFirst().map(Balance::used).orElse(0);
    if (used + days > (Integer) type[1]) throw ApiException.conflict("not_enough_leave", "You have " + Math.max(0, (Integer) type[1] - used) + " days left of " + type[0] + ".");
    UUID id = UUID.randomUUID();
    UUID approver = staff.managerOf(me);
    jdbc.sql("insert into leave_requests (id, tenant_id, person_id, leave_type_id, from_date, to_date, days, reason, approver_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), me, typeId, from, to, days, reason == null ? "" : reason.strip(), approver).update();
    if (approver != null) notifications.notify(approver, NotificationType.PEOPLE_DECISION, staff.name(me) + " asked for " + days + (days == 1 ? " day of " : " days of ") + type[0], null, "/operations/people?tab=leave", me);
    return leave(id);
  }

  private Leave leave(UUID id) {
    UUID me = me();
    return jdbc.sql("select l.id, l.person_id, u.name, t.name, l.from_date, l.to_date, l.days, l.reason, l.status, l.approver_id, l.leave_type_id, l.decision_note, au.name from leave_requests l left join memberships am on am.id = l.approver_id left join users au on au.id = am.user_id join leave_types t on t.id = l.leave_type_id join memberships m on m.id = l.person_id join users u on u.id = m.user_id where l.id = ?").param(id)
        .query((rs, n) -> {
          UUID approver = rs.getObject(10, UUID.class);
          UUID person = rs.getObject(2, UUID.class);
          boolean canDecide = !person.equals(me) && (me.equals(approver) || staff.manages(me)) && "pending".equals(rs.getString(9));
          return new Leave(rs.getObject(1, UUID.class), person, rs.getString(3), rs.getString(4), rs.getObject(5, LocalDate.class), rs.getObject(6, LocalDate.class), rs.getInt(7), rs.getString(8), rs.getString(9), canDecide,
              rs.getObject(11, UUID.class), rs.getString(12), rs.getString(13));
        }).optional().orElseThrow(() -> ApiException.notFound("That leave request doesn't exist."));
  }

  @Transactional(readOnly = true)
  public List<Leave> leaveRequests() {
    UUID me = me();
    return jdbc.sql("select id from leave_requests where person_id = ? or approver_id = ? or ? order by from_date desc limit 200").params(me, me, staff.manages(me)).query(UUID.class).list().stream().map(this::leave).toList();
  }

  public Leave decideLeave(UUID id, boolean approve, @Nullable String note) {
    String why = note == null ? "" : note.strip();
    if (why.length() > 1000) throw ApiException.badRequest("too_long", "Keep the note under 1,000 characters.");
    UUID me = me();
    var l = leave(id);
    if (l.personId().equals(me)) throw ApiException.forbidden("You can't decide your own leave.");
    if (!"pending".equals(l.status())) throw ApiException.conflict("already_decided", "This was already decided.");
    if (!l.canDecide()) throw ApiException.notFound("That leave request doesn't exist.");
    jdbc.sql("update leave_requests set status = ?, approver_id = ?, decided_at = now(), decision_note = ? where id = ?").params(approve ? "approved" : "rejected", me, why, id).update();
    audit.record(approve ? "leave.approved" : "leave.declined", "leave_request", id, java.util.Map.of("person", l.personId().toString(), "days", l.days()));
    notifications.notify(l.personId(), NotificationType.PEOPLE_DECISION, "Your leave was " + (approve ? "approved" : "declined") + " (" + l.from() + " to " + l.to() + ")", why.isEmpty() ? null : why, "/operations/people?tab=leave", me);
    return leave(id);
  }

  public Leave cancelLeave(UUID id) {
    var l = leave(id);
    if (!l.personId().equals(me())) throw ApiException.forbidden("You can cancel your own leave.");
    if ("cancelled".equals(l.status())) return l;
    jdbc.sql("update leave_requests set status = 'cancelled' where id = ?").param(id).update();
    return leave(id);
  }

  // ---- Reviews -----------------------------------------------------------------------------

  public Cycle startCycle(String name, LocalDate startsOn, LocalDate endsOn) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 80 || startsOn == null || endsOn == null || endsOn.isBefore(startsOn)) throw ApiException.badRequest("bad_cycle", "Name the cycle and give a start and an end.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into review_cycles (id, tenant_id, name, starts_on, ends_on) values (?, ?, ?, ?, ?)").params(id, TenantContext.require(), name.strip(), startsOn, endsOn).update();
    // everyone who has a manager is reviewed by that manager
    jdbc.sql("""
            insert into reviews (id, tenant_id, cycle_id, reviewee_id, reviewer_id)
            select gen_random_uuid(), ep.tenant_id, ?, ep.membership_id, ep.manager_membership_id from employee_profiles ep
            join memberships m on m.id = ep.membership_id where m.status = 'active' and ep.manager_membership_id is not null""").param(id).update();
    return new Cycle(id, name.strip(), startsOn, endsOn, "open");
  }

  /** Closes a cycle: what was submitted stays, and nothing more can be. */
  public List<Cycle> closeCycle(UUID id) {
    requireManager();
    if (jdbc.sql("update review_cycles set status = 'closed' where id = ? and status = 'open'").param(id).update() == 0) throw ApiException.notFound("That cycle doesn't exist or is already closed.");
    audit.record("review_cycle.closed", "review_cycle", id, java.util.Map.of());
    return cycles();
  }

  @Transactional(readOnly = true)
  public List<Cycle> cycles() {
    if (!staff.isMember(me())) return List.of();
    return jdbc.sql("select id, name, starts_on, ends_on, status from review_cycles order by starts_on desc")
        .query((rs, n) -> new Cycle(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, LocalDate.class), rs.getObject(4, LocalDate.class), rs.getString(5))).list();
  }

  @Transactional(readOnly = true)
  public List<Review> reviews() {
    UUID me = me();
    boolean all = staff.manages(me);
    return jdbc.sql("""
            select r.id, r.cycle_id, c.name, r.reviewee_id, ru.name, r.reviewer_id, vu.name, r.rating, r.notes, r.status
            from reviews r join review_cycles c on c.id = r.cycle_id join memberships rm on rm.id = r.reviewee_id join users ru on ru.id = rm.user_id
            join memberships vm on vm.id = r.reviewer_id join users vu on vu.id = vm.user_id
            where r.reviewer_id = ? or ? or (r.reviewee_id = ? and r.status = 'submitted') order by c.starts_on desc, ru.name""").params(me, all, me)
        .query((rs, n) -> new Review(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5), rs.getObject(6, UUID.class), rs.getString(7),
            rs.getObject(8, Integer.class), rs.getString(9), rs.getString(10))).list();
  }

  public List<Review> submitReview(UUID id, int rating, @Nullable String notes) {
    UUID me = me();
    var reviewer = jdbc.sql("select reviewer_id from reviews where id = ?").param(id).query(UUID.class).optional().orElseThrow(() -> ApiException.notFound("That review doesn't exist."));
    if (!reviewer.equals(me)) throw ApiException.notFound("That review doesn't exist.");
    boolean closed = jdbc.sql("select c.status = 'closed' from reviews r join review_cycles c on c.id = r.cycle_id where r.id = ?").param(id).query(Boolean.class).single();
    if (closed) throw ApiException.conflict("cycle_closed", "That review cycle is closed.");
    if (rating < 1 || rating > 5) throw ApiException.badRequest("bad_rating", "Rate from 1 to 5.");
    jdbc.sql("update reviews set rating = ?, notes = ?, status = 'submitted' where id = ?").params(rating, notes == null ? "" : notes.strip(), id).update();
    return reviews();
  }

  // ---- One-to-ones -------------------------------------------------------------------------

  public OneOnOne scheduleOneOnOne(UUID reportId, @Nullable LocalDate when, @Nullable String agenda) {
    UUID me = me();
    if (!me.equals(staff.managerOf(reportId))) throw ApiException.forbidden("You can set up one-to-ones with the people who report to you.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into one_on_ones (id, tenant_id, manager_id, report_id, scheduled_for, agenda) values (?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), me, reportId, when == null ? LocalDate.now() : when, agenda == null ? "" : agenda.strip()).update();
    return oneOnOne(id);
  }

  private OneOnOne oneOnOne(UUID id) {
    return jdbc.sql("select o.id, o.manager_id, mu.name, o.report_id, ru.name, o.scheduled_for, o.agenda, o.notes from one_on_ones o join memberships mm on mm.id = o.manager_id join users mu on mu.id = mm.user_id join memberships rm on rm.id = o.report_id join users ru on ru.id = rm.user_id where o.id = ? and (o.manager_id = ? or o.report_id = ?)")
        .params(id, me(), me()).query((rs, n) -> new OneOnOne(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5), rs.getObject(6, LocalDate.class), rs.getString(7), rs.getString(8)))
        .optional().orElseThrow(() -> ApiException.notFound("That one-to-one doesn't exist."));
  }

  @Transactional(readOnly = true)
  public List<OneOnOne> oneOnOnes() {
    UUID me = me();
    return jdbc.sql("select id from one_on_ones where manager_id = ? or report_id = ? order by scheduled_for desc limit 100").params(me, me).query(UUID.class).list().stream().map(this::oneOnOne).toList();
  }

  public OneOnOne updateOneOnOne(UUID id, @Nullable String agenda, @Nullable String notes) {
    oneOnOne(id); // only the two people can open it
    if (agenda != null) jdbc.sql("update one_on_ones set agenda = ? where id = ?").params(agenda.strip(), id).update();
    if (notes != null) jdbc.sql("update one_on_ones set notes = ? where id = ?").params(notes.strip(), id).update();
    return oneOnOne(id);
  }
}
