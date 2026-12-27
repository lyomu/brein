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
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Vendors, cost centres, purchase orders and invoices (ADR 0034, ADR 0047). Money is whole cents. Orders and
 * invoices are made of lines, each with a quantity, a unit price and a tax rate; the record keeps the totals of
 * its lines (amountCents net, taxCents on top, homeAmountCents both in the home currency at the day's rate,
 * {@link FxRates}) so spending and the ledger read them as before. Anyone who is a member can ask for a purchase
 * order; it goes through its approval chain ({@link ApprovalChain}): by default the cost centre's owner or
 * finance decides, never the person who asked. Goods are received line by line. Invoices belong to finance: an
 * invoice tied to an order is in the order's currency, a line tied to an order line can't take what is invoiced
 * past what was ordered, and an invoice can only be approved when the order is approved and the invoices
 * together don't exceed it.
 */
@Service
@Transactional
public class Procurement {
  static final int MAX_LINES = 100;
  private static final BigDecimal MAX_QUANTITY = new BigDecimal("9999999999.99");
  private final JdbcClient jdbc;
  private final Access access;
  private final Notifications notifications;
  private final AuditLog audit;
  private final FxRates fx;
  private final ApprovalChain chain;
  private final AssetDesk assets;
  private final DocumentNumbers numbers;

  Procurement(JdbcClient jdbc, Access access, Notifications notifications, AuditLog audit, FxRates fx, ApprovalChain chain, AssetDesk assets,
      DocumentNumbers numbers) {
    this.assets = assets;
    this.numbers = numbers;
    this.fx = fx;
    this.chain = chain;
    this.jdbc = jdbc;
    this.access = access;
    this.notifications = notifications;
    this.audit = audit;
  }

  public record CostCentre(UUID id, String code, String name, UUID ownerId, String ownerName, boolean active, @Nullable UUID departmentId, @Nullable String departmentName,
      @Nullable Long yearlyBudgetCents) {}

  /** paymentTermsDays: how long after an invoice is issued it falls due. defaultCurrency: what its orders and invoices start in. */
  public record Vendor(UUID id, String name, String contactEmail, @Schema(allowableValues = {"active", "blocked"}) String status, String notes, String phone, String website,
      String address, String taxId, int paymentTermsDays, @Nullable String defaultCurrency) {}

  public record VendorInput(String name, @Nullable String contactEmail, @Nullable String notes, @Nullable String phone, @Nullable String website, @Nullable String address,
      @Nullable String taxId, @Nullable Integer paymentTermsDays, @Nullable String defaultCurrency) {}

  /** netCents is quantity times unit price; invoicedCents the net of invoice lines tied to it. */
  public record OrderLine(UUID id, String description, BigDecimal quantity, long unitPriceCents, int taxRateBp, BigDecimal receivedQuantity, long netCents, long taxCents,
      BigDecimal invoicedQuantity, long invoicedCents) {}

  /** amountCents is net in currency; taxCents is added on top; homeAmountCents is net plus tax in the home currency. taxRateBp: the lines' rate when they share one, else 0. */
  public record PurchaseOrder(UUID id, int number, UUID vendorId, String vendorName, UUID costCentreId, String costCentreName, String description, long amountCents,
      @Schema(allowableValues = {"submitted", "approved", "rejected", "received", "closed", "cancelled"}) String status, UUID requestedBy, String requesterName, String decisionNote,
      long invoicedCents, boolean canDecide, LocalDate requestedOn, @Nullable String decidedByName, String currency, BigDecimal fxRate, int taxRateBp, long taxCents,
      long homeAmountCents, @Schema(allowableValues = {"owner", "finance", "manager"}) @Nullable String waitingOn, UUID costCentreOwnerId,
      @Nullable LocalDate expectedOn, String deliveryAddress, String vendorReference, String notes, @Nullable Instant receivedAt, List<OrderLine> lines,
      boolean canEdit, boolean canReceive, boolean canCancel, String reference) {}

  /** taxRateBp: none when left out. */
  public record OrderLineInput(@Nullable String description, @Nullable BigDecimal quantity, long unitPriceCents, @Nullable Integer taxRateBp) {}

  /**
   * What an order is for and its lines. Without lines, amountCents and taxRateBp make one line from the
   * description, as before lines existed.
   */
  public record OrderInput(UUID vendorId, UUID costCentreId, String description, @Nullable String currency, @Nullable List<OrderLineInput> lines,
      @Nullable Long amountCents, @Nullable Integer taxRateBp, @Nullable LocalDate expectedOn, @Nullable String deliveryAddress, @Nullable String vendorReference, @Nullable String notes) {}

  /** quantity: how many more arrived now. */
  public record ReceiveLine(UUID lineId, BigDecimal quantity) {}

  public record InvoiceLine(UUID id, @Nullable UUID poLineId, String description, BigDecimal quantity, long unitPriceCents, int taxRateBp, long netCents, long taxCents) {}

  /** poLineId: the order line this bills, which then can't be invoiced past what was ordered. */
  public record InvoiceLineInput(@Nullable UUID poLineId, @Nullable String description, @Nullable BigDecimal quantity, long unitPriceCents, @Nullable Integer taxRateBp) {}

