package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.operations.ApprovalChain;
import com.companybrain.operations.AssetDesk;
import com.companybrain.operations.Finance;
import com.companybrain.operations.FxRates;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Vendors, cost centres, purchase orders and invoices (ADR 0034). Money is whole cents. An order or invoice
 * may be in any currency: amountCents is the net amount, tax is added at a rate, and the total is kept in
 * the home currency at the day's rate ({@link FxRates}). Anyone who is a member can ask for a purchase
 * order; it goes through its approval chain ({@link ApprovalChain}): by default the cost centre's owner or
 * finance decides, never the person who asked. Invoices belong to finance: an invoice tied to an order is
 * in the order's currency and can only be approved when the order is approved and the invoices together
 * don't exceed it.
 */
@Service
@Transactional
public class Procurement {
  private final JdbcClient jdbc;
  private final Access access;
  private final Notifications notifications;
  private final AuditLog audit;
  private final FxRates fx;
  private final ApprovalChain chain;
  private final AssetDesk assets;

  Procurement(JdbcClient jdbc, Access access, Notifications notifications, AuditLog audit, FxRates fx, ApprovalChain chain, AssetDesk assets) {
    this.assets = assets;
    this.fx = fx;
    this.chain = chain;
    this.jdbc = jdbc;
    this.access = access;
    this.notifications = notifications;
    this.audit = audit;
  }

  public record CostCentre(UUID id, String code, String name, UUID ownerId, String ownerName, boolean active, @Nullable UUID departmentId, @Nullable String departmentName,
      @Nullable Long yearlyBudgetCents) {}

  public record Vendor(UUID id, String name, String contactEmail, @Schema(allowableValues = {"active", "blocked"}) String status, String notes) {}

  /** amountCents is net in currency; taxCents is added on top; homeAmountCents is net plus tax in the home currency. */
  public record PurchaseOrder(UUID id, int number, UUID vendorId, String vendorName, UUID costCentreId, String costCentreName, String description, long amountCents,
      @Schema(allowableValues = {"submitted", "approved", "rejected", "received", "closed"}) String status, UUID requestedBy, String requesterName, String decisionNote,
      long invoicedCents, boolean canDecide, LocalDate requestedOn, @Nullable String decidedByName, String currency, BigDecimal fxRate, int taxRateBp, long taxCents,
      long homeAmountCents, @Schema(allowableValues = {"owner", "finance", "manager"}) @Nullable String waitingOn, UUID costCentreOwnerId) {}

  /** amountCents is net in currency; taxCents is added on top; homeAmountCents is net plus tax in the home currency. */
  public record Invoice(UUID id, UUID vendorId, String vendorName, @Nullable UUID poId, @Nullable Integer poNumber, String number, long amountCents, @Nullable LocalDate dueOn,
      @Schema(allowableValues = {"received", "approved", "paid", "disputed"}) String status, boolean overOrder,
      String note, LocalDate receivedOn, @Nullable LocalDate paidOn, String currency, BigDecimal fxRate, int taxRateBp, long taxCents, long homeAmountCents) {}

  /** Tax on a net amount at a rate in basis points (2000 is 20%), rounded half up. */
  static long tax(long netCents, int rateBp) {
    if (rateBp < 0 || rateBp > 10000) throw ApiException.badRequest("bad_tax", "Give a tax rate from 0 to 100%.");
    return BigDecimal.valueOf(netCents).multiply(BigDecimal.valueOf(rateBp)).divide(BigDecimal.valueOf(10000), 0, RoundingMode.HALF_UP).longValueExact();
  }

  private boolean finance(UUID me) {
    return access.has(me, Permissions.FINANCE_MANAGE);
  }

