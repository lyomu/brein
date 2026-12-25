package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Csv;
import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Where the money goes in one year (ADR 0040), for finance. "Ordered" is purchase orders that were
 * approved; "invoiced" is every invoice received; "paid" is the part already paid. All in the home
 * currency, tax included. An invoice belongs to the cost centre of its order, so one without an order is
 * counted under "No cost centre".
 */
@Service
@Transactional
public class Spending {
  private final JdbcClient jdbc;
  private final Access access;
  private final Procurement procurement;
  private final AuditLog audit;

  Spending(JdbcClient jdbc, Access access, Procurement procurement, AuditLog audit) {
    this.jdbc = jdbc;
    this.access = access;
    this.procurement = procurement;
    this.audit = audit;
  }

  public record Line(@Nullable UUID id, String name, @Nullable Long budgetCents, long orderedCents, long invoicedCents, long paidCents) {}

  public record Month(int month, long invoicedCents, long paidCents) {}

  public record Summary(int year, long orderedCents, long invoicedCents, long paidCents, List<Line> byCostCentre, List<Line> byDepartment, List<Line> byVendor, List<Month> byMonth) {}

  /** Orders and invoices of one year as rows of (cost centre, vendor, ordered, invoiced, paid). */
  private static final String ROWS = """
      with money as (
        select p.cost_centre_id as centre, p.vendor_id as vendor, p.home_amount_cents as ordered, 0::bigint as invoiced, 0::bigint as paid
        from purchase_orders p where p.status in ('approved', 'received', 'closed') and extract(year from p.created_at) = :year
        union all
        select p.cost_centre_id, i.vendor_id, 0, i.home_amount_cents, case when i.status = 'paid' then i.home_amount_cents else 0 end
        from invoices i left join purchase_orders p on p.id = i.po_id where extract(year from i.created_at) = :year)
      """;

  private List<Line> lines(int year, String select) {
    return jdbc.sql(ROWS + select).param("year", year)
        .query((rs, n) -> new Line(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, Long.class), rs.getLong(4), rs.getLong(5), rs.getLong(6))).list();
  }

  @Transactional(readOnly = true)
  public Summary summary(@Nullable Integer year) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    int y = year == null ? LocalDate.now().getYear() : year;
    if (y < 2000 || y > 2200) throw ApiException.badRequest("bad_year", "Choose a year.");
    var centres = lines(y, """
        select c.id, coalesce(c.code || ' ' || c.name, 'No cost centre'), c.yearly_budget_cents, coalesce(sum(m.ordered), 0)::bigint, coalesce(sum(m.invoiced), 0)::bigint, coalesce(sum(m.paid), 0)::bigint
        from cost_centres c full join money m on m.centre = c.id
        where c.active or m.vendor is not null group by c.id, c.code, c.name, c.yearly_budget_cents order by c.code nulls last""");
    var departments = lines(y, """
        , centre as (
          select c.id, c.department_id, c.yearly_budget_cents, sum(m.ordered) as ordered, sum(m.invoiced) as invoiced, sum(m.paid) as paid
          from cost_centres c full join money m on m.centre = c.id where c.active or m.vendor is not null group by c.id, c.department_id, c.yearly_budget_cents)
        select d.id, coalesce(d.name, 'No department'), sum(x.yearly_budget_cents)::bigint, coalesce(sum(x.ordered), 0)::bigint, coalesce(sum(x.invoiced), 0)::bigint, coalesce(sum(x.paid), 0)::bigint
        from centre x left join departments d on d.id = x.department_id group by d.id, d.name order by d.name nulls last""");
    var vendors = lines(y, """
        select v.id, v.name, null::bigint, sum(m.ordered)::bigint, sum(m.invoiced)::bigint, sum(m.paid)::bigint
        from money m join vendors v on v.id = m.vendor group by v.id, v.name order by sum(m.invoiced) desc, lower(v.name)""");
    var months = jdbc.sql("""
            select g.month, coalesce(sum(i.home_amount_cents), 0)::bigint, coalesce(sum(i.home_amount_cents) filter (where i.status = 'paid'), 0)::bigint
            from generate_series(1, 12) as g (month) left join invoices i on extract(month from i.created_at) = g.month and extract(year from i.created_at) = :year
            group by g.month order by g.month""").param("year", y).query((rs, n) -> new Month(rs.getInt(1), rs.getLong(2), rs.getLong(3))).list();
    return new Summary(y, centres.stream().mapToLong(Line::orderedCents).sum(), centres.stream().mapToLong(Line::invoicedCents).sum(), centres.stream().mapToLong(Line::paidCents).sum(),
        centres, departments, vendors, months);
  }

  /** One list as CSV, for finance only. Every export leaves an audit row. */
  public String export(String what, @Nullable Integer year) {
    access.require(access.me(), Permissions.FINANCE_MANAGE);
    String csv = switch (what) {
      case "orders" -> Csv.of("Number,Vendor,Cost centre,Description,Net,Tax,Currency,Home amount,Status,Requested by,Requested on,Invoiced\r\n", procurement.orders().stream()
          .map(o -> Csv.line("PO-" + o.number(), o.vendorName(), o.costCentreName(), o.description(), Csv.money(o.amountCents()), Csv.money(o.taxCents()), o.currency(), Csv.money(o.homeAmountCents()),
              o.status(), o.requesterName(), o.requestedOn(), Csv.money(o.invoicedCents()))).toList());
      case "invoices" -> Csv.of("Number,Vendor,Order,Net,Tax,Currency,Home amount,Status,Received on,Due on,Paid on,Note\r\n", procurement.invoices().stream()
          .map(i -> Csv.line(i.number(), i.vendorName(), i.poNumber() == null ? "" : "PO-" + i.poNumber(), Csv.money(i.amountCents()), Csv.money(i.taxCents()), i.currency(), Csv.money(i.homeAmountCents()),
              i.status(), i.receivedOn(), i.dueOn(), i.paidOn(), i.note())).toList());
      case "spending" -> Csv.of("Cost centre,Budget,Ordered,Invoiced,Paid\r\n", summary(year).byCostCentre().stream()
          .map(l -> Csv.line(l.name(), l.budgetCents() == null ? null : Csv.money(l.budgetCents()), Csv.money(l.orderedCents()), Csv.money(l.invoicedCents()), Csv.money(l.paidCents()))).toList());
      default -> throw ApiException.notFound("There is no export of that kind.");
    };
    audit.record("procurement.exported", "export", what, Map.of());
    return csv;
  }
}