  /**
   * An invoice from a vendor. dueOn: when left out, issuedOn plus the vendor's payment terms. Without lines,
   * amountCents and taxRateBp make one line.
   */
  public record InvoiceInput(UUID vendorId, @Nullable UUID poId, String number, @Nullable LocalDate issuedOn, @Nullable LocalDate dueOn, @Nullable String currency,
      @Nullable List<InvoiceLineInput> lines, @Nullable Long amountCents, @Nullable Integer taxRateBp, @Nullable String note) {}

  /** amountCents is net in currency; taxCents is added on top; homeAmountCents is net plus tax in the home currency. */
  /**
   * reference is our number for the invoice ("BILL-0007"); number is the supplier's own, when they gave one;
   * poReference is the order's number as shown.
   */
  public record Invoice(UUID id, UUID vendorId, String vendorName, @Nullable UUID poId, @Nullable Integer poNumber, @Nullable String number, long amountCents, @Nullable LocalDate dueOn,
      @Schema(allowableValues = {"received", "approved", "paid", "disputed"}) String status, boolean overOrder,
      String note, LocalDate receivedOn, @Nullable LocalDate paidOn, String currency, BigDecimal fxRate, int taxRateBp, long taxCents, long homeAmountCents,
      @Nullable LocalDate issuedOn, String paymentMethod, String paymentReference, List<InvoiceLine> lines, String reference, @Nullable String poReference) {}

  /** Tax on a net amount at a rate in basis points (2000 is 20%), rounded half up. */
  static long tax(long netCents, int rateBp) {
    if (rateBp < 0 || rateBp > 10000) throw ApiException.badRequest("bad_tax", "Give a tax rate from 0 to 100%.");
    return BigDecimal.valueOf(netCents).multiply(BigDecimal.valueOf(rateBp)).divide(BigDecimal.valueOf(10000), 0, RoundingMode.HALF_UP).longValueExact();
  }

  private boolean finance(UUID me) {
    return access.has(me, Permissions.FINANCE_MANAGE);
  }

  // ---- Lines ------------------------------------------------------------------------------------------

  /** A checked line, ready to store: net and tax are worked out per line, rounded half up to the cent. */
  private record Line(@Nullable UUID poLineId, String description, BigDecimal quantity, long unitPriceCents, int taxRateBp, long netCents, long taxCents) {}

  private record Totals(long netCents, long taxCents, int taxRateBp) {}

  private static Line line(int i, @Nullable UUID poLineId, @Nullable String description, @Nullable BigDecimal quantity, long unitPriceCents, @Nullable Integer taxRateBp) {
    String where = "Line " + (i + 1) + ": ";
    String d = description == null ? "" : description.strip();
    if (d.isEmpty() || d.length() > 300) throw ApiException.badRequest("bad_line", where + "describe it in under 300 characters.");
    if (quantity == null || quantity.signum() <= 0 || quantity.compareTo(MAX_QUANTITY) > 0 || quantity.stripTrailingZeros().scale() > 2) {
      throw ApiException.badRequest("bad_quantity", where + "the quantity is a positive number with at most two decimals.");
    }
    if (unitPriceCents < 0) throw ApiException.badRequest("bad_price", where + "the price can't be negative.");
    int rate = taxRateBp == null ? 0 : taxRateBp;
    if (rate < 0 || rate > 10000) throw ApiException.badRequest("bad_tax", where + "the tax rate is between 0 and 100%.");
    long net = Quotes.gross(quantity, unitPriceCents);
    return new Line(poLineId, d, quantity, unitPriceCents, rate, net, tax(net, rate));
  }

  private static Totals totals(List<Line> lines) {
    if (lines.isEmpty()) throw ApiException.badRequest("no_lines", "Add at least one line.");
    if (lines.size() > MAX_LINES) throw ApiException.badRequest("too_many_lines", "Keep it to " + MAX_LINES + " lines.");
    long net = lines.stream().mapToLong(Line::netCents).sum();
    long tax = lines.stream().mapToLong(Line::taxCents).sum();
    if (net <= 0) throw ApiException.badRequest("bad_amount", "The lines add up to nothing. Give at least one a price.");
    int rate = lines.stream().map(Line::taxRateBp).distinct().count() == 1 ? lines.get(0).taxRateBp() : 0;
    return new Totals(net, tax, rate);
  }

  private static List<Line> orderLines(OrderInput in) {
    var out = new ArrayList<Line>();
    if (in.lines() == null || in.lines().isEmpty()) {
      if (in.amountCents() == null || in.amountCents() <= 0) throw ApiException.badRequest("bad_order", "Say what you need and how much it costs.");
      out.add(line(0, null, in.description(), BigDecimal.ONE, in.amountCents(), in.taxRateBp()));
      return out;
    }
    for (int i = 0; i < in.lines().size(); i++) {
      var l = in.lines().get(i);
      out.add(line(i, null, l.description(), l.quantity(), l.unitPriceCents(), l.taxRateBp()));
    }
    return out;
  }

  private static List<Line> invoiceLines(InvoiceInput in) {
    var out = new ArrayList<Line>();
    if (in.lines() == null || in.lines().isEmpty()) {
      if (in.amountCents() == null || in.amountCents() <= 0) throw ApiException.badRequest("bad_invoice", "Give the invoice number and amount.");
      out.add(line(0, null, in.number() == null || in.number().isBlank() ? "Invoice" : "Invoice " + in.number().strip(), BigDecimal.ONE, in.amountCents(), in.taxRateBp()));
      return out;
    }
    for (int i = 0; i < in.lines().size(); i++) {
      var l = in.lines().get(i);
      out.add(line(i, l.poLineId(), l.description(), l.quantity(), l.unitPriceCents(), l.taxRateBp()));
    }
    return out;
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
    return jdbc.sql("select id, name, contact_email, status, notes, phone, website, address, tax_id, payment_terms_days, default_currency from vendors order by lower(name)")
        .query((rs, n) -> new Vendor(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
            rs.getString(8), rs.getString(9), rs.getInt(10), rs.getString(11))).list();
  }

