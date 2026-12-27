package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Products and quotes (ADR 0043). A quote belongs to an opportunity and is edited only while it is a draft;
 * once sent it is a record of what was offered. Accepting one sets the deal's value to the quote's total.
 * A line copies a product's name and price when it is added, so later price changes don't alter quotes.
 * Money is worked out per line and rounded half up to the cent; the web works it out the same way.
 */
@Service
@Transactional
public class Quotes {
  static final int MAX_LINES = 100;
  private static final BigDecimal MAX_QUANTITY = new BigDecimal("9999999999.99");
  private final JdbcClient jdbc;
  private final Access access;
  private final AuditLog audit;
  private final Crm crm;
  private final DocumentNumbers numbers;

  Quotes(JdbcClient jdbc, Access access, AuditLog audit, Crm crm, DocumentNumbers numbers) {
    this.numbers = numbers;
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.crm = crm;
  }

  /** used: on at least one quote, so it can be made inactive but not removed. */
  /** unit: what one of it is, such as seat or hour. taxRateBp: the tax rate it is usually sold at. */
  public record Product(UUID id, String name, String code, String description, long unitPriceCents, boolean active, boolean used, String unit, int taxRateBp) {}

  public record QuoteLine(UUID id, @Nullable UUID productId, String description, BigDecimal quantity, long unitPriceCents, int discountBp, long totalCents) {}

  public record QuoteSummary(UUID id, int number, String title, @Schema(allowableValues = {"draft", "sent", "accepted", "declined", "expired"}) String status,
      UUID opportunityId, String opportunityName, UUID customerId, String customerName, @Nullable LocalDate validUntil, long totalCents, LocalDate createdOn, String reference) {}

  public record Recipient(String name, String email, String jobTitle) {}

  public record Quote(UUID id, int number, String title, @Schema(allowableValues = {"draft", "sent", "accepted", "declined", "expired"}) String status,
      UUID opportunityId, String opportunityName, @Schema(allowableValues = {"prospecting", "proposal", "negotiation", "won", "lost"}) String opportunityStage,
      UUID customerId, String customerName, @Nullable Recipient recipient, @Nullable LocalDate validUntil, int taxRateBp, String notes, String terms,
      List<QuoteLine> lines, long subtotalCents, long discountCents, long taxCents, long totalCents,
      String createdByName, LocalDate createdOn, @Nullable Instant sentAt, @Nullable Instant decidedAt, String reference) {}

  /** discountBp: none when left out. */
  public record LineInput(@Nullable UUID productId, @Nullable String description, @Nullable BigDecimal quantity, long unitPriceCents, @Nullable Integer discountBp) {
    int discount() {
      return discountBp == null ? 0 : discountBp;
    }
  }

  /** taxRateBp: no tax when left out. */
  public record QuoteInput(@Nullable String title, @Nullable LocalDate validUntil, @Nullable Integer taxRateBp, @Nullable String notes, @Nullable String terms, @Nullable List<LineInput> lines) {
    int tax() {
      return taxRateBp == null ? 0 : taxRateBp;
    }
  }

  private UUID guard() {
    UUID me = access.me();
    access.require(me, Permissions.CRM_MANAGE);
    return me;
  }

  // ---- Money ---------------------------------------------------------------------------------------

  /** A line's price before discount, rounded half up to the cent. */
  static long gross(BigDecimal quantity, long unitPriceCents) {
    return quantity.multiply(BigDecimal.valueOf(unitPriceCents)).setScale(0, RoundingMode.HALF_UP).longValueExact();
  }

  static long share(long cents, int basisPoints) {
    return BigDecimal.valueOf(cents).multiply(BigDecimal.valueOf(basisPoints)).divide(BigDecimal.valueOf(10_000), 0, RoundingMode.HALF_UP).longValueExact();
  }

  static long lineTotal(BigDecimal quantity, long unitPriceCents, int discountBp) {
    long g = gross(quantity, unitPriceCents);
    return g - share(g, discountBp);
  }

