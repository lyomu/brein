package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Numbers for business documents (ADR 0047 update): purchase orders, supplier invoices (bills), quotes and invoices
 * to customers. Each type has a format such as {@code INV-{YYYY}-{SEQ:4}} and a counter per period; taking a number
 * moves the counter on in one statement, so two people saving at once never get the same number, and a number is
 * never handed out twice, even after its document is deleted.
 *
 * <p>Placeholders: {@code {YYYY}} and {@code {YY}} the year, {@code {MM}} the month, {@code {SEQ}} the counter and
 * {@code {SEQ:n}} the counter padded to n digits. Everything else is kept as written.
 */
@Service
@Transactional
public class DocumentNumbers {
  /** The document types, in the order settings show them, with the format each starts with: the one used before formats existed. */
  static final Map<String, String> DEFAULTS = new LinkedHashMap<>();

  static {
    DEFAULTS.put("purchase_order", "PO-{SEQ}");
    DEFAULTS.put("bill", "BILL-{SEQ:4}");
    DEFAULTS.put("quote", "Q-{SEQ:4}");
    DEFAULTS.put("invoice", "INV-{SEQ:4}");
  }

  private static final Map<String, String> NAMES = Map.of("purchase_order", "Purchase orders", "bill", "Supplier invoices", "quote", "Quotes",
      "invoice", "Invoices to customers");
  private static final Pattern TOKEN = Pattern.compile("\\{(YYYY|YY|MM|SEQ(?::(\\d))?)\\}");
  private static final Pattern ALLOWED = Pattern.compile("[A-Za-z0-9 ._/#-]*");

  private final JdbcClient jdbc;
  private final Access access;
  private final AuditLog audit;

