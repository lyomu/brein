package com.companybrain.operations;

import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Assets, licences, budgets and expense requests (ADR 0023). Money is whole cents in one currency per
 * workspace. Managers keep assets, licences and budgets; people see their own assets and licences. An
 * expense is decided by its budget's owner or a manager, never by the person who asked, and a request
 * that would overspend its budget needs a manager.
 */
@Service
@Transactional
public class Finance {
  private final JdbcClient jdbc;
  private final Staff staff;
  private final Notifications notifications;
  private final AuditLog audit;

  Finance(JdbcClient jdbc, Staff staff, Notifications notifications, AuditLog audit) {
    this.audit = audit;
    this.jdbc = jdbc;
    this.staff = staff;
    this.notifications = notifications;
  }

  public record Asset(UUID id, String name, String tag, String category, @Schema(allowableValues = {"in_use", "in_stock", "repair", "retired"}) String status,
      @Nullable UUID assignedTo, @Nullable String assignedName, @Nullable LocalDate purchasedOn, @Nullable Long costCents,
      @Nullable LocalDate warrantyUntil, String notes, @Nullable LocalDate nextMaintenance) {}

  public record Licence(UUID id, String name, String vendor, int seats, int seatsUsed, @Nullable LocalDate renewsOn, @Nullable Long costCents, boolean mine, String notes) {}

  public record SeatHolder(UUID personId, String name) {}

  public record Budget(UUID id, String name, @Nullable UUID departmentId, int year, long amountCents, UUID ownerId, String ownerName, long spentCents, long pendingCents, long remainingCents) {}

  public record Expense(UUID id, UUID requesterId, String requesterName, @Nullable UUID budgetId, @Nullable String budgetName, long amountCents, String category, String description,
      @Schema(allowableValues = {"pending", "approved", "rejected", "paid"}) String status, boolean overBudget, boolean canDecide, String decisionNote,
      LocalDate requestedOn, @Nullable String decidedByName) {}

  private UUID me() {
    return CurrentUser.require().membershipId();
  }

  private void requireManager() {
    if (!staff.manages(me())) throw ApiException.forbidden("Only people who manage the organisation can do that.");
  }

  // ---- Assets ------------------------------------------------------------------------------

  private static final String ASSETS = """
      select a.id, a.name, a.tag, a.category, a.status, a.assigned_to, u.name, a.purchased_on, a.cost_cents, a.warranty_until, a.notes,
             (select min(m.due_on) from asset_maintenance m where m.asset_id = a.id and m.done_on is null)
      from assets a left join memberships m on m.id = a.assigned_to left join users u on u.id = m.user_id where (? or a.assigned_to = ?)""";