  // ---- Cost centres and vendors ---------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<CostCentre> costCentres() {
    UUID me = access.member();
    boolean all = finance(me);
    return jdbc.sql("""
            select c.id, c.code, c.name, c.owner_id, u.name, c.active, c.department_id, d.name, c.yearly_budget_cents
            from cost_centres c join memberships m on m.id = c.owner_id join users u on u.id = m.user_id left join departments d on d.id = c.department_id order by c.code""")
        .query((rs, n) -> {
          UUID owner = rs.getObject(4, UUID.class);
          return new CostCentre(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), owner, rs.getString(5), rs.getBoolean(6), rs.getObject(7, UUID.class), rs.getString(8),
              all || owner.equals(me) ? rs.getObject(9, Long.class) : null);
        }).list();
  }

  public List<CostCentre> updateCostCentre(UUID id, String code, String name, UUID ownerId, boolean active, @Nullable UUID departmentId, @Nullable Long yearlyBudgetCents) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    String cleanCode = Text.required(code, 20, "bad_cost_centre", "Give the cost centre a short code and a name.");
    String cleanName = Text.required(name, 120, "bad_cost_centre", "Give the cost centre a short code and a name.");
    if (ownerId == null || !access.activeMember(ownerId)) throw ApiException.badRequest("bad_owner", "Choose someone in this workspace as the owner.");
    requireCentreExtras(departmentId, yearlyBudgetCents);
    try {
      if (jdbc.sql("update cost_centres set code = ?, name = ?, owner_id = ?, active = ?, department_id = ?, yearly_budget_cents = ? where id = ?")
          .params(cleanCode, cleanName, ownerId, active, departmentId, yearlyBudgetCents, id).update() == 0) throw ApiException.notFound("That cost centre doesn't exist.");
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("code_exists", "Another cost centre already uses that code.");
    }
    audit.record("cost_centre.updated", "cost_centre", id, Map.of("code", cleanCode, "active", active));
    return costCentres();
  }

  private void requireCentreExtras(@Nullable UUID departmentId, @Nullable Long yearlyBudgetCents) {
    if (yearlyBudgetCents != null && yearlyBudgetCents < 0) throw ApiException.badRequest("bad_budget", "A budget can't be negative.");
    if (departmentId != null && jdbc.sql("select count(*) from departments where id = ?").param(departmentId).query(Integer.class).single() == 0) throw ApiException.badRequest("bad_department", "Choose a department from the list.");
  }

  public List<CostCentre> addCostCentre(String code, String name, UUID ownerId, @Nullable UUID departmentId, @Nullable Long yearlyBudgetCents) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    if (code == null || code.isBlank() || code.strip().length() > 20 || name == null || name.isBlank() || name.strip().length() > 120) {
      throw ApiException.badRequest("bad_cost_centre", "Give the cost centre a short code and a name.");
    }
    if (ownerId == null || !access.activeMember(ownerId)) throw ApiException.badRequest("bad_owner", "Choose someone in this workspace as the owner.");
    requireCentreExtras(departmentId, yearlyBudgetCents);
    try {
      jdbc.sql("insert into cost_centres (id, tenant_id, code, name, owner_id, department_id, yearly_budget_cents) values (?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), code.strip(), name.strip(), ownerId, departmentId, yearlyBudgetCents).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("code_exists", "Another cost centre already uses that code.");
    }
    audit.record("cost_centre.created", "cost_centre", code.strip(), Map.of("name", name.strip()));
    return costCentres();
  }

  @Transactional(readOnly = true)
  public List<Vendor> vendors() {
    access.member();
    return jdbc.sql("select id, name, contact_email, status, notes from vendors order by lower(name)")
        .query((rs, n) -> new Vendor(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5))).list();
  }

  public List<Vendor> addVendor(String name, @Nullable String contactEmail, @Nullable String notes) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    if (name == null || name.isBlank() || name.strip().length() > 120) throw ApiException.badRequest("bad_vendor", "Give the vendor a name.");
    try {
      jdbc.sql("insert into vendors (id, tenant_id, name, contact_email, notes) values (?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), name.strip(), contactEmail == null ? "" : contactEmail.strip(), notes == null ? "" : notes.strip()).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("vendor_exists", "That vendor is already listed.");
    }
    audit.record("vendor.created", "vendor", name.strip(), Map.of());
    return vendors();
  }

  public List<Vendor> updateVendor(UUID id, String name, @Nullable String contactEmail, @Nullable String notes) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    try {
      if (jdbc.sql("update vendors set name = ?, contact_email = ?, notes = ? where id = ?")
          .params(Text.required(name, 120, "bad_vendor", "Give the vendor a name."), Text.email(contactEmail), Text.optional(notes, 5000, "Keep the notes under 5,000 characters."), id).update() == 0) {
        throw ApiException.notFound("That vendor doesn't exist.");
      }
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("vendor_exists", "That vendor is already listed.");
    }
    audit.record("vendor.updated", "vendor", id, Map.of("name", name.strip()));
    return vendors();
  }

  public List<Vendor> setVendorStatus(UUID id, String status) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    if (!List.of("active", "blocked").contains(status)) throw ApiException.badRequest("bad_status", "Choose active or blocked.");
    if (jdbc.sql("update vendors set status = ? where id = ?").params(status, id).update() == 0) throw ApiException.notFound("That vendor doesn't exist.");
    audit.record("vendor." + status, "vendor", id, Map.of());
    return vendors();
  }

  // ---- Purchase orders ---------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<PurchaseOrder> orders() {
    UUID me = access.member();
    boolean all = finance(me);
    return jdbc.sql("""
            select p.id, p.number, p.vendor_id, v.name, p.cost_centre_id, c.name, p.description, p.amount_cents, p.status, p.requested_by, ru.name, p.decision_note,
                   coalesce((select sum(i.amount_cents) from invoices i where i.po_id = p.id), 0), c.owner_id, p.created_at::date, du.name,
                   p.currency, p.fx_rate, p.tax_rate_bp, p.tax_cents, p.home_amount_cents
            from purchase_orders p join vendors v on v.id = p.vendor_id join cost_centres c on c.id = p.cost_centre_id
              join memberships rm on rm.id = p.requested_by join users ru on ru.id = rm.user_id
              left join memberships dm on dm.id = p.decided_by left join users du on du.id = dm.user_id
            where :all or p.requested_by = :me or c.owner_id = :me
               or (:manager and exists (select 1 from approval_steps s where s.subject_type = 'order' and s.subject_id = p.id and s.approver = 'manager'))
            order by p.number desc""").param("all", all).param("me", me).param("manager", access.has(me, Permissions.ORG_MANAGE))
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          UUID requester = rs.getObject(10, UUID.class);
          UUID owner = rs.getObject(14, UUID.class);
          String status = rs.getString(9);
          var steps = "submitted".equals(status) ? chain.steps(ApprovalChain.ORDER, id) : List.<ApprovalChain.ApprovalStep>of();
          boolean canDecide = "submitted".equals(status) && chain.canDecide(ApprovalChain.ORDER, steps, requester, owner);
          String next = steps.stream().filter(x -> "pending".equals(x.status())).findFirst().map(ApprovalChain.ApprovalStep::approver).orElse(null);
          return new PurchaseOrder(id, rs.getInt(2), rs.getObject(3, UUID.class), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6), rs.getString(7),
              rs.getLong(8), status, requester, rs.getString(11), rs.getString(12), rs.getLong(13), canDecide,
              rs.getObject(15, LocalDate.class), rs.getString(16), rs.getString(17), rs.getBigDecimal(18), rs.getInt(19), rs.getLong(20), rs.getLong(21), next, owner);
        }).list();
  }

  public PurchaseOrder requestOrder(UUID vendorId, UUID costCentreId, String description, long amountCents, @Nullable String currency, @Nullable Integer taxRateBp) {
    UUID me = access.member();
    if (description == null || description.isBlank() || description.strip().length() > 500 || amountCents <= 0) throw ApiException.badRequest("bad_order", "Say what you need and how much it costs.");
    int rate = taxRateBp == null ? 0 : taxRateBp;
    long taxCents = tax(amountCents, rate);
    var converted = fx.convert(currency, amountCents + taxCents, LocalDate.now());
    var vendor = jdbc.sql("select status from vendors where id = ?").param(vendorId).query(String.class).optional().orElseThrow(() -> ApiException.badRequest("bad_vendor", "Choose a vendor from the list."));
    if (!"active".equals(vendor)) throw ApiException.conflict("vendor_blocked", "That vendor is blocked.");
    UUID owner = jdbc.sql("select owner_id from cost_centres where id = ? and active").param(costCentreId).query(UUID.class).optional().orElseThrow(() -> ApiException.badRequest("bad_cost_centre", "Choose an active cost centre."));
    int number = jdbc.sql("select coalesce(max(number), 0) + 1 from purchase_orders").query(Integer.class).single();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
        insert into purchase_orders (id, tenant_id, number, vendor_id, cost_centre_id, description, amount_cents, requested_by, currency, fx_rate, tax_rate_bp, tax_cents, home_amount_cents)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), number, vendorId, costCentreId, description.strip(), amountCents, me, converted.currency(), converted.rate(), rate, taxCents, converted.homeCents()).update();
    chain.start(ApprovalChain.ORDER, id, converted.homeCents(), true, false);
    audit.record("purchase_order.requested", "purchase_order", id, Map.of("number", number, "amountCents", amountCents, "currency", converted.currency()));
    tellNext(id, owner, access.name(me) + " asked for purchase order PO-" + number, description.strip(), me);
    return order(id);
  }

  /** Tells whoever the order's next approval waits for. */
  private void tellNext(UUID orderId, UUID owner, String title, String body, UUID me) {
    String next = chain.steps(ApprovalChain.ORDER, orderId).stream().filter(x -> "pending".equals(x.status())).findFirst().map(ApprovalChain.ApprovalStep::approver).orElse(null);
    if (next == null) return;
    var who = chain.peopleFor(next, owner).stream().filter(x -> !x.equals(me)).toList();
    notifications.notify(who, NotificationType.PEOPLE_DECISION, title, body, "/operations/procurement/orders/" + orderId, me);
  }

  public PurchaseOrder decideOrder(UUID id, boolean approve, @Nullable String note) {
    UUID me = access.member();
    var po = order(id);
    if (!"submitted".equals(po.status())) throw ApiException.conflict("already_decided", "That order has already been decided.");
    if (po.requestedBy().equals(me)) throw ApiException.forbidden("You can't decide your own order.");
    if (!po.canDecide() && "owner".equals(po.waitingOn())) throw ApiException.forbidden("Only the cost centre's owner or finance can decide this.");
    var outcome = chain.decide(ApprovalChain.ORDER, id, po.requestedBy(), po.costCentreOwnerId(), approve, note);
    if (outcome == ApprovalChain.Outcome.PENDING) {
      audit.record("purchase_order.step_approved", "purchase_order", id, Map.of("number", po.number()));
      tellNext(id, po.costCentreOwnerId(), "PO-" + po.number() + " needs your approval", po.description(), me);
      return order(id);
    }
    boolean approved = outcome == ApprovalChain.Outcome.APPROVED;
    jdbc.sql("update purchase_orders set status = ?, decided_by = ?, decision_note = ? where id = ?").params(approved ? "approved" : "rejected", me, note == null ? "" : note.strip(), id).update();
    audit.record("purchase_order." + (approved ? "approved" : "rejected"), "purchase_order", id, Map.of("number", po.number()));
    notifications.notify(po.requestedBy(), NotificationType.PEOPLE_DECISION, "PO-" + po.number() + " was " + (approved ? "approved" : "declined"), note, "/operations/procurement/orders/" + id, me);
    return order(id);
  }

  public PurchaseOrder setOrderStatus(UUID id, String status) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    var po = order(id);
    boolean ok = ("received".equals(status) && "approved".equals(po.status())) || ("closed".equals(status) && ("received".equals(po.status()) || "approved".equals(po.status())));
    if (!ok) throw ApiException.conflict("bad_transition", "An order must be approved before it is received, and received before it is closed.");
    jdbc.sql("update purchase_orders set status = ? where id = ?").params(status, id).update();
    audit.record("purchase_order." + status, "purchase_order", id, Map.of("number", po.number()));
    return order(id);
  }

  /**
   * Adds what an order bought to the asset register: count assets, each with the vendor as supplier, the
   * order's day and an equal share of its net amount in the home currency. Only for received or closed orders.
   */
  public List<Finance.Asset> addAssets(UUID id, int count, String name, @Nullable String category) {
    var po = order(id);
    if (!"received".equals(po.status()) && !"closed".equals(po.status())) throw ApiException.conflict("not_received", "Add assets once the order is received.");
    if (count < 1) throw ApiException.badRequest("bad_count", "Add at least one asset.");
    long unit = BigDecimal.valueOf(po.amountCents()).multiply(po.fxRate()).divide(BigDecimal.valueOf(count), 0, RoundingMode.HALF_UP).longValueExact();
    return assets.fromOrder(id, po.number(), po.vendorName(), po.requestedOn(), unit, count, name, category);
  }

  /** The assets bought on an order, for finance; others see none. */
  @Transactional(readOnly = true)
  public List<Finance.Asset> orderAssets(UUID id) {
    order(id);
    return finance(access.me()) ? assets.forOrder(id) : List.of();
  }

  /** One order, for anyone who can see it. */
  @Transactional(readOnly = true)
  public PurchaseOrder order(UUID id) {
    return orders().stream().filter(p -> p.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That order doesn't exist."));
  }

  // ---- Invoices -------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Invoice> invoices() {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    return jdbc.sql("""
            select i.id, i.vendor_id, v.name, i.po_id, p.number, i.number, i.amount_cents, i.due_on, i.status,
                   p.id is not null and (select sum(x.amount_cents) from invoices x where x.po_id = p.id) > p.amount_cents,
                   i.note, i.created_at::date, i.paid_on, i.currency, i.fx_rate, i.tax_rate_bp, i.tax_cents, i.home_amount_cents
            from invoices i join vendors v on v.id = i.vendor_id left join purchase_orders p on p.id = i.po_id order by i.created_at desc""")
        .query((rs, n) -> new Invoice(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class), rs.getObject(5, Integer.class), rs.getString(6),
            rs.getLong(7), rs.getObject(8, LocalDate.class), rs.getString(9), rs.getBoolean(10),
            rs.getString(11), rs.getObject(12, LocalDate.class), rs.getObject(13, LocalDate.class), rs.getString(14), rs.getBigDecimal(15), rs.getInt(16), rs.getLong(17), rs.getLong(18))).list();
  }

  /** The currency an invoice is in: its order's when it has one (and then any other choice is refused), else the one chosen. */
  private String invoiceCurrency(@Nullable UUID poId, @Nullable String wanted) {
    if (poId == null) return wanted == null || wanted.isBlank() ? fx.homeCurrency() : wanted;
    String orderCurrency = jdbc.sql("select currency from purchase_orders where id = ?").param(poId).query(String.class).single();
    if (wanted != null && !wanted.isBlank() && !orderCurrency.equalsIgnoreCase(wanted.strip())) throw ApiException.badRequest("currency_mismatch", "An invoice for an order is in the order's currency, " + orderCurrency + ".");
    return orderCurrency;
  }

  public List<Invoice> addInvoice(UUID vendorId, @Nullable UUID poId, String number, long amountCents, @Nullable LocalDate dueOn, @Nullable String currency, @Nullable Integer taxRateBp) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    if (number == null || number.isBlank() || number.strip().length() > 60 || amountCents <= 0) throw ApiException.badRequest("bad_invoice", "Give the invoice number and amount.");
    if (jdbc.sql("select count(*) from vendors where id = ?").param(vendorId).query(Integer.class).single() == 0) throw ApiException.badRequest("bad_vendor", "Choose a vendor from the list.");
    requireVendorsOrder(vendorId, poId);
    int rate = taxRateBp == null ? 0 : taxRateBp;
    long taxCents = tax(amountCents, rate);
    var converted = fx.convert(invoiceCurrency(poId, currency), amountCents + taxCents, LocalDate.now());
    try {
      jdbc.sql("""
          insert into invoices (id, tenant_id, vendor_id, po_id, number, amount_cents, due_on, currency, fx_rate, tax_rate_bp, tax_cents, home_amount_cents)
          values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
          .params(UUID.randomUUID(), TenantContext.require(), vendorId, poId, number.strip(), amountCents, dueOn, converted.currency(), converted.rate(), rate, taxCents, converted.homeCents()).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("invoice_exists", "That vendor's invoice number is already recorded.");
    }
    audit.record("invoice.received", "invoice", number.strip(), Map.of("amountCents", amountCents));
    return invoices();
  }

  private void requireVendorsOrder(UUID vendorId, @Nullable UUID poId) {
    if (poId == null) return;
    UUID orderVendor = jdbc.sql("select vendor_id from purchase_orders where id = ?").param(poId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.badRequest("bad_order", "That purchase order doesn't exist."));
    if (!vendorId.equals(orderVendor)) throw ApiException.badRequest("vendor_mismatch", "That order is with a different vendor.");
  }

  private Invoice invoice(UUID id) {
    return invoices().stream().filter(i -> i.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That invoice doesn't exist."));
  }

  /** Corrects an invoice while nobody has approved it. */
  public List<Invoice> updateInvoice(UUID id, @Nullable UUID poId, String number, long amountCents, @Nullable LocalDate dueOn, @Nullable String note,
      @Nullable String currency, @Nullable Integer taxRateBp) {
    var inv = invoice(id);
    if (!List.of("received", "disputed").contains(inv.status())) throw ApiException.conflict("already_approved", "An approved or paid invoice can't be changed.");
    if (amountCents <= 0) throw ApiException.badRequest("bad_invoice", "Give the invoice number and amount.");
    requireVendorsOrder(inv.vendorId(), poId);
    int rate = taxRateBp == null ? inv.taxRateBp() : taxRateBp;
    long taxCents = tax(amountCents, rate);
    String code = invoiceCurrency(poId, currency == null ? inv.currency() : currency);
    // Keep the rate it was entered at unless the currency changes.
    BigDecimal fxRate = code.equals(inv.currency()) ? inv.fxRate() : fx.rateToHome(code, LocalDate.now());
    long home = BigDecimal.valueOf(amountCents + taxCents).multiply(fxRate).setScale(0, RoundingMode.HALF_UP).longValueExact();
    try {
      jdbc.sql("update invoices set po_id = ?, number = ?, amount_cents = ?, due_on = ?, note = ?, currency = ?, fx_rate = ?, tax_rate_bp = ?, tax_cents = ?, home_amount_cents = ? where id = ?")
          .params(poId, Text.required(number, 60, "bad_invoice", "Give the invoice number and amount."), amountCents, dueOn, note(note), code, fxRate, rate, taxCents, home, id).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("invoice_exists", "That vendor's invoice number is already recorded.");
    }
    audit.record("invoice.updated", "invoice", id, Map.of("number", number.strip(), "fromCents", inv.amountCents(), "amountCents", amountCents));
    return invoices();
  }

  private static String note(@Nullable String note) {
    return Text.optional(note, 1000, "Keep the note under 1,000 characters.");
  }

  public List<Invoice> setInvoiceStatus(UUID id, String status, @Nullable String note) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    var inv = invoice(id);
    String why = note(note);
    switch (status) {
      case "approved" -> {
        if (!"received".equals(inv.status()) && !"disputed".equals(inv.status())) throw ApiException.conflict("bad_transition", "Only a received or disputed invoice can be approved.");
        if (inv.poId() != null) {
          String poStatus = jdbc.sql("select status from purchase_orders where id = ?").param(inv.poId()).query(String.class).single();
          if (!List.of("approved", "received", "closed").contains(poStatus)) throw ApiException.conflict("order_not_approved", "The purchase order hasn't been approved.");
          if (inv.overOrder()) throw ApiException.conflict("over_order", "The invoices for this order add up to more than the order.");
        }
      }
      case "paid" -> {
        if (!"approved".equals(inv.status())) throw ApiException.conflict("not_approved", "Approve the invoice before paying it.");
      }
      case "disputed" -> {
        if ("paid".equals(inv.status())) throw ApiException.conflict("bad_transition", "A paid invoice can't be disputed.");
      }
      default -> throw ApiException.badRequest("bad_status", "Choose approved, paid or disputed.");
    }
    jdbc.sql("update invoices set status = ?, note = case when ? = '' then note else ? end, paid_on = case when ? = 'paid' then current_date end where id = ?").params(status, why, why, status, id).update();
    audit.record("invoice." + status, "invoice", id, Map.of("number", inv.number()));
    return invoices();
  }
}