  DocumentNumbers(JdbcClient jdbc, Access access, AuditLog audit) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
  }

  /** A document type's numbering: its format, when it starts again, the number the next document gets, and an example. */
  public record DocumentFormat(@Schema(allowableValues = {"purchase_order", "bill", "quote", "invoice"}) String docType, String name, String format,
      @Schema(allowableValues = {"never", "yearly", "monthly"}) String reset, int nextValue, String nextNumber) {}

  /** nextValue: only to move the current period's counter forward, for example to carry on from another system. */
  public record DocumentFormatChange(String format, @Schema(allowableValues = {"never", "yearly", "monthly"}) String reset, @Nullable Integer nextValue) {}

  /** A number taken for a new document: the counter value and the number as shown. */
  public record Taken(int value, String reference) {}

  private record Format(String format, String reset) {}

  private static void type(String docType) {
    if (!DEFAULTS.containsKey(docType)) throw ApiException.notFound("There's no document type called " + docType + ".");
  }

  private Format format(String docType) {
    return jdbc.sql("select format, reset from document_formats where doc_type = ?").param(docType)
        .query((rs, n) -> new Format(rs.getString(1), rs.getString(2))).optional().orElse(new Format(DEFAULTS.get(docType), "never"));
  }

  static String period(String reset, LocalDate on) {
    return switch (reset) {
      case "yearly" -> String.valueOf(on.getYear());
      case "monthly" -> "%04d-%02d".formatted(on.getYear(), on.getMonthValue());
      default -> "";
    };
  }

  /** The number as shown for a counter value on a day. */
  static String render(String format, int value, LocalDate on) {
    Matcher m = TOKEN.matcher(format);
    var out = new StringBuilder();
    while (m.find()) {
      String t = m.group(1);
      String v = switch (t) {
        case "YYYY" -> String.valueOf(on.getYear());
        case "YY" -> "%02d".formatted(on.getYear() % 100);
        case "MM" -> "%02d".formatted(on.getMonthValue());
        default -> m.group(2) == null ? String.valueOf(value) : ("%0" + m.group(2) + "d").formatted(value);
      };
      m.appendReplacement(out, Matcher.quoteReplacement(v));
    }
    m.appendTail(out);
    return out.toString();
  }

  /** Checks a format: one counter, known placeholders, and plain characters around them. */
  static String check(@Nullable String format) {
    String f = format == null ? "" : format.strip();
    if (f.isEmpty() || f.length() > 60) throw ApiException.badRequest("bad_format", "Give a format of up to 60 characters, such as INV-{YYYY}-{SEQ:4}.");
    int seq = 0;
    Matcher m = TOKEN.matcher(f);
    while (m.find()) if (m.group(1).startsWith("SEQ")) seq++;
    if (seq != 1) throw ApiException.badRequest("bad_format", "The format needs the counter exactly once: {SEQ}, or {SEQ:4} to pad it to four digits.");
    String rest = TOKEN.matcher(f).replaceAll("");
    if (rest.contains("{") || rest.contains("}")) throw ApiException.badRequest("bad_format", "Use only {YYYY}, {YY}, {MM}, {SEQ} or {SEQ:n} in braces.");
    if (!ALLOWED.matcher(rest).matches()) throw ApiException.badRequest("bad_format", "Use letters, digits, spaces and . _ / # - around the placeholders.");
    return f;
  }

  /**
   * Takes the next number for a new document dated {@code on}. The counter row is created if it is new and moved on in
   * the same statement, which locks it until the transaction ends; a number taken in a transaction that rolls back is
   * skipped, never reused.
   */
  public Taken next(String docType, LocalDate on) {
    type(docType);
    var f = format(docType);
    String period = period(f.reset(), on);
    int value = jdbc.sql("""
        insert into document_counters (tenant_id, doc_type, period, next_value) values (?, ?, ?, 2)
        on conflict (tenant_id, doc_type, period) do update set next_value = document_counters.next_value + 1
        returning next_value - 1""").params(TenantContext.require(), docType, period).query(Integer.class).single();
    return new Taken(value, render(f.format(), value, on));
  }

  private int peek(String docType, Format f, LocalDate on) {
    return jdbc.sql("select next_value from document_counters where doc_type = ? and period = ?").params(docType, period(f.reset(), on))
        .query(Integer.class).optional().orElse(1);
  }

  private DocumentFormat describe(String docType, LocalDate on) {
    var f = format(docType);
    int next = peek(docType, f, on);
    return new DocumentFormat(docType, NAMES.get(docType), f.format(), f.reset(), next, render(f.format(), next, on));
  }

  @Transactional(readOnly = true)
  public List<DocumentFormat> formats() {
    CurrentUser.require();
    LocalDate today = LocalDate.now();
    var out = new ArrayList<DocumentFormat>();
    for (String t : DEFAULTS.keySet()) out.add(describe(t, today));
    return out;
  }

  /** Changes a type's format. Documents already numbered keep their numbers. Finance or people who manage the organisation only. */
  public DocumentFormat update(String docType, DocumentFormatChange c) {
    type(docType);
    UUID me = CurrentUser.require().membershipId();
    if (!access.has(me, Permissions.FINANCE_MANAGE) && !access.has(me, Permissions.ORG_MANAGE)) {
      throw ApiException.forbidden("Only finance or admins can change how documents are numbered.");
    }
    String format = check(c.format());
    String reset = c.reset() == null ? "never" : c.reset();
    if (!List.of("never", "yearly", "monthly").contains(reset)) throw ApiException.badRequest("bad_reset", "Start again never, every year or every month.");
    if (!"never".equals(reset) && !format.contains("{YY")) {
      throw ApiException.badRequest("bad_format", "A counter that starts again each year or month needs the year in the format, or numbers would repeat.");
    }
    if ("monthly".equals(reset) && !format.contains("{MM}")) {
      throw ApiException.badRequest("bad_format", "A counter that starts again each month needs {MM} in the format, or numbers would repeat.");
    }
    var before = format(docType);
    jdbc.sql("""
        insert into document_formats (tenant_id, doc_type, format, reset, updated_by) values (?, ?, ?, ?, ?)
        on conflict (tenant_id, doc_type) do update set format = excluded.format, reset = excluded.reset, updated_by = excluded.updated_by, updated_at = now()""")
        .params(TenantContext.require(), docType, format, reset, me).update();
    LocalDate today = LocalDate.now();
    if (c.nextValue() != null) {
      String period = period(reset, today);
      int current = peek(docType, new Format(format, reset), today);
      if (c.nextValue() < current) throw ApiException.badRequest("bad_next", "The next number can only move forward: numbers already used can't be given out again.");
      jdbc.sql("""
          insert into document_counters (tenant_id, doc_type, period, next_value) values (?, ?, ?, ?)
          on conflict (tenant_id, doc_type, period) do update set next_value = excluded.next_value""")
          .params(TenantContext.require(), docType, period, c.nextValue()).update();
    }
    audit.record("document_numbering.updated", "document_format", docType,
        Map.of("format", format, "reset", reset, "fromFormat", before.format(), "nextValue", c.nextValue() == null ? "" : c.nextValue()));
    return describe(docType, today);
  }
}