  private static Asset assetRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Asset(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, UUID.class), rs.getString(7),
        rs.getObject(8, LocalDate.class), rs.getObject(9, Long.class), rs.getObject(10, LocalDate.class), rs.getString(11), rs.getObject(12, LocalDate.class));
  }

  @Transactional(readOnly = true)
  public List<Asset> assets() {
    UUID me = me();
    return jdbc.sql(ASSETS + " order by lower(a.name), a.tag").params(staff.manages(me), me).query((rs, n) -> assetRow(rs)).list();
  }

  /** One asset, for its holder or a manager. */
  @Transactional(readOnly = true)
  public Asset asset(UUID id) {
    UUID me = me();
    return jdbc.sql(ASSETS + " and a.id = ?").params(staff.manages(me), me, id).query((rs, n) -> assetRow(rs)).optional().orElseThrow(() -> ApiException.notFound("That asset doesn't exist."));
  }

  /** Writes one line of an asset's history. */
  void event(UUID assetId, String kind, String detail, @Nullable UUID personId) {
    jdbc.sql("insert into asset_events (id, tenant_id, asset_id, kind, detail, person_id, actor_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), assetId, kind, detail, personId, me()).update();
  }

  public Asset updateAsset(UUID id, String name, String tag, String category, @Nullable LocalDate purchasedOn, @Nullable Long costCents, @Nullable LocalDate warrantyUntil, @Nullable String notes) {
    requireManager();
    asset(id);
    if (name == null || name.isBlank() || name.strip().length() > 120 || tag == null || tag.isBlank() || tag.strip().length() > 40) throw ApiException.badRequest("bad_asset", "Give the asset a name and a tag.");
    if (category == null || category.isBlank() || category.strip().length() > 40) throw ApiException.badRequest("bad_category", "Give a category under 40 characters.");
    if (costCents != null && costCents < 0) throw ApiException.badRequest("bad_cost", "A cost can't be negative.");
    try {
      jdbc.sql("update assets set name = ?, tag = ?, category = ?, purchased_on = ?, cost_cents = ?, warranty_until = ?, notes = ? where id = ?")
          .params(name.strip(), tag.strip(), category.strip(), purchasedOn, costCents, warrantyUntil, notes(notes), id).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("tag_exists", "Another asset already has that tag.");
    }
    event(id, "edited", "", null);
    return asset(id);
  }

  private static String notes(@Nullable String v) {
    String s = v == null ? "" : v.strip();
    if (s.length() > 5000) throw ApiException.badRequest("too_long", "Keep the notes under 5,000 characters.");
    return s;
  }

  public List<Asset> addAsset(String name, String tag, @Nullable String category, @Nullable LocalDate purchasedOn, @Nullable Long costCents) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 120 || tag == null || tag.isBlank() || tag.strip().length() > 40) throw ApiException.badRequest("bad_asset", "Give the asset a name and a tag.");
    if (costCents != null && costCents < 0) throw ApiException.badRequest("bad_cost", "A cost can't be negative.");
    UUID id = UUID.randomUUID();
    try {
      jdbc.sql("insert into assets (id, tenant_id, name, tag, category, purchased_on, cost_cents) values (?, ?, ?, ?, ?, ?, ?)")
          .params(id, TenantContext.require(), name.strip(), tag.strip(), category == null || category.isBlank() ? "device" : category.strip(), purchasedOn, costCents).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("tag_exists", "Another asset already has that tag.");
    }
    event(id, "added", "", null);
    return assets();
  }

  public List<Asset> assignAsset(UUID id, @Nullable UUID personId, @Nullable String status) {
    requireManager();
    var before = asset(id);
    if (personId != null) {
      if (!staff.activeMember(personId)) throw ApiException.badRequest("bad_person", "Choose someone in this workspace.");
      jdbc.sql("update assets set assigned_to = ?, status = 'in_use' where id = ?").params(personId, id).update();
      if (before.assignedTo() != null && !before.assignedTo().equals(personId)) event(id, "returned", "", before.assignedTo());
      if (!personId.equals(before.assignedTo())) event(id, "assigned", "", personId);
      audit.record("asset.assigned", "asset", id, java.util.Map.of("person", personId.toString()));
    } else if (status != null) {
      if (!List.of("in_stock", "repair", "retired").contains(status)) throw ApiException.badRequest("bad_status", "Choose in stock, repair or retired.");
      jdbc.sql("update assets set status = ?, assigned_to = null where id = ?").params(status, id).update();
      if (before.assignedTo() != null) event(id, "returned", "", before.assignedTo());
      if (!before.status().equals(status)) event(id, "status", status, null);
      audit.record("asset." + status, "asset", id, java.util.Map.of("tag", before.tag()));
    }
    return assets();
  }

  // ---- Licences ----------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Licence> licences() {
    UUID me = me();
    boolean all = staff.manages(me);
    return jdbc.sql("""
            select l.id, l.name, l.vendor, l.seats, (select count(*) from licence_assignments a where a.licence_id = l.id), l.renews_on, l.cost_cents, l.notes,
                   exists (select 1 from licence_assignments a where a.licence_id = l.id and a.membership_id = ?)
            from licences l where ? or exists (select 1 from licence_assignments a where a.licence_id = l.id and a.membership_id = ?) order by lower(l.name)""").params(me, all, me)
        .query((rs, n) -> new Licence(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getInt(5), rs.getObject(6, LocalDate.class), all ? rs.getObject(7, Long.class) : null, rs.getBoolean(9), all ? rs.getString(8) : "")).list();
  }

  public List<Licence> addLicence(String name, @Nullable String vendor, int seats, @Nullable LocalDate renewsOn, @Nullable Long costCents) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 120 || seats < 1 || seats > 100000) throw ApiException.badRequest("bad_licence", "Name the licence and give its seats.");
    jdbc.sql("insert into licences (id, tenant_id, name, vendor, seats, renews_on, cost_cents) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), name.strip(), vendor == null ? "" : vendor.strip(), seats, renewsOn, costCents).update();
    return licences();
  }

  public List<Licence> updateLicence(UUID id, String name, @Nullable String vendor, int seats, @Nullable LocalDate renewsOn, @Nullable Long costCents, @Nullable String notes) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 120 || seats < 1 || seats > 100000) throw ApiException.badRequest("bad_licence", "Name the licence and give its seats.");
    if (vendor != null && vendor.strip().length() > 120) throw ApiException.badRequest("too_long", "Keep the vendor under 120 characters.");
    if (costCents != null && costCents < 0) throw ApiException.badRequest("bad_cost", "A cost can't be negative.");
    var l = licences().stream().filter(x -> x.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That licence doesn't exist."));
    if (seats < l.seatsUsed()) throw ApiException.conflict("seats_in_use", l.seatsUsed() + " seats are in use. Take some back first.");
    jdbc.sql("update licences set name = ?, vendor = ?, seats = ?, renews_on = ?, cost_cents = ?, notes = ? where id = ?")
        .params(name.strip(), vendor == null ? "" : vendor.strip(), seats, renewsOn, costCents, notes(notes), id).update();
    audit.record("licence.updated", "licence", id, java.util.Map.of("name", name.strip(), "seats", seats));
    return licences();
  }

  @Transactional(readOnly = true)
  public List<SeatHolder> seatHolders(UUID licenceId) {
    requireManager();
    return jdbc.sql("select m.id, u.name from licence_assignments a join memberships m on m.id = a.membership_id join users u on u.id = m.user_id where a.licence_id = ? order by lower(u.name)").param(licenceId)
        .query((rs, n) -> new SeatHolder(rs.getObject(1, UUID.class), rs.getString(2))).list();
  }

  public List<Licence> assignSeat(UUID licenceId, UUID personId) {
    requireManager();
    var l = licences().stream().filter(x -> x.id().equals(licenceId)).findFirst().orElseThrow(() -> ApiException.notFound("That licence doesn't exist."));
    if (!staff.activeMember(personId)) throw ApiException.badRequest("bad_person", "Choose someone in this workspace.");
    boolean has = jdbc.sql("select count(*) from licence_assignments where licence_id = ? and membership_id = ?").params(licenceId, personId).query(Integer.class).single() > 0;
    if (!has) {
      if (l.seatsUsed() >= l.seats()) throw ApiException.conflict("no_seats", "All " + l.seats() + " seats are in use.");
      jdbc.sql("insert into licence_assignments (tenant_id, licence_id, membership_id) values (?, ?, ?)").params(TenantContext.require(), licenceId, personId).update();
    }
    return licences();
  }

  public List<Licence> releaseSeat(UUID licenceId, UUID personId) {
    requireManager();
    jdbc.sql("delete from licence_assignments where licence_id = ? and membership_id = ?").params(licenceId, personId).update();
    return licences();
  }

  // ---- Budgets and expenses ----------------------------------------------------------------

  /** Budgets are visible to members (so people can pick one to charge); only managers change them. */
  @Transactional(readOnly = true)
  public List<Budget> budgets() {
    if (!staff.isMember(me())) return List.of();
    return jdbc.sql("""
            select b.id, b.name, b.department_id, b.year, b.amount_cents, b.owner_id, u.name,
                   coalesce((select sum(e.amount_cents) from expense_requests e where e.budget_id = b.id and e.status in ('approved', 'paid')), 0),
                   coalesce((select sum(e.amount_cents) from expense_requests e where e.budget_id = b.id and e.status = 'pending'), 0)
            from budgets b join memberships m on m.id = b.owner_id join users u on u.id = m.user_id order by b.year desc, lower(b.name)""")
        .query((rs, n) -> new Budget(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getInt(4), rs.getLong(5), rs.getObject(6, UUID.class), rs.getString(7), rs.getLong(8), rs.getLong(9), rs.getLong(5) - rs.getLong(8))).list();
  }

  public List<Budget> addBudget(String name, @Nullable UUID departmentId, int year, long amountCents, @Nullable UUID ownerId) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 120 || year < 2000 || year > 2200 || amountCents < 0) throw ApiException.badRequest("bad_budget", "Name the budget, a year and a non-negative amount.");
    UUID owner = ownerId == null ? me() : ownerId;
    if (!staff.activeMember(owner)) throw ApiException.badRequest("bad_owner", "Choose someone in this workspace.");
    jdbc.sql("insert into budgets (id, tenant_id, name, department_id, year, amount_cents, owner_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), name.strip(), departmentId, year, amountCents, owner).update();
    audit.record("budget.created", "budget", name.strip(), java.util.Map.of("year", year, "amountCents", amountCents));
    return budgets();
  }

  public List<Budget> updateBudget(UUID id, String name, @Nullable UUID departmentId, int year, long amountCents, UUID ownerId) {
    requireManager();
    if (name == null || name.isBlank() || name.strip().length() > 120 || year < 2000 || year > 2200 || amountCents < 0) throw ApiException.badRequest("bad_budget", "Name the budget, a year and a non-negative amount.");
    if (ownerId == null || !staff.activeMember(ownerId)) throw ApiException.badRequest("bad_owner", "Choose someone in this workspace.");
    var before = budget(id);
    jdbc.sql("update budgets set name = ?, department_id = ?, year = ?, amount_cents = ?, owner_id = ?, alerted_percent = 0 where id = ?").params(name.strip(), departmentId, year, amountCents, ownerId, id).update();
    audit.record("budget.updated", "budget", id, java.util.Map.of("fromCents", before.amountCents(), "amountCents", amountCents));
    alertOwner(id);
    return budgets();
  }

  private Budget budget(UUID id) {
    return budgets().stream().filter(b -> b.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That budget doesn't exist."));
  }

  /** Tells the owner once when 80% is spent and once when it is all spent. */
  private void alertOwner(UUID budgetId) {
    var b = budget(budgetId);
    int level = b.spentCents() == 0 ? 0 : b.spentCents() >= b.amountCents() ? 100 : b.spentCents() * 100 >= b.amountCents() * 80 ? 80 : 0;
    if (level == 0 || jdbc.sql("update budgets set alerted_percent = ? where id = ? and alerted_percent < ?").params(level, budgetId, level).update() == 0) return;
    String title = b.spentCents() > b.amountCents() ? b.name() + " is overspent" : level == 100 ? b.name() + " is fully spent" : b.name() + " is " + b.spentCents() * 100 / b.amountCents() + "% spent";
    notifications.notify(b.ownerId(), NotificationType.BUDGET_ALERT, title, money(b.spentCents()) + " of " + money(b.amountCents()) + " for " + b.year(), "/operations/finance", null);
  }

  /** Every expense as CSV, for the organisation's managers. */
  public String exportExpenses() {
    requireManager();
    audit.record("expenses.exported", "export", "expenses", java.util.Map.of());
    return com.companybrain.shared.Csv.of("Requested on,Requested by,Category,Description,Budget,Amount,Status,Decided by,Note\r\n", expenses(Integer.MAX_VALUE).stream()
        .map(e -> com.companybrain.shared.Csv.line(e.requestedOn(), e.requesterName(), e.category(), e.description(), e.budgetName(), com.companybrain.shared.Csv.money(e.amountCents()), e.status(), e.decidedByName(), e.decisionNote())).toList());
  }

  public Expense requestExpense(@Nullable UUID budgetId, long amountCents, String category, @Nullable String description) {
    UUID me = me();
    if (!staff.isMember(me)) throw ApiException.forbidden("Expense requests are for members of the workspace.");
    if (amountCents < 1 || category == null || category.isBlank() || category.strip().length() > 40) throw ApiException.badRequest("bad_expense", "Give an amount above zero and a category.");
    Budget budget = null;
    if (budgetId != null) budget = budgets().stream().filter(b -> b.id().equals(budgetId)).findFirst().orElseThrow(() -> ApiException.notFound("That budget doesn't exist."));
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into expense_requests (id, tenant_id, requester_id, budget_id, amount_cents, category, description) values (?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), me, budgetId, amountCents, category.strip(), description == null ? "" : description.strip()).update();
    if (budget != null) notifications.notify(budget.ownerId(), NotificationType.PEOPLE_DECISION, staff.name(me) + " asked to spend " + money(amountCents) + " on " + category.strip(), null, "/operations/finance", me);
    return expense(id);
  }

  private static String money(long cents) {
    return String.format("%d.%02d", cents / 100, cents % 100);
  }

  private Expense expense(UUID id) {
    UUID me = me();
    boolean manager = staff.manages(me);
    return jdbc.sql("""
            select e.id, e.requester_id, u.name, e.budget_id, b.name, e.amount_cents, e.category, e.description, e.status, e.decision_note, b.owner_id,
                   (b.id is not null and b.amount_cents - (select coalesce(sum(x.amount_cents), 0) from expense_requests x where x.budget_id = b.id and x.status in ('approved', 'paid')) < e.amount_cents),
                   e.created_at::date, du.name
            from expense_requests e join memberships m on m.id = e.requester_id join users u on u.id = m.user_id left join budgets b on b.id = e.budget_id
              left join memberships dm on dm.id = e.decided_by left join users du on du.id = dm.user_id where e.id = ?""").param(id)
        .query((rs, n) -> {
          UUID requester = rs.getObject(2, UUID.class);
          UUID owner = rs.getObject(11, UUID.class);
          boolean over = rs.getBoolean(12);
          boolean canDecide = "pending".equals(rs.getString(9)) && !requester.equals(me) && (manager || (me.equals(owner) && !over));
          return new Expense(rs.getObject(1, UUID.class), requester, rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5), rs.getLong(6), rs.getString(7), rs.getString(8), rs.getString(9), over, canDecide, rs.getString(10), rs.getObject(13, LocalDate.class), rs.getString(14));
        }).optional().orElseThrow(() -> ApiException.notFound("That expense doesn't exist."));
  }

  @Transactional(readOnly = true)
  public List<Expense> expenses() {
    return expenses(200);
  }

  private List<Expense> expenses(int limit) {
    UUID me = me();
    boolean manager = staff.manages(me);
    return jdbc.sql("select e.id from expense_requests e left join budgets b on b.id = e.budget_id where e.requester_id = ? or ? or b.owner_id = ? order by e.created_at desc limit ?").params(me, manager, me, limit)
        .query(UUID.class).list().stream().map(this::expense).toList();
  }

  /** One expense, for the person who asked, its budget's owner or a manager. */
  @Transactional(readOnly = true)
  public Expense visibleExpense(UUID id) {
    UUID me = me();
    var e = expense(id);
    if (e.requesterId().equals(me) || staff.manages(me) || (e.budgetId() != null && budget(e.budgetId()).ownerId().equals(me))) return e;
    throw ApiException.notFound("That expense doesn't exist.");
  }

  public Expense decideExpense(UUID id, boolean approve, @Nullable String note) {
    UUID me = me();
    var e = expense(id);
    if (e.requesterId().equals(me)) throw ApiException.forbidden("You can't decide your own expense.");
    if (!"pending".equals(e.status())) throw ApiException.conflict("already_decided", "This was already decided.");
    if (!e.canDecide()) {
      if (e.overBudget() && budgets().stream().anyMatch(b -> b.id().equals(e.budgetId()) && b.ownerId().equals(me))) {
        throw ApiException.forbidden("This would overspend the budget, so a manager has to decide it.");
      }
      throw ApiException.notFound("That expense doesn't exist.");
    }
    jdbc.sql("update expense_requests set status = ?, decided_by = ?, decided_at = now(), decision_note = ? where id = ?").params(approve ? "approved" : "rejected", me, note == null ? "" : note.strip(), id).update();
    audit.record(approve ? "expense.approved" : "expense.declined", "expense", id, java.util.Map.of("amountCents", e.amountCents(), "category", e.category()));
    notifications.notify(e.requesterId(), NotificationType.PEOPLE_DECISION, "Your expense was " + (approve ? "approved" : "declined") + ": " + e.category() + " " + money(e.amountCents()), note, "/operations/finance", me);
    if (approve && e.budgetId() != null) alertOwner(e.budgetId());
    return expense(id);
  }

  public Expense markPaid(UUID id) {
    requireManager();
    var e = expense(id);
    if (!"approved".equals(e.status())) throw ApiException.conflict("not_approved", "Only approved expenses can be marked paid.");
    jdbc.sql("update expense_requests set status = 'paid' where id = ?").param(id).update();
    audit.record("expense.paid", "expense", id, java.util.Map.of("amountCents", e.amountCents()));
    return expense(id);
  }
}
