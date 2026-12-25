package com.companybrain.operations;

import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Assets, licences, budgets and expense requests (ADR 0023). Money is whole cents. An expense may be in
 * any currency; it is converted to the home currency when asked for ({@link FxRates}), and budgets are
 * counted in home amounts. Managers keep assets, licences and budgets; people see their own assets and
 * licences. An expense goes through its approval chain ({@link ApprovalChain}): by default its budget's
 * owner or a manager decides, never the person who asked, and a request that would overspend its budget
 * needs a manager.
 */
@Service
@Transactional
public class Finance {
  private final JdbcClient jdbc;
  private final Staff staff;
  private final Notifications notifications;
  private final AuditLog audit;
  private final FxRates fx;
  private final ApprovalChain chain;

  Finance(JdbcClient jdbc, Staff staff, Notifications notifications, AuditLog audit, FxRates fx, ApprovalChain chain) {
    this.audit = audit;
    this.fx = fx;
    this.chain = chain;
    this.jdbc = jdbc;
    this.staff = staff;
    this.notifications = notifications;
  }

  public record Asset(UUID id, String name, String tag, String category, @Schema(allowableValues = {"in_use", "in_stock", "repair", "retired"}) String status,
      @Nullable UUID assignedTo, @Nullable String assignedName, @Nullable LocalDate purchasedOn, @Nullable Long costCents,
      @Nullable LocalDate warrantyUntil, String notes, @Nullable LocalDate nextMaintenance) {}

  public record Licence(UUID id, String name, String vendor, int seats, int seatsUsed, @Nullable LocalDate renewsOn, @Nullable Long costCents, boolean mine, String notes) {}

  public record SeatHolder(UUID personId, String name) {}

  /** Amounts are in the home currency. */
  public record Budget(UUID id, String name, @Nullable UUID departmentId, int year, long amountCents, UUID ownerId, String ownerName, long spentCents, long pendingCents, long remainingCents) {}

  /**
   * amountCents is what was spent, tax included, in currency; taxCents is the tax within it.
   * homeAmountCents is amountCents in the home currency at fxRate. waitingOn names who the next approval waits for.
   */
  public record Expense(UUID id, UUID requesterId, String requesterName, @Nullable UUID budgetId, @Nullable String budgetName, long amountCents, String category, String description,
      @Schema(allowableValues = {"pending", "approved", "rejected", "paid"}) String status, boolean overBudget, boolean canDecide, String decisionNote,
      LocalDate requestedOn, @Nullable String decidedByName, String currency, BigDecimal fxRate, long taxCents, long homeAmountCents,
      @Schema(allowableValues = {"owner", "finance", "manager"}) @Nullable String waitingOn, @Nullable Instant paidAt, Instant requestedAt) {}

  public record ExpenseDetail(Expense expense, List<ApprovalChain.ApprovalStep> steps, @Nullable UUID budgetOwnerId) {}

  public record BudgetMonth(int month, long spentCents, long pendingCents) {}

  public record BudgetCategory(String category, long spentCents, int count) {}

  public record BudgetDetail(Budget budget, List<BudgetMonth> byMonth, List<BudgetCategory> byCategory, List<Expense> expenses) {}

  /** One paid expense for the accounting export; amounts in its own currency except homeAmountCents. */
  public record LedgerExpense(LocalDate paidOn, UUID id, String requesterName, @Nullable String budgetName, String category, String description, long amountCents, long taxCents,
      String currency, BigDecimal fxRate, long homeAmountCents) {}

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

  private static final String BUDGETS = """
      select b.id, b.name, b.department_id, b.year, b.amount_cents, b.owner_id, u.name,
             coalesce((select sum(e.home_amount_cents) from expense_requests e where e.budget_id = b.id and e.status in ('approved', 'paid')), 0),
             coalesce((select sum(e.home_amount_cents) from expense_requests e where e.budget_id = b.id and e.status = 'pending'), 0)
      from budgets b join memberships m on m.id = b.owner_id join users u on u.id = m.user_id\s""";

