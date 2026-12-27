package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.operations.FxRates;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Invoices to customers (ADR 0047). One is drafted from an accepted quote (its lines are copied), from a
 * contract (one line for its value) or from nothing, and edited only while it is a draft. Issuing fixes it and
 * gives it a due date; then it is paid or, if it was sent by mistake, made void. Money is worked out per line
 * exactly as on quotes ({@link Quotes}); the total is kept on the invoice so lists and customer figures are cheap.
 * Like quotes, invoices are for people who work in the CRM.
 */
@Service
@Transactional
public class Invoices {
  static final int DEFAULT_DUE_DAYS = 30;
  private static final ZoneId UTC = ZoneId.of("UTC");
  private final JdbcClient jdbc;
  private final Access access;
  private final AuditLog audit;
  private final Crm crm;
  private final FxRates fx;
  private final Quotes quotes;
  private final DocumentNumbers numbers;

  Invoices(JdbcClient jdbc, Access access, AuditLog audit, Crm crm, FxRates fx, Quotes quotes, DocumentNumbers numbers) {
    this.numbers = numbers;
    this.quotes = quotes;
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.crm = crm;
    this.fx = fx;
  }

  public record CrmInvoiceLine(UUID id, @Nullable UUID productId, String description, BigDecimal quantity, long unitPriceCents, int discountBp, long totalCents) {}

  /** overdue: issued and past its due date. */
  public record CrmInvoiceSummary(UUID id, int number, String title, @Schema(allowableValues = {"draft", "issued", "paid", "void"}) String status, boolean overdue,
      UUID customerId, String customerName, @Nullable UUID quoteId, @Nullable Integer quoteNumber, @Nullable UUID contractId, @Nullable String contractTitle,
      @Nullable LocalDate issuedOn, @Nullable LocalDate dueOn, @Nullable LocalDate paidOn, String currency, long totalCents, LocalDate createdOn, String reference,
      @Nullable String quoteReference) {}

  /** Who the invoice is addressed to: the customer's main contact and its own details. */
  public record BillTo(String name, String email, String phone, String address, @Nullable String contactName, @Nullable String contactEmail) {}

  public record CrmInvoice(UUID id, int number, String title, @Schema(allowableValues = {"draft", "issued", "paid", "void"}) String status, boolean overdue,
      UUID customerId, String customerName, BillTo billTo, @Nullable UUID quoteId, @Nullable Integer quoteNumber, @Nullable UUID contractId, @Nullable String contractTitle,
      @Nullable UUID opportunityId, @Nullable String opportunityName, @Nullable LocalDate issuedOn, @Nullable LocalDate dueOn, @Nullable LocalDate paidOn, String paymentReference,
      String currency, int taxRateBp, String notes, String terms, List<CrmInvoiceLine> lines, long subtotalCents, long discountCents, long taxCents, long totalCents,
      String createdByName, LocalDate createdOn, String reference, @Nullable String quoteReference) {}

  /** Where a new draft comes from: an accepted quote, a contract, or just a customer. */
  public record NewCrmInvoice(@Nullable UUID customerId, @Nullable UUID quoteId, @Nullable UUID contractId) {}

  /** taxRateBp: none when left out. currency: the home currency when left out. */
  public record CrmInvoiceInput(@Nullable String title, @Nullable LocalDate issuedOn, @Nullable LocalDate dueOn, @Nullable String currency, @Nullable Integer taxRateBp,
      @Nullable String notes, @Nullable String terms, @Nullable List<Quotes.LineInput> lines) {}

  /** paidOn: today when left out. */
  public record CrmInvoicePayment(@Nullable LocalDate paidOn, @Nullable String reference) {}

  private UUID guard() {
    UUID me = access.me();
    access.require(me, Permissions.CRM_MANAGE);
    return me;
  }

  private static LocalDate today() {
    return LocalDate.now(UTC);
  }

  // ---- Reading --------------------------------------------------------------------------------------

