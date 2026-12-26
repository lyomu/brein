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
      @Nullable LocalDate warrantyUntil, String notes, @Nullable LocalDate nextMaintenance, String make, String model, String serial, String location,
      @Schema(allowableValues = {"new", "good", "fair", "poor", "broken"}) String condition, String supplier, @Nullable UUID teamId, @Nullable String teamName,
      @Nullable UUID orderId, @Nullable Integer orderNumber) {}

  /** What a person types about an asset. Only name and category are needed; a blank tag gets the next one. */
  public record AssetFields(String name, @Nullable String tag, @Nullable String category, @Nullable String make, @Nullable String model, @Nullable String serial,
      @Nullable String location, @Nullable String condition, @Nullable String supplier, @Nullable LocalDate purchasedOn, @Nullable Long costCents,
      @Nullable LocalDate warrantyUntil, @Nullable String notes) {}

  /**
   * costCents is per seat when costPerSeat, for each billing period. yearlyCostCents is what it costs a year
   * (a one-off cost is counted once); both are only for managers.
   */
  public record Licence(UUID id, String name, String vendor, int seats, int seatsUsed, @Nullable LocalDate renewsOn, @Nullable Long costCents, boolean mine, String notes,
      @Schema(allowableValues = {"monthly", "yearly", "one_off"}) String billing, boolean costPerSeat, @Schema(allowableValues = {"renews", "expires"}) String renewal,
      @Nullable Long yearlyCostCents) {}

  /** What a person types about a licence. Blank billing or renewal keeps what it was (yearly and renews for a new one). */
  public record LicenceFields(String name, @Nullable String vendor, int seats, @Nullable LocalDate renewsOn, @Nullable Long costCents, @Nullable String notes,
      @Nullable String billing, @Nullable Boolean costPerSeat, @Nullable String renewal) {}

  public record SeatHolder(UUID personId, String name) {}

  /** Amounts are in the home currency. */
  public record Budget(UUID id, String name, @Nullable UUID departmentId, int year, long amountCents, UUID ownerId, String ownerName, long spentCents, long pendingCents, long remainingCents) {}

  /**
   * amountCents is what was spent, tax included, in currency; taxCents is the tax within it.
   * homeAmountCents is amountCents in the home currency at fxRate. waitingOn names who the next approval waits for.
   */
  public record Expense(UUID id, UUID requesterId, String requesterName, @Nullable UUID budgetId, @Nullable String budgetName, long amountCents, String category, String description,
      @Schema(allowableValues = {"pending", "approved", "rejected", "paid", "withdrawn"}) String status, boolean overBudget, boolean canDecide, String decisionNote,
      LocalDate requestedOn, @Nullable String decidedByName, String currency, BigDecimal fxRate, long taxCents, long homeAmountCents,
      @Schema(allowableValues = {"owner", "finance", "manager"}) @Nullable String waitingOn, @Nullable Instant paidAt, Instant requestedAt,
      @Nullable LocalDate spentOn, String merchant, String paymentReference, List<ExpenseLine> lines, boolean canEdit, boolean canResubmit) {}

  /** One thing on a claim: amountCents is what it cost, tax included; taxCents is the tax within it. */
  public record ExpenseLine(UUID id, String category, String description, long amountCents, long taxCents) {}

  public record ExpenseLineInput(String category, @Nullable String description, long amountCents, @Nullable Long taxCents) {}

  /**
   * A claim: when and where the money was spent, and what on, line by line. Without lines, amountCents,
   * category and taxCents make one line, as before claims had lines.
   */
  public record ExpenseInput(@Nullable UUID budgetId, @Nullable String currency, @Nullable LocalDate spentOn, @Nullable String merchant, @Nullable String description,
      @Nullable List<ExpenseLineInput> lines, @Nullable Long amountCents, @Nullable String category, @Nullable Long taxCents) {}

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

  static final String ASSETS = """
      select a.id, a.name, a.tag, a.category, a.status, a.assigned_to, u.name, a.purchased_on, a.cost_cents, a.warranty_until, a.notes,
             (select min(x.due_on) from asset_maintenance x where x.asset_id = a.id and x.done_on is null),
             a.make, a.model, a.serial, a.location, a.condition, a.supplier, a.team_id, t.name, a.order_id, a.order_number
      from assets a left join memberships m on m.id = a.assigned_to left join users u on u.id = m.user_id left join teams t on t.id = a.team_id
      where (? or a.assigned_to = ? or a.team_id in (select tm.team_id from team_members tm where tm.membership_id = ?))""";

  static Asset assetRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Asset(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, UUID.class), rs.getString(7),
        rs.getObject(8, LocalDate.class), rs.getObject(9, Long.class), rs.getObject(10, LocalDate.class), rs.getString(11), rs.getObject(12, LocalDate.class),
        rs.getString(13), rs.getString(14), rs.getString(15), rs.getString(16), rs.getString(17), rs.getString(18), rs.getObject(19, UUID.class), rs.getString(20),
        rs.getObject(21, UUID.class), rs.getObject(22, Integer.class));
  }

  static final List<String> CONDITIONS = List.of("new", "good", "fair", "poor", "broken");

  /** Assets the person holds, holds through a team, or all of them for a manager. */
  @Transactional(readOnly = true)
  public List<Asset> assets() {
    UUID me = me();
    return jdbc.sql(ASSETS + " order by lower(a.name), a.tag").params(staff.manages(me), me, me).query((rs, n) -> assetRow(rs)).list();
  }

  /** One asset, for its holder, a member of the team holding it, or a manager. */
  @Transactional(readOnly = true)
  public Asset asset(UUID id) {
    UUID me = me();
    return jdbc.sql(ASSETS + " and a.id = ?").params(staff.manages(me), me, me, id).query((rs, n) -> assetRow(rs)).optional().orElseThrow(() -> ApiException.notFound("That asset doesn't exist."));
  }

  /** Assets matching a condition, seen as a manager: callers check who may ask. */
  List<Asset> assetsWhere(String sql, Object... params) {
    var all = new java.util.ArrayList<Object>(List.of(true, me(), me()));
    all.addAll(List.of(params));
    return jdbc.sql(ASSETS + " and " + sql + " order by lower(a.name), a.tag").params(all).query((rs, n) -> assetRow(rs)).list();
  }

  /** Writes one line of an asset's history. */
  void event(UUID assetId, String kind, String detail, @Nullable UUID personId) {
    event(assetId, kind, detail, personId, null);
  }

  void event(UUID assetId, String kind, String detail, @Nullable UUID personId, @Nullable UUID teamId) {
    jdbc.sql("insert into asset_events (id, tenant_id, asset_id, kind, detail, person_id, team_id, actor_id) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), assetId, kind, detail.length() > 500 ? detail.substring(0, 500) : detail, personId, teamId, me()).update();
  }

  private static String text(@Nullable String v, int max, String what) {
    String s = v == null ? "" : v.strip();
    if (s.length() > max) throw ApiException.badRequest("too_long", "Keep the " + what + " under " + max + " characters.");
    return s;
  }

  /** The fields tidied and checked; the tag is left blank when none was given. */
  static AssetFields clean(AssetFields f) {
    if (f == null || f.name() == null || f.name().isBlank()) throw ApiException.badRequest("bad_asset", "Give the asset a name.");
    String category = text(f.category(), 40, "category");
    if (category.isEmpty()) throw ApiException.badRequest("bad_category", "Choose a category.");
    String condition = f.condition() == null || f.condition().isBlank() ? "good" : f.condition().strip().toLowerCase(java.util.Locale.ROOT);
    if (!CONDITIONS.contains(condition)) throw ApiException.badRequest("bad_condition", "Choose new, good, fair, poor or broken.");
    if (f.costCents() != null && f.costCents() < 0) throw ApiException.badRequest("bad_cost", "A cost can't be negative.");
    if (f.purchasedOn() != null && f.warrantyUntil() != null && f.warrantyUntil().isBefore(f.purchasedOn())) throw ApiException.badRequest("bad_warranty", "The warranty can't end before the asset was bought.");
    return new AssetFields(text(f.name(), 120, "name"), text(f.tag(), 40, "tag"), category, text(f.make(), 80, "make"), text(f.model(), 80, "model"), text(f.serial(), 80, "serial number"),
        text(f.location(), 120, "location"), condition, text(f.supplier(), 120, "supplier"), f.purchasedOn(), f.costCents(), f.warrantyUntil(), notes(f.notes()));
  }

  /** The next free tag: the prefix most tags use (AST- when there are none) and one more than its highest number. */
  @Transactional(readOnly = true)
  public String nextTag() {
    var tags = jdbc.sql("select tag from assets").query(String.class).list();
    var taken = new java.util.HashSet<String>();
    var count = new java.util.HashMap<String, Integer>();
    var highest = new java.util.HashMap<String, Long>();
    var width = new java.util.HashMap<String, Integer>();
    var pattern = java.util.regex.Pattern.compile("^(.*?)(\\d{1,12})$");
    for (String t : tags) {
      taken.add(t.toLowerCase(java.util.Locale.ROOT));
      var m = pattern.matcher(t);
      if (!m.matches()) continue;
      String prefix = m.group(1);
      count.merge(prefix, 1, Integer::sum);
      highest.merge(prefix, Long.parseLong(m.group(2)), Math::max);
      width.merge(prefix, m.group(2).length(), Math::max);
    }
    String prefix = count.entrySet().stream().max(java.util.Map.Entry.<String, Integer>comparingByValue().thenComparing(java.util.Map.Entry.comparingByKey(java.util.Comparator.reverseOrder())))
        .map(java.util.Map.Entry::getKey).orElse("AST-");
    long n = highest.getOrDefault(prefix, 0L) + 1;
    int w = width.getOrDefault(prefix, 4);
    String tag;
    do {
      tag = prefix + String.format("%0" + w + "d", n++);
    } while (taken.contains(tag.toLowerCase(java.util.Locale.ROOT)));
    return tag;
  }

  /** Adds an asset with cleaned fields, optionally from a purchase order; the caller checks who may. Returns its id. */
  UUID insertAsset(AssetFields f, @Nullable UUID orderId, @Nullable Integer orderNumber) {
    var c = clean(f);
    String tag = c.tag().isEmpty() ? nextTag() : c.tag();
    UUID id = UUID.randomUUID();
    try {
      jdbc.sql("""
              insert into assets (id, tenant_id, name, tag, category, make, model, serial, location, condition, supplier, purchased_on, cost_cents, warranty_until, notes, order_id, order_number)
              values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
          .params(id, TenantContext.require(), c.name(), tag, c.category(), c.make(), c.model(), c.serial(), c.location(), c.condition(), c.supplier(), c.purchasedOn(), c.costCents(),
              c.warrantyUntil(), c.notes(), orderId, orderNumber).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("tag_exists", "Another asset already has the tag " + tag + ".");
    }
    event(id, "added", orderNumber == null ? "" : "PO-" + orderNumber, null);
    audit.record("asset.added", "asset", id, java.util.Map.of("tag", tag));
    return id;
  }

  public Asset updateAsset(UUID id, AssetFields f) {
    requireManager();
    var before = asset(id);
    var c = clean(f);
    String tag = c.tag().isEmpty() ? before.tag() : c.tag();
    try {
      jdbc.sql("""
              update assets set name = ?, tag = ?, category = ?, make = ?, model = ?, serial = ?, location = ?, supplier = ?, purchased_on = ?, cost_cents = ?, warranty_until = ?, notes = ?
              where id = ?""")
          .params(c.name(), tag, c.category(), c.make(), c.model(), c.serial(), c.location(), c.supplier(), c.purchasedOn(), c.costCents(), c.warrantyUntil(), c.notes(), id).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("tag_exists", "Another asset already has that tag.");
    }
    // The condition has its own history line, so a change made in the edit form is kept the same way.
    if (f.condition() != null && !f.condition().isBlank() && !c.condition().equals(before.condition())) setCondition(id, c.condition(), null);
    event(id, "edited", "", null);
    audit.record("asset.edited", "asset", id, java.util.Map.of("tag", tag));
    return asset(id);
  }

  static String notes(@Nullable String v) {
    String s = v == null ? "" : v.strip();
    if (s.length() > 5000) throw ApiException.badRequest("too_long", "Keep the notes under 5,000 characters.");
    return s;
  }

  /** Adds an asset and, if asked, hands it to a person or a team straight away. */
  public List<Asset> addAsset(AssetFields f, @Nullable UUID personId, @Nullable UUID teamId) {
    requireManager();
    if (personId != null && teamId != null) throw ApiException.badRequest("bad_holder", "Give it to a person or a team, not both.");
    if (personId != null && !staff.activeMember(personId)) throw ApiException.badRequest("bad_person", "Choose someone in this workspace.");
    if (teamId != null && !teamExists(teamId)) throw ApiException.badRequest("bad_team", "Choose a team in this workspace.");
    UUID id = insertAsset(f, null, null);
    if (personId != null || teamId != null) assignAsset(id, personId, teamId, null);
    return assets();
  }

  private boolean teamExists(UUID teamId) {
    return jdbc.sql("select count(*) from teams where id = ?").param(teamId).query(Integer.class).single() > 0;
  }

  /** Gives the asset to a person or a team, or puts it in stock, in repair or retires it. */
  public List<Asset> assignAsset(UUID id, @Nullable UUID personId, @Nullable UUID teamId, @Nullable String status) {
    requireManager();
    var before = asset(id);
    if (personId != null && teamId != null) throw ApiException.badRequest("bad_holder", "Give it to a person or a team, not both.");
    if (personId != null) {
      if (!staff.activeMember(personId)) throw ApiException.badRequest("bad_person", "Choose someone in this workspace.");
      jdbc.sql("update assets set assigned_to = ?, team_id = null, status = 'in_use' where id = ?").params(personId, id).update();
      returned(before, personId, null);
      if (!personId.equals(before.assignedTo())) event(id, "assigned", "", personId);
      audit.record("asset.assigned", "asset", id, java.util.Map.of("person", personId.toString()));
    } else if (teamId != null) {
      if (!teamExists(teamId)) throw ApiException.badRequest("bad_team", "Choose a team in this workspace.");
      jdbc.sql("update assets set team_id = ?, assigned_to = null, status = 'in_use' where id = ?").params(teamId, id).update();
      returned(before, null, teamId);
      if (!teamId.equals(before.teamId())) event(id, "assigned", "", null, teamId);
      audit.record("asset.assigned", "asset", id, java.util.Map.of("team", teamId.toString()));
    } else if (status != null) {
      if (!List.of("in_stock", "repair", "retired").contains(status)) throw ApiException.badRequest("bad_status", "Choose in stock, repair or retired.");
      jdbc.sql("update assets set status = ?, assigned_to = null, team_id = null where id = ?").params(status, id).update();
      returned(before, null, null);
      if (!before.status().equals(status)) event(id, "status", status, null);
      audit.record("asset." + status, "asset", id, java.util.Map.of("tag", before.tag()));
    }
    return assets();
  }

  /** History lines for whoever held the asset before, unless they keep it. */
  private void returned(Asset before, @Nullable UUID personId, @Nullable UUID teamId) {
    if (before.assignedTo() != null && !before.assignedTo().equals(personId)) event(before.id(), "returned", "", before.assignedTo());
    if (before.teamId() != null && !before.teamId().equals(teamId)) event(before.id(), "returned", "", null, before.teamId());
  }

  /** Records what state the asset is in, with an optional note on why. */
  public Asset setCondition(UUID id, String condition, @Nullable String note) {
    requireManager();
    var before = asset(id);
    String to = condition == null ? "" : condition.strip().toLowerCase(java.util.Locale.ROOT);
    if (!CONDITIONS.contains(to)) throw ApiException.badRequest("bad_condition", "Choose new, good, fair, poor or broken.");
    String why = text(note, 400, "note");
    if (to.equals(before.condition()) && why.isEmpty()) return before;
    jdbc.sql("update assets set condition = ? where id = ?").params(to, id).update();
    event(id, "condition", why.isEmpty() ? to : to + "\n" + why, null);
    audit.record("asset.condition", "asset", id, java.util.Map.of("from", before.condition(), "to", to));
    return asset(id);
  }

  // ---- Licences ----------------------------------------------------------------------------

  private static final String LICENCES = """
      select l.id, l.name, l.vendor, l.seats, (select count(*) from licence_assignments a where a.licence_id = l.id), l.renews_on, l.cost_cents, l.notes,
             exists (select 1 from licence_assignments a where a.licence_id = l.id and a.membership_id = :me), l.billing, l.cost_per_seat, l.renewal
      from licences l where (:all or exists (select 1 from licence_assignments a where a.licence_id = l.id and a.membership_id = :me))""";

  /** What a licence costs a year: per seat times seats, twelve times a month; a one-off cost counts once. */
  static long yearlyCost(long costCents, int seats, String billing, boolean perSeat) {
    long base = perSeat ? costCents * seats : costCents;
    return "monthly".equals(billing) ? base * 12 : base;
  }

  private List<Licence> licencesWhere(String extra, java.util.Map<String, Object> params) {
    UUID me = me();
    boolean all = staff.manages(me);
    var q = jdbc.sql(LICENCES + extra + " order by lower(l.name)").param("me", me).param("all", all);
    for (var p : params.entrySet()) q = q.param(p.getKey(), p.getValue());
    return q.query((rs, n) -> {
      Long cost = rs.getObject(7, Long.class);
      int seats = rs.getInt(4);
      String billing = rs.getString(10);
      boolean perSeat = rs.getBoolean(11);
      return new Licence(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), seats, rs.getInt(5), rs.getObject(6, LocalDate.class), all ? cost : null, rs.getBoolean(9),
          all ? rs.getString(8) : "", billing, perSeat, rs.getString(12), all && cost != null ? yearlyCost(cost, seats, billing, perSeat) : null);
    }).list();
  }

  @Transactional(readOnly = true)
  public List<Licence> licences() {
    return licencesWhere("", java.util.Map.of());
  }

  /** One licence, for a manager or someone holding a seat. */
  @Transactional(readOnly = true)
  public Licence licence(UUID id) {
    return licencesWhere(" and l.id = :id", java.util.Map.of("id", id)).stream().findFirst().orElseThrow(() -> ApiException.notFound("That licence doesn't exist."));
  }

  /** The licences one person has a seat on; callers check who may ask. */
  List<Licence> licencesHeldBy(UUID person) {
    return licencesWhere(" and exists (select 1 from licence_assignments h where h.licence_id = l.id and h.membership_id = :person)", java.util.Map.of("person", person));
  }

  /** Writes one line of a licence's history. */
  void licenceEvent(UUID licenceId, String kind, String detail, @Nullable UUID personId) {
    jdbc.sql("insert into licence_events (id, tenant_id, licence_id, kind, detail, person_id, actor_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), licenceId, kind, detail.length() > 500 ? detail.substring(0, 500) : detail, personId, me()).update();
  }

  private record LicenceValues(String name, String vendor, int seats, @Nullable LocalDate renewsOn, @Nullable Long costCents, String notes, String billing, boolean costPerSeat, String renewal) {}

  private static LicenceValues checkLicence(LicenceFields f, @Nullable Licence before) {
    if (f == null || f.name() == null || f.name().isBlank() || f.seats() < 1 || f.seats() > 100000) throw ApiException.badRequest("bad_licence", "Name the licence and give its seats.");
    if (f.costCents() != null && f.costCents() < 0) throw ApiException.badRequest("bad_cost", "A cost can't be negative.");
    String billing = f.billing() == null || f.billing().isBlank() ? before == null ? "yearly" : before.billing() : f.billing().strip();
    if (!List.of("monthly", "yearly", "one_off").contains(billing)) throw ApiException.badRequest("bad_billing", "Choose monthly, yearly or one-off billing.");
    String renewal = f.renewal() == null || f.renewal().isBlank() ? before == null ? "renews" : before.renewal() : f.renewal().strip();
    if (!List.of("renews", "expires").contains(renewal)) throw ApiException.badRequest("bad_renewal", "Choose whether it renews or expires.");
    boolean perSeat = f.costPerSeat() == null ? before != null && before.costPerSeat() : f.costPerSeat();
    // Notes left out keep what was there, so an older client doesn't wipe them.
    String notes = f.notes() == null ? before == null ? "" : before.notes() : notes(f.notes());
    return new LicenceValues(text(f.name(), 120, "name"), text(f.vendor(), 120, "vendor"), f.seats(), f.renewsOn(), f.costCents(), notes, billing, perSeat, renewal);
  }

  public List<Licence> addLicence(LicenceFields f) {
    requireManager();
    var v = checkLicence(f, null);
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into licences (id, tenant_id, name, vendor, seats, renews_on, cost_cents, notes, billing, cost_per_seat, renewal) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), v.name(), v.vendor(), v.seats(), v.renewsOn(), v.costCents(), v.notes(), v.billing(), v.costPerSeat(), v.renewal()).update();
    licenceEvent(id, "added", v.seats() + " seats", null);
    audit.record("licence.added", "licence", id, java.util.Map.of("name", v.name(), "seats", v.seats()));
    return licences();
  }

  public List<Licence> updateLicence(UUID id, LicenceFields f) {
    requireManager();
    var l = licence(id);
    var v = checkLicence(f, l);
    if (v.seats() < l.seatsUsed()) throw ApiException.conflict("seats_in_use", l.seatsUsed() + " seats are in use. Take some back first.");
    jdbc.sql("update licences set name = ?, vendor = ?, seats = ?, renews_on = ?, cost_cents = ?, notes = ?, billing = ?, cost_per_seat = ?, renewal = ? where id = ?")
        .params(v.name(), v.vendor(), v.seats(), v.renewsOn(), v.costCents(), v.notes(), v.billing(), v.costPerSeat(), v.renewal(), id).update();
    var changed = new java.util.ArrayList<String>();
    if (!v.name().equals(l.name())) changed.add("name");
    if (!v.vendor().equals(l.vendor())) changed.add("vendor");
    if (v.seats() != l.seats()) changed.add("seats " + l.seats() + " to " + v.seats());
    if (!java.util.Objects.equals(v.renewsOn(), l.renewsOn())) changed.add("renewal date");
    if (!java.util.Objects.equals(v.costCents(), l.costCents()) || !v.billing().equals(l.billing()) || v.costPerSeat() != l.costPerSeat()) changed.add("cost");
    if (!v.renewal().equals(l.renewal())) changed.add(v.renewal().equals("expires") ? "now expires" : "now renews");
    if (!v.notes().equals(l.notes())) changed.add("notes");
    if (!changed.isEmpty()) licenceEvent(id, "edited", String.join(", ", changed), null);
    audit.record("licence.updated", "licence", id, java.util.Map.of("name", v.name(), "seats", v.seats()));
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
    var l = licence(licenceId);
    if (!staff.activeMember(personId)) throw ApiException.badRequest("bad_person", "Choose someone in this workspace.");
    boolean has = jdbc.sql("select count(*) from licence_assignments where licence_id = ? and membership_id = ?").params(licenceId, personId).query(Integer.class).single() > 0;
    if (!has) {
      if (l.seatsUsed() >= l.seats()) throw ApiException.conflict("no_seats", "All " + l.seats() + " seats are in use.");
      jdbc.sql("insert into licence_assignments (tenant_id, licence_id, membership_id) values (?, ?, ?)").params(TenantContext.require(), licenceId, personId).update();
      licenceEvent(licenceId, "seat_given", "", personId);
      audit.record("licence.seat_given", "licence", licenceId, java.util.Map.of("person", personId.toString()));
    }
    return licences();
  }

  public List<Licence> releaseSeat(UUID licenceId, UUID personId) {
    requireManager();
    if (jdbc.sql("delete from licence_assignments where licence_id = ? and membership_id = ?").params(licenceId, personId).update() > 0) {
      licenceEvent(licenceId, "seat_taken", "", personId);
      audit.record("licence.seat_taken", "licence", licenceId, java.util.Map.of("person", personId.toString()));
    }
    return licences();
  }

  /** Deletes a licence and its seats; the audit keeps its name. */
  public List<Licence> deleteLicence(UUID id) {
    requireManager();
    var l = licence(id);
    jdbc.sql("delete from licences where id = ?").param(id).update();
    audit.record("licence.deleted", "licence", id, java.util.Map.of("name", l.name(), "seats", l.seats(), "seatsUsed", l.seatsUsed()));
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

  /** A checked claim: its lines, their totals, and the category the claim shows (the lines' own, or Several). */
  private record Claim(List<ExpenseLineInput> lines, long amountCents, long taxCents, String category, @Nullable LocalDate spentOn, String merchant, String description) {}

  private static Claim claim(ExpenseInput in) {
    var lines = new java.util.ArrayList<ExpenseLineInput>();
    if (in.lines() == null || in.lines().isEmpty()) {
      if (in.amountCents() == null) throw ApiException.badRequest("bad_expense", "Give an amount above zero and a category.");
      lines.add(new ExpenseLineInput(in.category(), in.description(), in.amountCents(), in.taxCents()));
    } else {
      lines.addAll(in.lines());
    }
    if (lines.size() > 50) throw ApiException.badRequest("too_many_lines", "A claim holds up to 50 lines.");
    long amount = 0;
    long tax = 0;
    var clean = new java.util.ArrayList<ExpenseLineInput>();
    for (int i = 0; i < lines.size(); i++) {
      var l = lines.get(i);
      String where = lines.size() > 1 ? "Line " + (i + 1) + ": " : "";
      if (l.amountCents() < 1 || l.category() == null || l.category().isBlank() || l.category().strip().length() > 40) {
        throw ApiException.badRequest("bad_expense", where + "give an amount above zero and a category.");
      }
      long t = l.taxCents() == null ? 0 : l.taxCents();
      if (t < 0 || t > l.amountCents()) throw ApiException.badRequest("bad_tax", where + "the tax is part of the amount, so it can't be more than it.");
      String d = l.description() == null ? "" : l.description().strip();
      if (d.length() > 300) throw ApiException.badRequest("too_long", where + "keep the description under 300 characters.");
      amount += l.amountCents();
      tax += t;
      clean.add(new ExpenseLineInput(l.category().strip(), d, l.amountCents(), t));
    }
    if (in.spentOn() != null && in.spentOn().isAfter(LocalDate.now().plusDays(1))) throw ApiException.badRequest("bad_date", "The day it was spent can't be in the future.");
    String merchant = in.merchant() == null ? "" : in.merchant().strip();
    if (merchant.length() > 120) throw ApiException.badRequest("too_long", "Keep the merchant under 120 characters.");
    String description = in.description() == null ? "" : in.description().strip();
    if (description.length() > 1000) throw ApiException.badRequest("too_long", "Keep the description under 1,000 characters.");
    String category = clean.stream().map(ExpenseLineInput::category).distinct().count() == 1 ? clean.get(0).category() : "Several";
    return new Claim(clean, amount, tax, category, in.spentOn(), merchant, description);
  }

  private void writeLines(UUID expenseId, List<ExpenseLineInput> lines) {
    jdbc.sql("delete from expense_lines where expense_id = ?").param(expenseId).update();
    UUID tenant = TenantContext.require();
    for (int i = 0; i < lines.size(); i++) {
      var l = lines.get(i);
      jdbc.sql("insert into expense_lines (id, tenant_id, expense_id, category, description, amount_cents, tax_cents, position) values (?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, expenseId, l.category(), l.description(), l.amountCents(), l.taxCents(), i).update();
    }
  }

  public Expense requestExpense(ExpenseInput in) {
    UUID me = me();
    if (!staff.isMember(me)) throw ApiException.forbidden("Expense requests are for members of the workspace.");
    var c = claim(in);
    Budget budget = in.budgetId() == null ? null : budget(in.budgetId());
    var converted = fx.convert(in.currency(), c.amountCents(), LocalDate.now());
    boolean over = budget != null && budget.remainingCents() < converted.homeCents();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
        insert into expense_requests (id, tenant_id, requester_id, budget_id, amount_cents, category, description, currency, fx_rate, tax_cents, home_amount_cents, spent_on, merchant)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), me, in.budgetId(), c.amountCents(), c.category(), c.description(), converted.currency(), converted.rate(), c.taxCents(),
            converted.homeCents(), c.spentOn() == null ? LocalDate.now() : c.spentOn(), c.merchant()).update();
    writeLines(id, c.lines());
    chain.start(ApprovalChain.EXPENSE, id, converted.homeCents(), budget != null, over);
    tellNext(id, budget == null ? null : budget.ownerId(), staff.name(me) + " asked to spend " + money(c.amountCents()) + " " + converted.currency() + " on " + c.category());
    return expense(id);
  }

  /**
   * Changes a claim still waiting for a decision, or sends one that was declined or withdrawn again, by whoever
   * made it. Either way its approvals start afresh; earlier decisions stay in the audit log.
   */
  public Expense updateExpense(UUID id, ExpenseInput in, boolean resubmit) {
    UUID me = me();
    var e = expense(id);
    if (!e.requesterId().equals(me)) throw ApiException.forbidden("Only whoever made the claim can change it.");
    if (resubmit ? !e.canResubmit() : !e.canEdit()) {
      throw ApiException.conflict("bad_status", resubmit ? "Only a declined or withdrawn claim can be sent again." : "Only a claim waiting for a decision can change.");
    }
    var c = claim(in);
    Budget budget = in.budgetId() == null ? null : budget(in.budgetId());
    String code = in.currency() == null || in.currency().isBlank() ? e.currency() : in.currency().strip().toUpperCase(java.util.Locale.ROOT);
    BigDecimal rate = code.equals(e.currency()) && !resubmit ? e.fxRate() : fx.rateToHome(code, LocalDate.now());
    long home = BigDecimal.valueOf(c.amountCents()).multiply(rate).setScale(0, java.math.RoundingMode.HALF_UP).longValueExact();
    boolean over = budget != null && budget.remainingCents() < home;
    jdbc.sql("""
        update expense_requests set budget_id = ?, amount_cents = ?, category = ?, description = ?, currency = ?, fx_rate = ?, tax_cents = ?, home_amount_cents = ?, spent_on = ?,
               merchant = ?, status = 'pending', decided_by = null, decided_at = null, decision_note = '' where id = ?""")
        .params(in.budgetId(), c.amountCents(), c.category(), c.description(), code, rate, c.taxCents(), home, c.spentOn() == null ? e.spentOn() : c.spentOn(), c.merchant(), id).update();
    writeLines(id, c.lines());
    chain.restart(ApprovalChain.EXPENSE, id, home, budget != null, over);
    audit.record(resubmit ? "expense.resubmitted" : "expense.updated", "expense", id, java.util.Map.of("fromCents", e.amountCents(), "amountCents", c.amountCents()));
    tellNext(id, budget == null ? null : budget.ownerId(), staff.name(me) + (resubmit ? " sent again a claim for " : " changed a claim to ") + money(c.amountCents()) + " " + code + " on " + c.category());
    return expense(id);
  }

  /** Takes back a claim still waiting for a decision. It can be changed and sent again later. */
  public Expense withdrawExpense(UUID id) {
    UUID me = me();
    var e = expense(id);
    if (!e.requesterId().equals(me)) throw ApiException.forbidden("Only whoever made the claim can withdraw it.");
    if (!"pending".equals(e.status())) throw ApiException.conflict("bad_status", "Only a claim waiting for a decision can be withdrawn.");
    jdbc.sql("update expense_requests set status = 'withdrawn' where id = ?").param(id).update();
    chain.skipPending(ApprovalChain.EXPENSE, id);
    audit.record("expense.withdrawn", "expense", id, java.util.Map.of("amountCents", e.amountCents()));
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
             e.created_at, du.name, e.currency, e.fx_rate, e.tax_cents, e.home_amount_cents, e.paid_at, e.spent_on, e.merchant, e.payment_reference
      from expense_requests e join memberships m on m.id = e.requester_id join users u on u.id = m.user_id left join budgets b on b.id = e.budget_id
        left join memberships dm on dm.id = e.decided_by left join users du on du.id = dm.user_id where e.id = ?""";

  private Expense expense(UUID id) {
    UUID me = me();
    boolean manager = staff.manages(me);
    var lines = jdbc.sql("select id, category, description, amount_cents, tax_cents from expense_lines where expense_id = ? order by position, id").param(id)
        .query((rs, n) -> new ExpenseLine(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getLong(4), rs.getLong(5))).list();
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
              paid == null ? null : paid.toInstant(), created.toInstant(), rs.getObject(20, LocalDate.class), rs.getString(21), rs.getString(22), lines,
              "pending".equals(status) && requester.equals(me), List.of("rejected", "withdrawn").contains(status) && requester.equals(me));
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

  /** paidOn: today when left out; reference: the payment's reference, such as a bank transfer's. */
  public Expense markPaid(UUID id, @Nullable LocalDate paidOn, @Nullable String reference) {
    requireManager();
    var e = expense(id);
    if (!"approved".equals(e.status())) throw ApiException.conflict("not_approved", "Only approved expenses can be marked paid.");
    if (paidOn != null && paidOn.isAfter(LocalDate.now())) throw ApiException.badRequest("bad_date", "The payment date can't be in the future.");
    String ref = reference == null ? "" : reference.strip();
    if (ref.length() > 120) throw ApiException.badRequest("too_long", "Keep the reference under 120 characters.");
    jdbc.sql("update expense_requests set status = 'paid', paid_at = coalesce(cast(? as date)::timestamptz, now()), payment_reference = ? where id = ?").params(paidOn, ref, id).update();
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