  private static Budget budgetRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Budget(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getInt(4), rs.getLong(5), rs.getObject(6, UUID.class), rs.getString(7), rs.getLong(8), rs.getLong(9), rs.getLong(5) - rs.getLong(8));
  }

  /** Budgets are visible to members (so people can pick one to charge); only managers change them. */
  @Transactional(readOnly = true)
  public List<Budget> budgets() {
    if (!staff.isMember(me())) return List.of();
    return jdbc.sql(BUDGETS + "order by b.year desc, lower(b.name)").query((rs, n) -> budgetRow(rs)).list();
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
    return jdbc.sql(BUDGETS + "where b.id = ?").param(id).query((rs, n) -> budgetRow(rs)).optional().orElseThrow(() -> ApiException.notFound("That budget doesn't exist."));
  }

  /** A budget with its spending by month and by category and its expenses, for its owner and the organisation's managers. */
  @Transactional(readOnly = true)
  public BudgetDetail budgetDetail(UUID id) {
    UUID me = me();
    var b = budget(id);
    if (!b.ownerId().equals(me) && !staff.manages(me) && !staff.financeManages(me)) throw ApiException.notFound("That budget doesn't exist.");
    var months = jdbc.sql("""
            select g.month, coalesce(sum(e.home_amount_cents) filter (where e.status in ('approved', 'paid')), 0)::bigint,
                   coalesce(sum(e.home_amount_cents) filter (where e.status = 'pending'), 0)::bigint
            from generate_series(1, 12) as g (month)
            left join expense_requests e on e.budget_id = ? and extract(month from e.created_at) = g.month and extract(year from e.created_at) = ?
            group by g.month order by g.month""").params(id, b.year())
        .query((rs, n) -> new BudgetMonth(rs.getInt(1), rs.getLong(2), rs.getLong(3))).list();
    var categories = jdbc.sql("""
            select category, sum(home_amount_cents)::bigint, count(*)::int from expense_requests where budget_id = ? and status in ('approved', 'paid')
            group by category order by 2 desc, 1""").param(id)
        .query((rs, n) -> new BudgetCategory(rs.getString(1), rs.getLong(2), rs.getInt(3))).list();
    var expenses = jdbc.sql("select id from expense_requests where budget_id = ? order by created_at desc limit 200").param(id).query(UUID.class).list().stream().map(this::expense).toList();
    return new BudgetDetail(b, months, categories, expenses);
  }

  /** Tells the owner once when 80% is spent and once when it is all spent. */
  private void alertOwner(UUID budgetId) {
    var b = budget(budgetId);
    int level = b.spentCents() == 0 ? 0 : b.spentCents() >= b.amountCents() ? 100 : b.spentCents() * 100 >= b.amountCents() * 80 ? 80 : 0;
    if (level == 0 || jdbc.sql("update budgets set alerted_percent = ? where id = ? and alerted_percent < ?").params(level, budgetId, level).update() == 0) return;
    String title = b.spentCents() > b.amountCents() ? b.name() + " is overspent" : level == 100 ? b.name() + " is fully spent" : b.name() + " is " + b.spentCents() * 100 / b.amountCents() + "% spent";
    notifications.notify(b.ownerId(), NotificationType.BUDGET_ALERT, title, money(b.spentCents()) + " of " + money(b.amountCents()) + " for " + b.year(), "/operations/finance/budgets/" + budgetId, null);
  }

  /** Every expense as CSV, for the organisation's managers. */
  public String exportExpenses() {
    requireManager();
    audit.record("expenses.exported", "export", "expenses", java.util.Map.of());
    String home = fx.homeCurrency();
    return com.companybrain.shared.Csv.of("Requested on,Requested by,Category,Description,Budget,Amount,Currency,Tax,Rate,Amount (" + home + "),Status,Decided by,Note\r\n", expenses(Integer.MAX_VALUE).stream()
        .map(e -> com.companybrain.shared.Csv.line(e.requestedOn(), e.requesterName(), e.category(), e.description(), e.budgetName(), com.companybrain.shared.Csv.money(e.amountCents()), e.currency(),
            com.companybrain.shared.Csv.money(e.taxCents()), e.fxRate().stripTrailingZeros().toPlainString(), com.companybrain.shared.Csv.money(e.homeAmountCents()), e.status(), e.decidedByName(), e.decisionNote())).toList());
  }

  public Expense requestExpense(@Nullable UUID budgetId, long amountCents, String category, @Nullable String description, @Nullable String currency, @Nullable Long taxCents) {
    UUID me = me();
    if (!staff.isMember(me)) throw ApiException.forbidden("Expense requests are for members of the workspace.");
    if (amountCents < 1 || category == null || category.isBlank() || category.strip().length() > 40) throw ApiException.badRequest("bad_expense", "Give an amount above zero and a category.");
    long tax = taxCents == null ? 0 : taxCents;
    if (tax < 0 || tax > amountCents) throw ApiException.badRequest("bad_tax", "The tax is part of the amount, so it can't be more than it.");
    Budget budget = budgetId == null ? null : budget(budgetId);
    var converted = fx.convert(currency, amountCents, LocalDate.now());
    boolean over = budget != null && budget.remainingCents() < converted.homeCents();
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into expense_requests (id, tenant_id, requester_id, budget_id, amount_cents, category, description, currency, fx_rate, tax_cents, home_amount_cents) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), me, budgetId, amountCents, category.strip(), description == null ? "" : description.strip(), converted.currency(), converted.rate(), tax, converted.homeCents()).update();
    chain.start(ApprovalChain.EXPENSE, id, converted.homeCents(), budget != null, over);
    tellNext(id, budget == null ? null : budget.ownerId(), staff.name(me) + " asked to spend " + money(amountCents) + " " + converted.currency() + " on " + category.strip());
    return expense(id);
  }

  /** Tells whoever the next approval waits for. */
  private void tellNext(UUID expenseId, @Nullable UUID owner, String title) {
    String next = ApprovalChain.waitingOn(chain.steps(ApprovalChain.EXPENSE, expenseId));
    if (next == null) return;
    var who = chain.peopleFor(next, owner).stream().filter(x -> !x.equals(me())).toList();
    notifications.notify(who, NotificationType.PEOPLE_DECISION, title, null, "/operations/finance/expenses/" + expenseId, me());
  }

  private static String money(long cents) {
    return String.format("%d.%02d", cents / 100, cents % 100);
  }

  private static final String EXPENSE = """
      select e.id, e.requester_id, u.name, e.budget_id, b.name, e.amount_cents, e.category, e.description, e.status, e.decision_note, b.owner_id,
             (b.id is not null and b.amount_cents - (select coalesce(sum(x.home_amount_cents), 0) from expense_requests x where x.budget_id = b.id and x.status in ('approved', 'paid')) < e.home_amount_cents),
             e.created_at, du.name, e.currency, e.fx_rate, e.tax_cents, e.home_amount_cents, e.paid_at
      from expense_requests e join memberships m on m.id = e.requester_id join users u on u.id = m.user_id left join budgets b on b.id = e.budget_id
        left join memberships dm on dm.id = e.decided_by left join users du on du.id = dm.user_id where e.id = ?""";

  private Expense expense(UUID id) {
    UUID me = me();
    boolean manager = staff.manages(me);
    return jdbc.sql(EXPENSE).param(id)
        .query((rs, n) -> {
          UUID expenseId = rs.getObject(1, UUID.class);
          UUID requester = rs.getObject(2, UUID.class);
          UUID owner = rs.getObject(11, UUID.class);
          boolean over = rs.getBoolean(12);
          String status = rs.getString(9);
          var steps = "pending".equals(status) ? chain.steps(ApprovalChain.EXPENSE, expenseId) : List.<ApprovalChain.ApprovalStep>of();
          String next = ApprovalChain.waitingOn(steps);
          // An owner who isn't a manager can't approve spending past their budget: a manager has to.
          boolean blockedOwner = over && "owner".equals(next) && !manager;
          boolean canDecide = "pending".equals(status) && !blockedOwner && chain.canDecide(ApprovalChain.EXPENSE, steps, requester, owner);
          var created = rs.getObject(13, OffsetDateTime.class);
          var paid = rs.getObject(19, OffsetDateTime.class);
          return new Expense(expenseId, requester, rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5), rs.getLong(6), rs.getString(7), rs.getString(8), status, over, canDecide,
              rs.getString(10), created.toLocalDate(), rs.getString(14), rs.getString(15), rs.getBigDecimal(16), rs.getLong(17), rs.getLong(18), next,
              paid == null ? null : paid.toInstant(), created.toInstant());
        }).optional().orElseThrow(() -> ApiException.notFound("That expense doesn't exist."));
  }

  @Transactional(readOnly = true)
  public List<Expense> expenses() {
    return expenses(200);
  }

  /** Expenses the person asked for, owns the budget of, may decide as finance, or all of them for a manager. */
  private List<Expense> expenses(int limit) {
    UUID me = me();
    return jdbc.sql("""
            select e.id from expense_requests e left join budgets b on b.id = e.budget_id
            where e.requester_id = :me or :manager or b.owner_id = :me
               or (:finance and exists (select 1 from approval_steps s where s.subject_type = 'expense' and s.subject_id = e.id and s.approver = 'finance'))
            order by e.created_at desc limit :lim""")
        .param("me", me).param("manager", staff.manages(me)).param("finance", staff.financeManages(me)).param("lim", limit)
        .query(UUID.class).list().stream().map(this::expense).toList();
  }

  /** One expense, for the person who asked, its budget's owner, a manager, or finance when a step is theirs. */
  @Transactional(readOnly = true)
  public Expense visibleExpense(UUID id) {
    UUID me = me();
    var e = expense(id);
    if (e.requesterId().equals(me) || staff.manages(me) || (e.budgetId() != null && budget(e.budgetId()).ownerId().equals(me))) return e;
    if (staff.financeManages(me) && chain.steps(ApprovalChain.EXPENSE, id).stream().anyMatch(s -> "finance".equals(s.approver()))) return e;
    throw ApiException.notFound("That expense doesn't exist.");
  }

  /** One expense with its approval steps. */
  @Transactional(readOnly = true)
  public ExpenseDetail expenseDetail(UUID id) {
    var e = visibleExpense(id);
    return new ExpenseDetail(e, chain.steps(ApprovalChain.EXPENSE, id), e.budgetId() == null ? null : budget(e.budgetId()).ownerId());
  }

  public Expense decideExpense(UUID id, boolean approve, @Nullable String note) {
    UUID me = me();
    var e = expense(id);
    if (e.requesterId().equals(me)) throw ApiException.forbidden("You can't decide your own expense.");
    if (!"pending".equals(e.status())) throw ApiException.conflict("already_decided", "This was already decided.");
    UUID owner = e.budgetId() == null ? null : budget(e.budgetId()).ownerId();
    if (!e.canDecide()) {
      if (e.overBudget() && me.equals(owner) && "owner".equals(e.waitingOn())) throw ApiException.forbidden("This would overspend the budget, so a manager has to decide it.");
      boolean sees = staff.manages(me) || me.equals(owner) || staff.financeManages(me);
      if (!sees) throw ApiException.notFound("That expense doesn't exist.");
    }
    var outcome = chain.decide(ApprovalChain.EXPENSE, id, e.requesterId(), owner, approve, note);
    String why = note == null ? "" : note.strip();
    if (outcome == ApprovalChain.Outcome.PENDING) {
      audit.record("expense.step_approved", "expense", id, java.util.Map.of("amountCents", e.amountCents(), "category", e.category()));
      tellNext(id, owner, e.requesterName() + " asked to spend " + money(e.amountCents()) + " " + e.currency() + " on " + e.category() + " (next approval)");
      return expense(id);
    }
    boolean approved = outcome == ApprovalChain.Outcome.APPROVED;
    jdbc.sql("update expense_requests set status = ?, decided_by = ?, decided_at = now(), decision_note = ? where id = ?").params(approved ? "approved" : "rejected", me, why, id).update();
    audit.record(approved ? "expense.approved" : "expense.declined", "expense", id, java.util.Map.of("amountCents", e.amountCents(), "category", e.category()));
    notifications.notify(e.requesterId(), NotificationType.PEOPLE_DECISION, "Your expense was " + (approved ? "approved" : "declined") + ": " + e.category() + " " + money(e.amountCents()) + " " + e.currency(),
        note, "/operations/finance/expenses/" + id, me);
    if (approved && e.budgetId() != null) alertOwner(e.budgetId());
    return expense(id);
  }

  public Expense markPaid(UUID id) {
    requireManager();
    var e = expense(id);
    if (!"approved".equals(e.status())) throw ApiException.conflict("not_approved", "Only approved expenses can be marked paid.");
    jdbc.sql("update expense_requests set status = 'paid', paid_at = now() where id = ?").param(id).update();
    audit.record("expense.paid", "expense", id, java.util.Map.of("amountCents", e.amountCents()));
    return expense(id);
  }

  /** Paid expenses between two days, for the accounting export. Finance or the organisation's managers only. */
  @Transactional(readOnly = true)
  public List<LedgerExpense> paidForLedger(LocalDate from, LocalDate to) {
    UUID me = me();
    if (!staff.financeManages(me) && !staff.manages(me)) throw ApiException.forbidden("Only finance can export the ledger.");
    return jdbc.sql("""
            select coalesce(e.paid_at, e.decided_at, e.created_at)::date, e.id, u.name, b.name, e.category, e.description, e.amount_cents, e.tax_cents, e.currency, e.fx_rate, e.home_amount_cents
            from expense_requests e join memberships m on m.id = e.requester_id join users u on u.id = m.user_id left join budgets b on b.id = e.budget_id
            where e.status = 'paid' and coalesce(e.paid_at, e.decided_at, e.created_at)::date between ? and ? order by 1, e.created_at""").params(from, to)
        .query((rs, n) -> new LedgerExpense(rs.getObject(1, LocalDate.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
            rs.getLong(7), rs.getLong(8), rs.getString(9), rs.getBigDecimal(10), rs.getLong(11))).list();
  }
}