  /** The checked values of a vendor, in the order the insert and update take them after the name. */
  private Object[] vendorValues(VendorInput in) {
    int terms = in.paymentTermsDays() == null ? 30 : in.paymentTermsDays();
    if (terms < 0 || terms > 365) throw ApiException.badRequest("bad_terms", "Payment terms are from 0 to 365 days.");
    String currency = in.defaultCurrency() == null || in.defaultCurrency().isBlank() ? null : in.defaultCurrency().strip().toUpperCase(java.util.Locale.ROOT);
    if (currency != null && !currency.matches("[A-Z]{3}")) throw ApiException.badRequest("bad_currency", "Choose a currency from the list.");
    return new Object[] {Text.email(in.contactEmail()), Text.optional(in.notes(), 5000, "Keep the notes under 5,000 characters."),
        Text.optional(in.phone(), 40, "Keep the phone number under 40 characters."), Text.optional(in.website(), 200, "Keep the website under 200 characters."),
        Text.optional(in.address(), 500, "Keep the address under 500 characters."), Text.optional(in.taxId(), 60, "Keep the tax number under 60 characters."), terms, currency};
  }

  public List<Vendor> addVendor(VendorInput in) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    String name = Text.required(in.name(), 120, "bad_vendor", "Give the vendor a name.");
    var v = vendorValues(in);
    try {
      jdbc.sql("insert into vendors (id, tenant_id, name, contact_email, notes, phone, website, address, tax_id, payment_terms_days, default_currency) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), name, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7]).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("vendor_exists", "That vendor is already listed.");
    }
    audit.record("vendor.created", "vendor", name, Map.of());
    return vendors();
  }