  // ---- Products ------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Product> products() {
    guard();
    return jdbc.sql("""
            select p.id, p.name, p.code, p.description, p.unit_price_cents, p.active,
                   exists (select 1 from crm_quote_lines l where l.product_id = p.id) or exists (select 1 from crm_invoice_lines l where l.product_id = p.id), p.unit, p.tax_rate_bp
            from crm_products p order by p.active desc, lower(p.name)""")
        .query((rs, n) -> new Product(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getBoolean(6), rs.getBoolean(7),
            rs.getString(8), rs.getInt(9))).list();
  }

  /** Adds a product, or changes the one with this id. */
  public List<Product> saveProduct(@Nullable UUID id, String name, @Nullable String code, @Nullable String description, long unitPriceCents, boolean active,
      @Nullable String unit, @Nullable Integer taxRateBp) {
    guard();
    String u = Text.optional(unit, 30, "Keep the unit under 30 characters.");
    int tax = taxRate(taxRateBp == null ? 0 : taxRateBp);
    String n = Text.required(name, 120, "bad_product", "Give the product a name under 120 characters.");
    String c = Text.optional(code, 40, "Keep the code under 40 characters.");
    String d = Text.optional(description, 1000, "Keep the description under 1,000 characters.");
    if (unitPriceCents < 0) throw ApiException.badRequest("bad_price", "The price can't be negative.");
    try {
      if (id == null) {
        UUID made = UUID.randomUUID();
        jdbc.sql("insert into crm_products (id, tenant_id, name, code, description, unit_price_cents, active, unit, tax_rate_bp) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .params(made, TenantContext.require(), n, c, d, unitPriceCents, active, u, tax).update();
        audit.record("product.created", "crm_product", made, Map.of("name", n, "unitPriceCents", unitPriceCents));
      } else {
        if (jdbc.sql("update crm_products set name = ?, code = ?, description = ?, unit_price_cents = ?, active = ?, unit = ?, tax_rate_bp = ? where id = ?")
            .params(n, c, d, unitPriceCents, active, u, tax, id).update() == 0) {
          throw ApiException.notFound("That product doesn't exist.");
        }
        audit.record("product.updated", "crm_product", id, Map.of("name", n, "unitPriceCents", unitPriceCents, "active", active));
      }
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("product_exists", "A product with that name already exists.");
    }
    return products();
  }

  /** Only a product no quote uses can be removed; otherwise make it inactive. */
  public List<Product> deleteProduct(UUID id) {
    guard();
    var p = products().stream().filter(x -> x.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That product doesn't exist."));
    if (p.used()) throw ApiException.conflict("product_used", "Quotes use " + p.name() + ", so it stays. Make it inactive instead.");
    jdbc.sql("delete from crm_products where id = ?").param(id).update();
    audit.record("product.deleted", "crm_product", id, Map.of("name", p.name()));
    return products();
  }

  // ---- Quotes --------------------------------------------------------------------------------------

  private static final String STATUS = "case when q.status = 'sent' and q.valid_until < current_date then 'expired' else q.status end";

  /** Every quote, or one deal's or one customer's. */
  @Transactional(readOnly = true)
  public List<QuoteSummary> quotes(@Nullable UUID opportunityId, @Nullable UUID customerId) {
    guard();
    return jdbc.sql("""
            select q.id, q.number, q.title, %s, o.id, o.name, c.id, c.name, q.valid_until, q.created_at::date, q.tax_rate_bp,
                   coalesce((select array_agg(l.quantity::text || ':' || l.unit_price_cents || ':' || l.discount_bp) from crm_quote_lines l where l.quote_id = q.id), '{}'), q.reference
            from crm_quotes q join crm_opportunities o on o.id = q.opportunity_id join crm_customers c on c.id = o.customer_id
            where (cast(? as uuid) is null or o.id = ?) and (cast(? as uuid) is null or c.id = ?)
            order by q.created_at desc""".formatted(STATUS)).params(opportunityId, opportunityId, customerId, customerId)
        .query((rs, n) -> {
          long net = 0;
          for (String l : (String[]) rs.getArray(12).getArray()) {
            String[] p = l.split(":");
            net += lineTotal(new BigDecimal(p[0]), Long.parseLong(p[1]), Integer.parseInt(p[2]));
          }
          long total = net + share(net, rs.getInt(11));
          return new QuoteSummary(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6), rs.getObject(7, UUID.class),
              rs.getString(8), rs.getObject(9, LocalDate.class), total, rs.getObject(10, LocalDate.class), rs.getString(13));
        }).list();
  }

  @Transactional(readOnly = true)
  public Quote quote(UUID id) {
    guard();
    var lines = jdbc.sql("select id, product_id, description, quantity, unit_price_cents, discount_bp from crm_quote_lines where quote_id = ? order by position, id").param(id)
        .query((rs, n) -> new QuoteLine(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getBigDecimal(4).stripTrailingZeros(), rs.getLong(5), rs.getInt(6),
            lineTotal(rs.getBigDecimal(4), rs.getLong(5), rs.getInt(6)))).list();
    long subtotal = 0;
    long net = 0;
    for (var l : lines) {
      subtotal += gross(l.quantity(), l.unitPriceCents());
      net += l.totalCents();
    }
    final long sub = subtotal;
    final long netTotal = net;
    return jdbc.sql("""
            select q.id, q.number, q.title, %s, o.id, o.name, o.stage, c.id, c.name, q.valid_until, q.tax_rate_bp, q.notes, q.terms, u.name, q.created_at::date, q.sent_at, q.decided_at,
                   k.name, k.email, k.job_title, q.reference
            from crm_quotes q join crm_opportunities o on o.id = q.opportunity_id join crm_customers c on c.id = o.customer_id
              join memberships m on m.id = q.created_by join users u on u.id = m.user_id
              left join crm_contacts k on k.customer_id = c.id and k.is_main
            where q.id = ?""".formatted(STATUS)).param(id)
        .query((rs, n) -> {
          long tax = share(netTotal, rs.getInt(11));
          return new Quote(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6), rs.getString(7),
              rs.getObject(8, UUID.class), rs.getString(9), rs.getString(18) == null ? null : new Recipient(rs.getString(18), rs.getString(19), rs.getString(20)),
              rs.getObject(10, LocalDate.class), rs.getInt(11), rs.getString(12), rs.getString(13), lines, sub, sub - netTotal, tax, netTotal + tax,
              rs.getString(14), rs.getObject(15, LocalDate.class), instant(rs.getObject(16, OffsetDateTime.class)), instant(rs.getObject(17, OffsetDateTime.class)), rs.getString(21));
        }).optional().orElseThrow(() -> ApiException.notFound("That quote doesn't exist."));
  }

  private static @Nullable Instant instant(@Nullable OffsetDateTime t) {
    return t == null ? null : t.toInstant();
  }

  /** A new draft on an open deal. Without input it is named after the deal and valid for 30 days. */
  public Quote create(UUID opportunityId, @Nullable QuoteInput input) {
    UUID me = guard();
    var o = crm.opportunity(opportunityId);
    if (!Crm.OPEN_STAGES.contains(o.stage())) throw ApiException.conflict("deal_closed", "That opportunity is " + o.stage() + ". Reopen it to quote again.");
    Crm.requireOpen(crm.customer(o.customerId()));
    var in = input == null ? new QuoteInput(o.name(), LocalDate.now().plusDays(30), 0, null, null, List.of()) : input;
    UUID id = UUID.randomUUID();
    UUID tenant = TenantContext.require();
    // The workspace's numbering (ADR 0047 update): the counter moves on in one statement, so no two quotes share a number.
    var taken = numbers.next("quote", LocalDate.now());
    int number = taken.value();
    jdbc.sql("insert into crm_quotes (id, tenant_id, opportunity_id, number, reference, title, valid_until, tax_rate_bp, notes, terms, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, tenant, opportunityId, number, taken.reference(), title(in.title() == null || in.title().isBlank() ? o.name() : in.title()), in.validUntil(), taxRate(in.tax()),
            notes(in.notes()), terms(in.terms()), me).update();
    writeLines(id, in.lines());
    audit.record("quote.created", "crm_quote", id, Map.of("number", taken.reference(), "opportunity", opportunityId.toString()));
    return quote(id);
  }

  /** Replaces a draft's details and lines. */
  public Quote update(UUID id, QuoteInput in) {
    guard();
    requireDraft(id);
    jdbc.sql("update crm_quotes set title = ?, valid_until = ?, tax_rate_bp = ?, notes = ?, terms = ? where id = ?")
        .params(title(in.title()), in.validUntil(), taxRate(in.tax()), notes(in.notes()), terms(in.terms()), id).update();
    jdbc.sql("delete from crm_quote_lines where quote_id = ?").param(id).update();
    writeLines(id, in.lines());
    var q = quote(id);
    audit.record("quote.updated", "crm_quote", id, Map.of("totalCents", q.totalCents()));
    return q;
  }

  private static String title(@Nullable String t) {
    return Text.required(t, 160, "bad_quote", "Give the quote a title under 160 characters.");
  }

  static int taxRate(int bp) {
    if (bp < 0 || bp > 10_000) throw ApiException.badRequest("bad_tax", "The tax rate is between 0 and 100%.");
    return bp;
  }

  static String notes(@Nullable String v) {
    return Text.optional(v, 5000, "Keep the notes under 5,000 characters.");
  }

  static String terms(@Nullable String v) {
    return Text.optional(v, 5000, "Keep the terms under 5,000 characters.");
  }

  /** A line checked and ready to store; a product's name stands in for an empty description. */
  record CheckedLine(@Nullable UUID productId, String description, BigDecimal quantity, long unitPriceCents, int discountBp) {
    long totalCents() {
      return lineTotal(quantity, unitPriceCents, discountBp);
    }
  }

  /** Checks lines for a quote or an invoice (what names it in the message). */
  static List<CheckedLine> checkLines(JdbcClient jdbc, @Nullable List<LineInput> lines, String what) {
    if (lines == null) return List.of();
    if (lines.size() > MAX_LINES) throw ApiException.badRequest("too_many_lines", "A " + what + " holds up to " + MAX_LINES + " lines.");
    var out = new ArrayList<CheckedLine>();
    for (int i = 0; i < lines.size(); i++) {
      var l = lines.get(i);
      String where = "Line " + (i + 1) + ": ";
      String description = l.description() == null ? "" : l.description().strip();
      if (l.productId() != null) {
        String name = jdbc.sql("select name from crm_products where id = ?").param(l.productId()).query(String.class).optional()
            .orElseThrow(() -> ApiException.badRequest("bad_product", where + "that product doesn't exist."));
        if (description.isEmpty()) description = name;
      }
      if (description.isEmpty() || description.length() > 300) throw ApiException.badRequest("bad_line", where + "describe it in under 300 characters.");
      BigDecimal q = l.quantity();
      if (q == null || q.signum() <= 0 || q.compareTo(MAX_QUANTITY) > 0 || q.stripTrailingZeros().scale() > 2) {
        throw ApiException.badRequest("bad_quantity", where + "the quantity is a positive number with at most two decimals.");
      }
      if (l.unitPriceCents() < 0) throw ApiException.badRequest("bad_price", where + "the price can't be negative.");
      if (l.discount() < 0 || l.discount() > 10_000) throw ApiException.badRequest("bad_discount", where + "the discount is between 0 and 100%.");
      out.add(new CheckedLine(l.productId(), description, q, l.unitPriceCents(), l.discount()));
    }
    return out;
  }

  private void writeLines(UUID quoteId, @Nullable List<LineInput> lines) {
    UUID tenant = TenantContext.require();
    var checked = checkLines(jdbc, lines, "quote");
    for (int i = 0; i < checked.size(); i++) {
      var l = checked.get(i);
      jdbc.sql("insert into crm_quote_lines (id, tenant_id, quote_id, product_id, description, quantity, unit_price_cents, discount_bp, position) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, quoteId, l.productId(), l.description(), l.quantity(), l.unitPriceCents(), l.discountBp(), i).update();
    }
  }

  /** The stored status, refusing anything but a draft. */
  private void requireDraft(UUID id) {
    String status = storedStatus(id);
    if (!"draft".equals(status)) throw ApiException.conflict("not_draft", "Only a draft can change. Revise the quote to make a new draft.");
  }

  private String storedStatus(UUID id) {
    return jdbc.sql("select status from crm_quotes where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That quote doesn't exist."));
  }

  /** Marks a draft as sent to the customer. A deal still prospecting moves on to proposal. */
  public Quote send(UUID id) {
    guard();
    requireDraft(id);
    var q = quote(id);
    if (q.lines().isEmpty()) throw ApiException.badRequest("no_lines", "Add at least one line before sending.");
    if (q.validUntil() == null || q.validUntil().isBefore(LocalDate.now())) throw ApiException.badRequest("bad_valid_until", "Set a valid-until date that hasn't passed.");
    if (!Crm.OPEN_STAGES.contains(q.opportunityStage())) throw ApiException.conflict("deal_closed", "That opportunity is " + q.opportunityStage() + ".");
    jdbc.sql("update crm_quotes set status = 'sent', sent_at = now() where id = ?").param(id).update();
    audit.record("quote.sent", "crm_quote", id, Map.of("number", q.reference(), "totalCents", q.totalCents()));
    if ("prospecting".equals(q.opportunityStage())) crm.setStage(q.opportunityId(), "proposal");
    return quote(id);
  }

  /**
   * The customer agreed. The deal's value becomes the quote's total and the deal's other open quotes are
   * declined. With markWon the deal is won too, which drafts its contract at that value.
   */
  public Quote accept(UUID id, boolean markWon) {
    guard();
    var q = quote(id);
    if ("expired".equals(q.status())) throw ApiException.conflict("expired", "This quote has expired. Revise it and send it again.");
    if (!"sent".equals(q.status())) throw ApiException.conflict("not_sent", "Only a sent quote can be accepted.");
    if (!Crm.OPEN_STAGES.contains(q.opportunityStage())) throw ApiException.conflict("deal_closed", "That opportunity is " + q.opportunityStage() + ".");
    jdbc.sql("update crm_quotes set status = 'declined', decided_at = now() where opportunity_id = ? and id <> ? and status = 'sent'").params(q.opportunityId(), id).update();
    jdbc.sql("update crm_quotes set status = 'accepted', decided_at = now() where id = ?").param(id).update();
    jdbc.sql("update crm_opportunities set amount_cents = ? where id = ?").params(q.totalCents(), q.opportunityId()).update();
    audit.record("quote.accepted", "crm_quote", id, Map.of("number", q.reference(), "totalCents", q.totalCents()));
    if (markWon) crm.setStage(q.opportunityId(), "won");
    return quote(id);
  }

  public Quote decline(UUID id) {
    guard();
    var q = quote(id);
    if (!"sent".equals(q.status()) && !"expired".equals(q.status())) throw ApiException.conflict("not_sent", "Only a sent quote can be declined.");
    jdbc.sql("update crm_quotes set status = 'declined', decided_at = now() where id = ?").param(id).update();
    audit.record("quote.declined", "crm_quote", id, Map.of("number", q.reference()));
    return quote(id);
  }

  /** A new draft copied from this quote, to change and send again. */
  public Quote revise(UUID id) {
    guard();
    var q = quote(id);
    LocalDate valid = q.validUntil() == null || q.validUntil().isBefore(LocalDate.now()) ? LocalDate.now().plusDays(30) : q.validUntil();
    var lines = new ArrayList<LineInput>();
    for (var l : q.lines()) lines.add(new LineInput(l.productId(), l.description(), l.quantity(), l.unitPriceCents(), l.discountBp()));
    var copy = create(q.opportunityId(), new QuoteInput(q.title(), valid, q.taxRateBp(), q.notes(), q.terms(), lines));
    audit.record("quote.revised", "crm_quote", id, Map.of("into", copy.reference()));
    return copy;
  }

  /** Only a draft can be removed: what was sent stays on record. */
  public void delete(UUID id) {
    guard();
    requireDraft(id);
    jdbc.sql("delete from crm_quotes where id = ?").param(id).update();
    audit.record("quote.deleted", "crm_quote", id, Map.of());
  }
}