  private static final String SUMMARY = """
      select v.id, v.number, v.title, v.status, v.status = 'issued' and v.due_on < current_date, c.id, c.name, v.quote_id, q.number, v.contract_id, k.title,
             v.issued_on, v.due_on, v.paid_on, v.currency, v.total_cents, v.created_at::date, v.reference, q.reference
      from crm_invoices v join crm_customers c on c.id = v.customer_id left join crm_quotes q on q.id = v.quote_id left join crm_contracts k on k.id = v.contract_id
      """;

  /** Every invoice, or one customer's, or those made from one opportunity's quotes. */
  @Transactional(readOnly = true)
  public List<CrmInvoiceSummary> invoices(@Nullable UUID customerId, @Nullable UUID opportunityId) {
    guard();
    return jdbc.sql(SUMMARY + """
            where (cast(? as uuid) is null or c.id = ?) and (cast(? as uuid) is null or q.opportunity_id = ?)
            order by v.created_at desc""").params(customerId, customerId, opportunityId, opportunityId)
        .query((rs, n) -> new CrmInvoiceSummary(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getBoolean(5), rs.getObject(6, UUID.class),
            rs.getString(7), rs.getObject(8, UUID.class), rs.getObject(9, Integer.class), rs.getObject(10, UUID.class), rs.getString(11), rs.getObject(12, LocalDate.class),
            rs.getObject(13, LocalDate.class), rs.getObject(14, LocalDate.class), rs.getString(15), rs.getLong(16), rs.getObject(17, LocalDate.class), rs.getString(18),
            rs.getString(19))).list();
  }

  @Transactional(readOnly = true)
  public CrmInvoice invoice(UUID id) {
    guard();
    var lines = jdbc.sql("select id, product_id, description, quantity, unit_price_cents, discount_bp from crm_invoice_lines where invoice_id = ? order by position, id").param(id)
        .query((rs, n) -> new CrmInvoiceLine(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getBigDecimal(4).stripTrailingZeros(), rs.getLong(5),
            rs.getInt(6), Quotes.lineTotal(rs.getBigDecimal(4), rs.getLong(5), rs.getInt(6)))).list();
    long subtotal = 0;
    long net = 0;
    for (var l : lines) {
      subtotal += Quotes.gross(l.quantity(), l.unitPriceCents());
      net += l.totalCents();
    }
    final long sub = subtotal;
    final long netTotal = net;
    return jdbc.sql("""
            select v.id, v.number, v.title, v.status, v.status = 'issued' and v.due_on < current_date, c.id, c.name, c.email, c.phone, c.address, ct.name, ct.email,
                   v.quote_id, q.number, v.contract_id, k.title, o.id, o.name, v.issued_on, v.due_on, v.paid_on, v.payment_reference, v.currency, v.tax_rate_bp, v.notes, v.terms,
                   u.name, v.created_at::date, v.reference, q.reference
            from crm_invoices v join crm_customers c on c.id = v.customer_id
              left join crm_contacts ct on ct.customer_id = c.id and ct.is_main
              left join crm_quotes q on q.id = v.quote_id left join crm_opportunities o on o.id = q.opportunity_id
              left join crm_contracts k on k.id = v.contract_id
              join memberships m on m.id = v.created_by join users u on u.id = m.user_id
            where v.id = ?""").param(id)
        .query((rs, n) -> {
          long tax = Quotes.share(netTotal, rs.getInt(24));
          return new CrmInvoice(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getBoolean(5), rs.getObject(6, UUID.class), rs.getString(7),
              new BillTo(rs.getString(7), rs.getString(8), rs.getString(9), rs.getString(10), rs.getString(11), rs.getString(12)),
              rs.getObject(13, UUID.class), rs.getObject(14, Integer.class), rs.getObject(15, UUID.class), rs.getString(16), rs.getObject(17, UUID.class), rs.getString(18),
              rs.getObject(19, LocalDate.class), rs.getObject(20, LocalDate.class), rs.getObject(21, LocalDate.class), rs.getString(22), rs.getString(23), rs.getInt(24),
              rs.getString(25), rs.getString(26), lines, sub, sub - netTotal, tax, netTotal + tax, rs.getString(27), rs.getObject(28, LocalDate.class), rs.getString(29), rs.getString(30));
        }).optional().orElseThrow(() -> ApiException.notFound("That invoice doesn't exist."));
  }

  // ---- Drafting -------------------------------------------------------------------------------------