  public List<Vendor> updateVendor(UUID id, VendorInput in) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    String name = Text.required(in.name(), 120, "bad_vendor", "Give the vendor a name.");
    var v = vendorValues(in);
    try {
      if (jdbc.sql("update vendors set name = ?, contact_email = ?, notes = ?, phone = ?, website = ?, address = ?, tax_id = ?, payment_terms_days = ?, default_currency = ? where id = ?")
          .params(name, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], id).update() == 0) {
        throw ApiException.notFound("That vendor doesn't exist.");
      }
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("vendor_exists", "That vendor is already listed.");
    }
    audit.record("vendor.updated", "vendor", id, Map.of("name", name));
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

  /** Every order line in the workspace, by order, with what is invoiced against each. */
  private Map<UUID, List<OrderLine>> allOrderLines() {
    var out = new HashMap<UUID, List<OrderLine>>();
    jdbc.sql("""
            select l.order_id, l.id, l.description, l.quantity, l.unit_price_cents, l.tax_rate_bp, l.received_quantity,
                   coalesce((select sum(x.quantity) from invoice_lines x where x.po_line_id = l.id), 0),
                   coalesce((select sum(round(x.quantity * x.unit_price_cents)) from invoice_lines x where x.po_line_id = l.id), 0)::bigint
            from purchase_order_lines l order by l.order_id, l.position, l.id""")
        .query((rs, n) -> {
          BigDecimal q = rs.getBigDecimal(4);
          long net = Quotes.gross(q, rs.getLong(5));
          var line = new OrderLine(rs.getObject(2, UUID.class), rs.getString(3), q.stripTrailingZeros(), rs.getLong(5), rs.getInt(6), rs.getBigDecimal(7).stripTrailingZeros(),
              net, tax(net, rs.getInt(6)), rs.getBigDecimal(8).stripTrailingZeros(), rs.getLong(9));
          out.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(line);
          return line;
        }).list();
    return out;
  }

  @Transactional(readOnly = true)
  public List<PurchaseOrder> orders() {
    UUID me = access.member();
    boolean all = finance(me);
    var lines = allOrderLines();
    return jdbc.sql("""
            select p.id, p.number, p.vendor_id, v.name, p.cost_centre_id, c.name, p.description, p.amount_cents, p.status, p.requested_by, ru.name, p.decision_note,
                   coalesce((select sum(i.amount_cents) from invoices i where i.po_id = p.id), 0), c.owner_id, p.created_at::date, du.name,
                   p.currency, p.fx_rate, p.tax_rate_bp, p.tax_cents, p.home_amount_cents,
                   p.expected_on, p.delivery_address, p.vendor_reference, p.notes, p.received_at,
                   exists (select 1 from invoices i where i.po_id = p.id), p.reference
            from purchase_orders p join vendors v on v.id = p.vendor_id join cost_centres c on c.id = p.cost_centre_id
              join memberships rm on rm.id = p.requested_by join users ru on ru.id = rm.user_id
              left join memberships dm on dm.id = p.decided_by left join users du on du.id = dm.user_id
            where :all or p.requested_by = :me or c.owner_id = :me
               or (:manager and exists (select 1 from approval_steps s where s.subject_type = 'order' and s.subject_id = p.id and s.approver = 'manager'))
            order by p.created_at desc""").param("all", all).param("me", me).param("manager", access.has(me, Permissions.ORG_MANAGE))
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          UUID requester = rs.getObject(10, UUID.class);
          UUID owner = rs.getObject(14, UUID.class);
          String status = rs.getString(9);
          var steps = "submitted".equals(status) ? chain.steps(ApprovalChain.ORDER, id) : List.<ApprovalChain.ApprovalStep>of();
          boolean canDecide = "submitted".equals(status) && chain.canDecide(ApprovalChain.ORDER, steps, requester, owner);
          String next = steps.stream().filter(x -> "pending".equals(x.status())).findFirst().map(ApprovalChain.ApprovalStep::approver).orElse(null);
          var received = rs.getObject(26, OffsetDateTime.class);
          boolean invoiced = rs.getBoolean(27);
          var own = lines.getOrDefault(id, List.of());
          boolean mine = requester.equals(me);
          boolean anyReceived = own.stream().anyMatch(l -> l.receivedQuantity().signum() > 0);
          boolean canEdit = "submitted".equals(status) && !invoiced && (mine || all);
          boolean canReceive = "approved".equals(status) && (mine || all);
          boolean canCancel = List.of("submitted", "approved").contains(status) && !invoiced && !anyReceived && (mine || all);
          return new PurchaseOrder(id, rs.getInt(2), rs.getObject(3, UUID.class), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6), rs.getString(7),
              rs.getLong(8), status, requester, rs.getString(11), rs.getString(12), rs.getLong(13), canDecide,
              rs.getObject(15, LocalDate.class), rs.getString(16), rs.getString(17), rs.getBigDecimal(18), rs.getInt(19), rs.getLong(20), rs.getLong(21), next, owner,
              rs.getObject(22, LocalDate.class), rs.getString(23), rs.getString(24), rs.getString(25), received == null ? null : received.toInstant(), own,
              canEdit, canReceive, canCancel, rs.getString(28));
        }).list();
  }

  private record OrderExtras(@Nullable LocalDate expectedOn, String deliveryAddress, String vendorReference, String notes) {}

  private static OrderExtras extras(OrderInput in) {
    return new OrderExtras(in.expectedOn(), Text.optional(in.deliveryAddress(), 500, "Keep the delivery address under 500 characters."),
        Text.optional(in.vendorReference(), 60, "Keep the vendor's reference under 60 characters."), Text.optional(in.notes(), 2000, "Keep the notes under 2,000 characters."));
  }

  private static String orderDescription(@Nullable String description) {
    return Text.required(description, 500, "bad_order", "Say what you need and how much it costs.");
  }

  /** The cost centre's owner, refusing a blocked vendor or an inactive cost centre. */
  private UUID requireVendorAndCentre(UUID vendorId, UUID costCentreId) {
    var vendor = jdbc.sql("select status from vendors where id = ?").param(vendorId).query(String.class).optional().orElseThrow(() -> ApiException.badRequest("bad_vendor", "Choose a vendor from the list."));
    if (!"active".equals(vendor)) throw ApiException.conflict("vendor_blocked", "That vendor is blocked.");
    return jdbc.sql("select owner_id from cost_centres where id = ? and active").param(costCentreId).query(UUID.class).optional().orElseThrow(() -> ApiException.badRequest("bad_cost_centre", "Choose an active cost centre."));
  }

  private void writeOrderLines(UUID orderId, List<Line> lines) {
    UUID tenant = TenantContext.require();
    for (int i = 0; i < lines.size(); i++) {
      var l = lines.get(i);
      jdbc.sql("insert into purchase_order_lines (id, tenant_id, order_id, description, quantity, unit_price_cents, tax_rate_bp, position) values (?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, orderId, l.description(), l.quantity(), l.unitPriceCents(), l.taxRateBp(), i).update();
    }
  }

  public PurchaseOrder requestOrder(OrderInput in) {
    UUID me = access.member();
    String description = orderDescription(in.description());
    var lines = orderLines(in);
    var t = totals(lines);
    var x = extras(in);
    var converted = fx.convert(in.currency(), t.netCents() + t.taxCents(), LocalDate.now());
    UUID owner = requireVendorAndCentre(in.vendorId(), in.costCentreId());
    UUID tenant = TenantContext.require();
    // The workspace's numbering (ADR 0047 update): the counter moves on in one statement, so no two orders share a number.
    var taken = numbers.next("purchase_order", LocalDate.now());
    int number = taken.value();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
        insert into purchase_orders (id, tenant_id, number, reference, vendor_id, cost_centre_id, description, amount_cents, requested_by, currency, fx_rate, tax_rate_bp, tax_cents, home_amount_cents,
                                     expected_on, delivery_address, vendor_reference, notes)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, tenant, number, taken.reference(), in.vendorId(), in.costCentreId(), description, t.netCents(), me, converted.currency(), converted.rate(), t.taxRateBp(), t.taxCents(),
            converted.homeCents(), x.expectedOn(), x.deliveryAddress(), x.vendorReference(), x.notes()).update();
    writeOrderLines(id, lines);
    chain.start(ApprovalChain.ORDER, id, converted.homeCents(), true, false);
    audit.record("purchase_order.requested", "purchase_order", id, Map.of("number", taken.reference(), "amountCents", t.netCents(), "currency", converted.currency(), "lines", lines.size()));
    tellNext(id, owner, access.name(me) + " asked for purchase order " + taken.reference(), description, me);
    return order(id);
  }

  /**
   * Changes an order still waiting for approval and not yet invoiced, by whoever asked for it or finance. Its
   * lines are replaced and its approvals start again, since the amount may now need different people.
   */
  public PurchaseOrder updateOrder(UUID id, OrderInput in) {
    UUID me = access.member();
    var po = order(id);
    if (!po.canEdit()) {
      if (!"submitted".equals(po.status())) throw ApiException.conflict("not_waiting", "Only an order still waiting for approval can change.");
      if (po.invoicedCents() > 0) throw ApiException.conflict("invoiced", "That order has invoices, so it can't change.");
      throw ApiException.forbidden("Only whoever asked for the order, or finance, can change it.");
    }
    String description = orderDescription(in.description());
    var lines = orderLines(in);
    var t = totals(lines);
    var x = extras(in);
    UUID owner = requireVendorAndCentre(in.vendorId(), in.costCentreId());
    String code = in.currency() == null || in.currency().isBlank() ? po.currency() : in.currency().strip().toUpperCase(java.util.Locale.ROOT);
    BigDecimal rate = code.equals(po.currency()) ? po.fxRate() : fx.rateToHome(code, LocalDate.now());
    long home = BigDecimal.valueOf(t.netCents() + t.taxCents()).multiply(rate).setScale(0, RoundingMode.HALF_UP).longValueExact();
    jdbc.sql("""
        update purchase_orders set vendor_id = ?, cost_centre_id = ?, description = ?, amount_cents = ?, currency = ?, fx_rate = ?, tax_rate_bp = ?, tax_cents = ?, home_amount_cents = ?,
               expected_on = ?, delivery_address = ?, vendor_reference = ?, notes = ? where id = ?""")
        .params(in.vendorId(), in.costCentreId(), description, t.netCents(), code, rate, t.taxRateBp(), t.taxCents(), home, x.expectedOn(), x.deliveryAddress(), x.vendorReference(),
            x.notes(), id).update();
    jdbc.sql("delete from purchase_order_lines where order_id = ?").param(id).update();
    writeOrderLines(id, lines);
    chain.restart(ApprovalChain.ORDER, id, home, true, false);
    audit.record("purchase_order.updated", "purchase_order", id, Map.of("number", po.number(), "fromCents", po.amountCents(), "amountCents", t.netCents()));
    tellNext(id, owner, po.reference() + " changed and needs your approval", description, me);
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
      tellNext(id, po.costCentreOwnerId(), po.reference() + " needs your approval", po.description(), me);
      return order(id);
    }
    boolean approved = outcome == ApprovalChain.Outcome.APPROVED;
    jdbc.sql("update purchase_orders set status = ?, decided_by = ?, decision_note = ? where id = ?").params(approved ? "approved" : "rejected", me, note == null ? "" : note.strip(), id).update();
    audit.record("purchase_order." + (approved ? "approved" : "rejected"), "purchase_order", id, Map.of("number", po.number()));
    notifications.notify(po.requestedBy(), NotificationType.PEOPLE_DECISION, po.reference() + " was " + (approved ? "approved" : "declined"), note, "/operations/procurement/orders/" + id, me);
    return order(id);
  }

  /** received marks every line as arrived in full; closed ends an approved or received order. Finance only. */
  public PurchaseOrder setOrderStatus(UUID id, String status) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    var po = order(id);
    boolean ok = ("received".equals(status) && "approved".equals(po.status())) || ("closed".equals(status) && ("received".equals(po.status()) || "approved".equals(po.status())));
    if (!ok) throw ApiException.conflict("bad_transition", "An order must be approved before it is received, and received before it is closed.");
    if ("received".equals(status)) {
      jdbc.sql("update purchase_order_lines set received_quantity = quantity where order_id = ?").param(id).update();
      jdbc.sql("update purchase_orders set status = 'received', received_at = now() where id = ?").param(id).update();
    } else {
      jdbc.sql("update purchase_orders set status = ? where id = ?").params(status, id).update();
    }
    audit.record("purchase_order." + status, "purchase_order", id, Map.of("number", po.number()));
    return order(id);
  }

  /**
   * Records what arrived, line by line, by whoever asked for the order or finance. The order is received once
   * every line has arrived in full.
   */
  public PurchaseOrder receive(UUID id, List<ReceiveLine> arrived) {
    access.member();
    var po = order(id);
    if (!po.canReceive()) {
      if (!"approved".equals(po.status())) throw ApiException.conflict("not_approved", "Goods can be received once the order is approved, until it is received in full.");
      throw ApiException.forbidden("Only whoever asked for the order, or finance, can receive it.");
    }
    if (arrived == null || arrived.isEmpty()) throw ApiException.badRequest("nothing_received", "Say how many of at least one line arrived.");
    var byId = new HashMap<UUID, OrderLine>();
    for (var l : po.lines()) byId.put(l.id(), l);
    int changed = 0;
    for (var a : arrived) {
      var l = byId.get(a.lineId());
      if (l == null) throw ApiException.badRequest("bad_line", "That line isn't on this order.");
      if (a.quantity() == null || a.quantity().signum() < 0 || a.quantity().stripTrailingZeros().scale() > 2) throw ApiException.badRequest("bad_quantity", "Give how many arrived, with at most two decimals.");
      if (a.quantity().signum() == 0) continue;
      BigDecimal after = l.receivedQuantity().add(a.quantity());
      if (after.compareTo(l.quantity()) > 0) throw ApiException.conflict("over_received", l.description() + ": only " + l.quantity().subtract(l.receivedQuantity()).toPlainString() + " more were ordered.");
      jdbc.sql("update purchase_order_lines set received_quantity = ? where id = ?").params(after, l.id()).update();
      changed++;
    }
    if (changed == 0) throw ApiException.badRequest("nothing_received", "Say how many of at least one line arrived.");
    boolean full = jdbc.sql("select count(*) from purchase_order_lines where order_id = ? and received_quantity < quantity").param(id).query(Integer.class).single() == 0;
    if (full) jdbc.sql("update purchase_orders set status = 'received', received_at = now() where id = ?").param(id).update();
    audit.record(full ? "purchase_order.received" : "purchase_order.partly_received", "purchase_order", id, Map.of("number", po.number(), "lines", changed));
    return order(id);
  }

  /** Withdraws an order nothing has arrived or been invoiced for, by whoever asked for it or finance. */
  public PurchaseOrder cancel(UUID id, @Nullable String note) {
    UUID me = access.member();
    var po = order(id);
    if (!po.canCancel()) {
      if (!List.of("submitted", "approved").contains(po.status())) throw ApiException.conflict("bad_transition", "Only an order waiting or approved can be cancelled.");
      if (po.invoicedCents() > 0 || po.lines().stream().anyMatch(l -> l.receivedQuantity().signum() > 0)) {
        throw ApiException.conflict("in_progress", "Goods have arrived or been invoiced for this order. Close it instead.");
      }
      throw ApiException.forbidden("Only whoever asked for the order, or finance, can cancel it.");
    }
    String why = Text.optional(note, 1000, "Keep the note under 1,000 characters.");
    jdbc.sql("update purchase_orders set status = 'cancelled', decision_note = case when ? = '' then decision_note else ? end where id = ?").params(why, why, id).update();
    chain.skipPending(ApprovalChain.ORDER, id);
    audit.record("purchase_order.cancelled", "purchase_order", id, Map.of("number", po.number()));
    if (!po.requestedBy().equals(me)) {
      notifications.notify(po.requestedBy(), NotificationType.PEOPLE_DECISION, po.reference() + " was cancelled", why.isEmpty() ? null : why, "/operations/procurement/orders/" + id, me);
    }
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

  private Map<UUID, List<InvoiceLine>> allInvoiceLines() {
    var out = new HashMap<UUID, List<InvoiceLine>>();
    jdbc.sql("select invoice_id, id, po_line_id, description, quantity, unit_price_cents, tax_rate_bp from invoice_lines order by invoice_id, position, id")
        .query((rs, n) -> {
          BigDecimal q = rs.getBigDecimal(5);
          long net = Quotes.gross(q, rs.getLong(6));
          var line = new InvoiceLine(rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4), q.stripTrailingZeros(), rs.getLong(6), rs.getInt(7), net, tax(net, rs.getInt(7)));
          out.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(line);
          return line;
        }).list();
    return out;
  }

  @Transactional(readOnly = true)
  public List<Invoice> invoices() {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    var lines = allInvoiceLines();
    return jdbc.sql("""
            select i.id, i.vendor_id, v.name, i.po_id, p.number, i.number, i.amount_cents, i.due_on, i.status,
                   p.id is not null and (select sum(x.amount_cents) from invoices x where x.po_id = p.id) > p.amount_cents,
                   i.note, i.created_at::date, i.paid_on, i.currency, i.fx_rate, i.tax_rate_bp, i.tax_cents, i.home_amount_cents,
                   i.issued_on, i.payment_method, i.payment_reference, i.reference, p.reference
            from invoices i join vendors v on v.id = i.vendor_id left join purchase_orders p on p.id = i.po_id order by i.created_at desc""")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          return new Invoice(id, rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class), rs.getObject(5, Integer.class), rs.getString(6),
              rs.getLong(7), rs.getObject(8, LocalDate.class), rs.getString(9), rs.getBoolean(10),
              rs.getString(11), rs.getObject(12, LocalDate.class), rs.getObject(13, LocalDate.class), rs.getString(14), rs.getBigDecimal(15), rs.getInt(16), rs.getLong(17), rs.getLong(18),
              rs.getObject(19, LocalDate.class), rs.getString(20), rs.getString(21), lines.getOrDefault(id, List.of()), rs.getString(22), rs.getString(23));
        }).list();
  }

  /** The currency an invoice is in: its order's when it has one (and then any other choice is refused), else the one chosen. */
  private String invoiceCurrency(@Nullable UUID poId, @Nullable String wanted) {
    if (poId == null) return wanted == null || wanted.isBlank() ? fx.homeCurrency() : wanted;
    String orderCurrency = jdbc.sql("select currency from purchase_orders where id = ?").param(poId).query(String.class).single();
    if (wanted != null && !wanted.isBlank() && !orderCurrency.equalsIgnoreCase(wanted.strip())) throw ApiException.badRequest("currency_mismatch", "An invoice for an order is in the order's currency, " + orderCurrency + ".");
    return orderCurrency;
  }

  /**
   * Lines tied to order lines must be on this invoice's order, and may not take what is invoiced against an
   * order line past what was ordered. except: the invoice being changed, whose own lines don't count.
   */
  private void requireMatch(@Nullable UUID poId, List<Line> lines, @Nullable UUID except) {
    var tied = new HashMap<UUID, Long>();
    for (var l : lines) if (l.poLineId() != null) tied.merge(l.poLineId(), l.netCents(), Long::sum);
    if (tied.isEmpty()) return;
    if (poId == null) throw ApiException.badRequest("no_order", "Choose the order before tying lines to it.");
    for (var e : tied.entrySet()) {
      var row = jdbc.sql("""
              select l.description, l.quantity, l.unit_price_cents,
                     coalesce((select sum(round(x.quantity * x.unit_price_cents)) from invoice_lines x where x.po_line_id = l.id and (cast(? as uuid) is null or x.invoice_id <> ?)), 0)::bigint
              from purchase_order_lines l where l.id = ? and l.order_id = ?""").params(except, except, e.getKey(), poId)
          .query((rs, n) -> new Object[] {rs.getString(1), Quotes.gross(rs.getBigDecimal(2), rs.getLong(3)), rs.getLong(4)}).optional()
          .orElseThrow(() -> ApiException.badRequest("bad_line", "A line is tied to something that isn't on this order."));
      long ordered = (long) row[1];
      long before = (long) row[2];
      if (before + e.getValue() > ordered) {
        throw ApiException.conflict("over_order", row[0] + ": this would invoice " + money(before + e.getValue()) + " against " + money(ordered) + " ordered.");
      }
    }
  }

  private static String money(long cents) {
    return String.format("%d.%02d", cents / 100, Math.abs(cents % 100));
  }

  private void writeInvoiceLines(UUID invoiceId, List<Line> lines) {
    UUID tenant = TenantContext.require();
    for (int i = 0; i < lines.size(); i++) {
      var l = lines.get(i);
      jdbc.sql("insert into invoice_lines (id, tenant_id, invoice_id, po_line_id, description, quantity, unit_price_cents, tax_rate_bp, position) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, invoiceId, l.poLineId(), l.description(), l.quantity(), l.unitPriceCents(), l.taxRateBp(), i).update();
    }
  }

  /** The due date given, or the issue date plus the vendor's payment terms. */
  private @Nullable LocalDate dueOn(UUID vendorId, @Nullable LocalDate issuedOn, @Nullable LocalDate dueOn) {
    if (dueOn != null) return dueOn;
    if (issuedOn == null) return null;
    int days = jdbc.sql("select payment_terms_days from vendors where id = ?").param(vendorId).query(Integer.class).optional().orElse(30);
    return issuedOn.plusDays(days);
  }

  /** The supplier's own number for their invoice, when it has one; ours comes from the workspace's numbering. */
  private static @Nullable String supplierReference(@Nullable String v) {
    String s = v == null || v.isBlank() ? null : v.strip();
    if (s != null && s.length() > 60) throw ApiException.badRequest("bad_invoice", "Keep the supplier's reference to 60 characters.");
    return s;
  }

  public List<Invoice> addInvoice(InvoiceInput in) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    String number = supplierReference(in.number());
    if (jdbc.sql("select count(*) from vendors where id = ?").param(in.vendorId()).query(Integer.class).single() == 0) throw ApiException.badRequest("bad_vendor", "Choose a vendor from the list.");
    requireVendorsOrder(in.vendorId(), in.poId());
    var lines = invoiceLines(in);
    var t = totals(lines);
    requireMatch(in.poId(), lines, null);
    LocalDate issued = in.issuedOn() == null ? LocalDate.now() : in.issuedOn();
    var converted = fx.convert(invoiceCurrency(in.poId(), in.currency()), t.netCents() + t.taxCents(), LocalDate.now());
    UUID id = UUID.randomUUID();
    var taken = numbers.next("bill", issued);
    try {
      jdbc.sql("""
          insert into invoices (id, tenant_id, vendor_id, po_id, number, reference, amount_cents, due_on, currency, fx_rate, tax_rate_bp, tax_cents, home_amount_cents, issued_on, note)
          values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
          .params(id, TenantContext.require(), in.vendorId(), in.poId(), number, taken.reference(), t.netCents(), dueOn(in.vendorId(), issued, in.dueOn()), converted.currency(), converted.rate(),
              t.taxRateBp(), t.taxCents(), converted.homeCents(), issued, note(in.note())).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("invoice_exists", "That supplier's reference is already recorded against another of their invoices.");
    }
    writeInvoiceLines(id, lines);
    audit.record("invoice.received", "invoice", taken.reference(), Map.of("supplierReference", number == null ? "" : number, "amountCents", t.netCents(), "lines", lines.size()));
    return invoices();
  }

  /** Orders an invoice may be held against: the same statuses an invoice's approval accepts. */
  static final List<String> INVOICEABLE = List.of("approved", "received", "closed");

  private void requireVendorsOrder(UUID vendorId, @Nullable UUID poId) {
    if (poId == null) return;
    var order = jdbc.sql("select vendor_id, status from purchase_orders where id = ?").param(poId)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
        .orElseThrow(() -> ApiException.badRequest("bad_order", "That purchase order doesn't exist."));
    if (!vendorId.equals(order[0])) throw ApiException.badRequest("vendor_mismatch", "That order is with a different vendor.");
    if (!INVOICEABLE.contains((String) order[1])) throw ApiException.conflict("order_not_approved", "An invoice can be added once its order is approved.");
  }

  /** One invoice, for finance. */
  @Transactional(readOnly = true)
  public Invoice invoice(UUID id) {
    return invoices().stream().filter(i -> i.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That invoice doesn't exist."));
  }

  /** Corrects an invoice while nobody has approved it. The vendor stays; its lines are replaced. */
  public List<Invoice> updateInvoice(UUID id, InvoiceInput in) {
    var inv = invoice(id);
    if (!List.of("received", "disputed").contains(inv.status())) throw ApiException.conflict("already_approved", "An approved or paid invoice can't be changed.");
    String number = supplierReference(in.number());
    requireVendorsOrder(inv.vendorId(), in.poId());
    // Without lines and without an amount, the lines stay as they are.
    boolean keepLines = (in.lines() == null || in.lines().isEmpty()) && in.amountCents() == null;
    List<Line> lines = keepLines
        ? inv.lines().stream().map(l -> new Line(l.poLineId(), l.description(), l.quantity(), l.unitPriceCents(), l.taxRateBp(), l.netCents(), l.taxCents())).toList()
        : invoiceLines(new InvoiceInput(inv.vendorId(), in.poId(), number, in.issuedOn(), in.dueOn(), in.currency(), in.lines(), in.amountCents(),
            in.taxRateBp() == null ? inv.taxRateBp() : in.taxRateBp(), in.note()));
    var t = totals(lines);
    requireMatch(in.poId(), lines, id);
    String code = invoiceCurrency(in.poId(), in.currency() == null ? inv.currency() : in.currency());
    // Keep the rate it was entered at unless the currency changes.
    BigDecimal fxRate = code.equals(inv.currency()) ? inv.fxRate() : fx.rateToHome(code, LocalDate.now());
    long home = BigDecimal.valueOf(t.netCents() + t.taxCents()).multiply(fxRate).setScale(0, RoundingMode.HALF_UP).longValueExact();
    LocalDate issued = in.issuedOn() == null ? inv.issuedOn() : in.issuedOn();
    try {
      jdbc.sql("""
          update invoices set po_id = ?, number = ?, amount_cents = ?, due_on = ?, note = ?, currency = ?, fx_rate = ?, tax_rate_bp = ?, tax_cents = ?, home_amount_cents = ?, issued_on = ?
          where id = ?""")
          .params(in.poId(), number, t.netCents(), in.dueOn() == null ? inv.dueOn() : in.dueOn(), note(in.note()), code, fxRate, t.taxRateBp(), t.taxCents(), home, issued, id).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("invoice_exists", "That supplier's reference is already recorded against another of their invoices.");
    }
    if (!keepLines) {
      jdbc.sql("delete from invoice_lines where invoice_id = ?").param(id).update();
      writeInvoiceLines(id, lines);
    }
    audit.record("invoice.updated", "invoice", id, Map.of("number", number == null ? "" : number, "fromCents", inv.amountCents(), "amountCents", t.netCents()));
    return invoices();
  }

  private static String note(@Nullable String note) {
    return Text.optional(note, 1000, "Keep the note under 1,000 characters.");
  }

  /** paidOn, method and reference: for paid; paidOn is today when left out. */
  public List<Invoice> setInvoiceStatus(UUID id, String status, @Nullable String note, @Nullable LocalDate paidOn, @Nullable String paymentMethod, @Nullable String paymentReference) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    var inv = invoice(id);
    String why = note(note);
    switch (status) {
      case "approved" -> {
        if (!"received".equals(inv.status()) && !"disputed".equals(inv.status())) throw ApiException.conflict("bad_transition", "Only a received or disputed invoice can be approved.");
        if (inv.poId() != null) {
          String poStatus = jdbc.sql("select status from purchase_orders where id = ?").param(inv.poId()).query(String.class).single();
          if (!INVOICEABLE.contains(poStatus)) throw ApiException.conflict("order_not_approved", "The purchase order hasn't been approved.");
          if (inv.overOrder()) throw ApiException.conflict("over_order", "The invoices for this order add up to more than the order.");
        }
      }
      case "paid" -> {
        if (!"approved".equals(inv.status())) throw ApiException.conflict("not_approved", "Approve the invoice before paying it.");
        if (paidOn != null && paidOn.isAfter(LocalDate.now())) throw ApiException.badRequest("bad_date", "The payment date can't be in the future.");
      }
      case "disputed" -> {
        if ("paid".equals(inv.status())) throw ApiException.conflict("bad_transition", "A paid invoice can't be disputed.");
      }
      default -> throw ApiException.badRequest("bad_status", "Choose approved, paid or disputed.");
    }
    if ("paid".equals(status)) {
      jdbc.sql("update invoices set status = 'paid', note = case when ? = '' then note else ? end, paid_on = ?, payment_method = ?, payment_reference = ? where id = ?")
          .params(why, why, paidOn == null ? LocalDate.now() : paidOn, Text.optional(paymentMethod, 40, "Keep the payment method under 40 characters."),
              Text.optional(paymentReference, 120, "Keep the reference under 120 characters."), id).update();
    } else {
      jdbc.sql("update invoices set status = ?, note = case when ? = '' then note else ? end, paid_on = null where id = ?").params(status, why, why, id).update();
    }
    audit.record("invoice." + status, "invoice", id, Map.of("number", inv.reference()));
    return invoices();
  }
}
