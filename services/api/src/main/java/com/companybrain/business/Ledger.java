package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.operations.Finance;
import com.companybrain.operations.FxRates;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Csv;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The accounting export (ADR 0034): invoices received and expenses paid between two days, one row each,
 * in the columns bills and journal imports expect (date, reference, party, account, net, tax, gross,
 * currency, rate and the home amount). Disputed invoices are left out. Finance only; every export is audited.
 */
@Service
@Transactional
public class Ledger {
  static final int MAX_DAYS = 400;
  private final JdbcClient jdbc;
  private final Access access;
  private final Finance finance;
  private final FxRates fx;
  private final AuditLog audit;

  Ledger(JdbcClient jdbc, Access access, Finance finance, FxRates fx, AuditLog audit) {
    this.jdbc = jdbc;
    this.access = access;
    this.finance = finance;
    this.fx = fx;
    this.audit = audit;
  }

  /** One row of the export. */
  record Row(LocalDate date, String reference, String type, String party, String account, String description, long netCents, long taxCents, long grossCents,
      String currency, BigDecimal rate, long homeCents, String status) {}

  List<Row> rows(LocalDate from, LocalDate to) {
    var out = new ArrayList<Row>(jdbc.sql("""
            select i.created_at::date, i.reference, v.name, coalesce(c.code, ''), coalesce(p.description, ''), i.amount_cents, i.tax_cents, i.currency, i.fx_rate, i.home_amount_cents,
                   i.status, p.reference, i.number
            from invoices i join vendors v on v.id = i.vendor_id left join purchase_orders p on p.id = i.po_id left join cost_centres c on c.id = p.cost_centre_id
            where i.status <> 'disputed' and i.created_at::date between ? and ? order by i.created_at""").params(from, to)
        .query((rs, n) -> {
          long net = rs.getLong(6);
          long tax = rs.getLong(7);
          String po = rs.getString(12);
          String what = rs.getString(5).isBlank() ? "" : (po == null ? "" : po + " ") + rs.getString(5);
          // Our number is the reference; the supplier's own number stays beside it for matching their statement.
          String theirs = rs.getString(13);
          if (theirs != null && !theirs.isBlank()) what = what.isBlank() ? "Supplier ref " + theirs : what + " · supplier ref " + theirs;
          return new Row(rs.getObject(1, LocalDate.class), rs.getString(2), "bill", rs.getString(3), rs.getString(4), what, net, tax, net + tax, rs.getString(8), rs.getBigDecimal(9),
              rs.getLong(10), rs.getString(11));
        }).list());
    for (var e : finance.paidForLedger(from, to)) {
      out.add(new Row(e.paidOn(), "EXP-" + e.id().toString().substring(0, 8), "expense", e.requesterName(), e.budgetName() == null ? e.category() : e.budgetName() + " / " + e.category(),
          e.description(), e.amountCents() - e.taxCents(), e.taxCents(), e.amountCents(), e.currency(), e.fxRate(), e.homeAmountCents(), "paid"));
    }
    out.sort(Comparator.comparing(Row::date).thenComparing(Row::reference));
    return out;
  }

  public String csv(LocalDate from, LocalDate to) {
    UUID me = access.me();
    access.require(me, Permissions.FINANCE_MANAGE);
    if (from == null || to == null || to.isBefore(from) || ChronoUnit.DAYS.between(from, to) > MAX_DAYS) throw ApiException.badRequest("bad_range", "Choose a range of up to about a year, the end not before the start.");
    String home = fx.homeCurrency();
    var lines = rows(from, to).stream().map(r -> Csv.line(r.date(), r.reference(), r.type(), r.party(), r.account(), r.description(), Csv.money(r.netCents()), Csv.money(r.taxCents()),
        Csv.money(r.grossCents()), r.currency(), r.rate().stripTrailingZeros().toPlainString(), Csv.money(r.homeCents()), r.status())).toList();
    audit.record("ledger.exported", "export", "ledger", Map.of("from", from.toString(), "to", to.toString(), "rows", lines.size()));
    return Csv.of("Date,Reference,Type,Party,Account,Description,Net,Tax,Gross,Currency,Rate,Amount (" + home + "),Status\r\n", lines);
  }
}