  /** A new draft from an accepted quote, a contract, or for a customer with nothing on it yet. */
  public CrmInvoice create(NewCrmInvoice from) {
    UUID me = guard();
    UUID customerId;
    UUID quoteId = null;
    UUID contractId = null;
    String title;
    int taxRateBp = 0;
    String terms = "";
    var lines = new ArrayList<Quotes.LineInput>();
    if (from.quoteId() != null) {
      var q = quotes.quote(from.quoteId());
      if (!"accepted".equals(q.status())) throw ApiException.conflict("not_accepted", "Only an accepted quote can be invoiced.");
      customerId = q.customerId();
      quoteId = q.id();
      title = q.title();
      taxRateBp = q.taxRateBp();
      terms = q.terms();
      for (var l : q.lines()) lines.add(new Quotes.LineInput(l.productId(), l.description(), l.quantity(), l.unitPriceCents(), l.discountBp()));
    } else if (from.contractId() != null) {
      var k = crm.contract(from.contractId());
      if ("terminated".equals(k.status())) throw ApiException.conflict("terminated", "A terminated contract can't be invoiced.");
      customerId = k.customerId();
      contractId = k.id();
      title = k.title();
      String period = k.startsOn() != null && k.endsOn() != null ? " (" + k.startsOn() + " to " + k.endsOn() + ")" : "";
      lines.add(new Quotes.LineInput(null, (k.title() + period).length() > 300 ? k.title() : k.title() + period, BigDecimal.ONE, k.valueCents(), 0));
    } else if (from.customerId() != null) {
      customerId = from.customerId();
      title = "Invoice";
    } else {
      throw ApiException.badRequest("bad_invoice", "Choose a customer, an accepted quote or a contract to invoice.");
    }
    Crm.requireOpen(crm.customer(customerId));
    UUID tenant = TenantContext.require();
    // The workspace's numbering (ADR 0047 update): the counter moves on in one statement, so no two invoices share a number.
    var taken = numbers.next("invoice", today());
    int number = taken.value();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
        insert into crm_invoices (id, tenant_id, number, reference, customer_id, quote_id, contract_id, title, currency, tax_rate_bp, terms, created_by)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, tenant, number, taken.reference(), customerId, quoteId, contractId, title(title), fx.homeCurrency(), taxRateBp, terms, me).update();
    writeLines(id, lines);
    audit.record("crm_invoice.created", "crm_invoice", id, Map.of("number", taken.reference(), "from", quoteId != null ? "quote" : contractId != null ? "contract" : "blank"));
    return invoice(id);
  }

  /** Replaces a draft's details and lines. */
  public CrmInvoice update(UUID id, CrmInvoiceInput in) {
    guard();
    requireStatus(id, "draft", "Only a draft can change. Make it void and draft a new one instead.");
    String currency = in.currency() == null || in.currency().isBlank() ? fx.homeCurrency() : in.currency().strip().toUpperCase(Locale.ROOT);
    if (!currency.matches("[A-Z]{3}")) throw ApiException.badRequest("bad_currency", "Choose a currency from the list.");
    if (in.issuedOn() != null && in.dueOn() != null && in.dueOn().isBefore(in.issuedOn())) throw ApiException.badRequest("bad_dates", "The due date is before the issue date.");
    jdbc.sql("update crm_invoices set title = ?, issued_on = ?, due_on = ?, currency = ?, tax_rate_bp = ?, notes = ?, terms = ? where id = ?")
        .params(title(in.title()), in.issuedOn(), in.dueOn(), currency, Quotes.taxRate(in.taxRateBp() == null ? 0 : in.taxRateBp()), Quotes.notes(in.notes()),
            Quotes.terms(in.terms()), id).update();
    jdbc.sql("delete from crm_invoice_lines where invoice_id = ?").param(id).update();
    writeLines(id, in.lines());
    var v = invoice(id);
    audit.record("crm_invoice.updated", "crm_invoice", id, Map.of("totalCents", v.totalCents()));
    return v;
  }

  private static String title(@Nullable String t) {
    return Text.required(t, 160, "bad_invoice", "Give the invoice a title under 160 characters.");
  }

  /** Writes the lines and keeps the invoice's total in step with them. */
  private void writeLines(UUID invoiceId, @Nullable List<Quotes.LineInput> lines) {
    UUID tenant = TenantContext.require();
    var checked = Quotes.checkLines(jdbc, lines, "invoice");
    long net = 0;
    for (int i = 0; i < checked.size(); i++) {
      var l = checked.get(i);
      net += l.totalCents();
      jdbc.sql("insert into crm_invoice_lines (id, tenant_id, invoice_id, product_id, description, quantity, unit_price_cents, discount_bp, position) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, invoiceId, l.productId(), l.description(), l.quantity(), l.unitPriceCents(), l.discountBp(), i).update();
    }
    int rate = jdbc.sql("select tax_rate_bp from crm_invoices where id = ?").param(invoiceId).query(Integer.class).single();
    jdbc.sql("update crm_invoices set total_cents = ? where id = ?").params(net + Quotes.share(net, rate), invoiceId).update();
  }

  private String requireStatus(UUID id, String wanted, String message) {
    String status = jdbc.sql("select status from crm_invoices where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That invoice doesn't exist."));
    if (!wanted.equals(status)) throw ApiException.conflict("bad_status", message);
    return status;
  }

  // ---- After the draft ------------------------------------------------------------------------------

  /** Fixes a draft: it is dated today unless it has a date, and falls due 30 days later unless it has a due date. */
  public CrmInvoice issue(UUID id) {
    guard();
    requireStatus(id, "draft", "Only a draft can be issued.");
    var v = invoice(id);
    if (v.lines().isEmpty() || v.totalCents() <= 0) throw ApiException.badRequest("no_lines", "Add at least one line with a price before issuing.");
    Crm.requireOpen(crm.customer(v.customerId()));
    LocalDate issued = v.issuedOn() == null ? today() : v.issuedOn();
    LocalDate due = v.dueOn() == null ? issued.plusDays(DEFAULT_DUE_DAYS) : v.dueOn();
    if (due.isBefore(issued)) throw ApiException.badRequest("bad_dates", "The due date is before the issue date.");
    jdbc.sql("update crm_invoices set status = 'issued', issued_on = ?, due_on = ? where id = ?").params(issued, due, id).update();
    audit.record("crm_invoice.issued", "crm_invoice", id, Map.of("number", v.reference(), "totalCents", v.totalCents()));
    return invoice(id);
  }

  public CrmInvoice pay(UUID id, CrmInvoicePayment p) {
    guard();
    requireStatus(id, "issued", "Only an issued invoice can be paid.");
    LocalDate on = p == null || p.paidOn() == null ? today() : p.paidOn();
    if (on.isAfter(today())) throw ApiException.badRequest("bad_date", "The payment date can't be in the future.");
    var v = invoice(id);
    if (v.issuedOn() != null && on.isBefore(v.issuedOn())) throw ApiException.badRequest("bad_date", "The payment date is before the invoice was issued.");
    jdbc.sql("update crm_invoices set status = 'paid', paid_on = ?, payment_reference = ? where id = ?")
        .params(on, Text.optional(p == null ? null : p.reference(), 120, "Keep the reference under 120 characters."), id).update();
    audit.record("crm_invoice.paid", "crm_invoice", id, Map.of("number", v.reference(), "totalCents", v.totalCents()));
    return invoice(id);
  }

  /** An issued invoice sent by mistake. It stays on record, counting for nothing. */
  public CrmInvoice voidInvoice(UUID id) {
    guard();
    requireStatus(id, "issued", "Only an issued invoice that isn't paid can be made void.");
    jdbc.sql("update crm_invoices set status = 'void' where id = ?").param(id).update();
    audit.record("crm_invoice.void", "crm_invoice", id, Map.of());
    return invoice(id);
  }

  /** Only a draft can be removed: what was issued stays on record. */
  public void delete(UUID id) {
    guard();
    requireStatus(id, "draft", "Only a draft can be removed. Make an issued invoice void instead.");
    jdbc.sql("delete from crm_invoices where id = ?").param(id).update();
    audit.record("crm_invoice.deleted", "crm_invoice", id, Map.of());
  }
}
