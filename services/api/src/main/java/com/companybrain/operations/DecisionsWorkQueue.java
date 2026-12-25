package com.companybrain.operations;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import com.companybrain.shared.CurrentUser;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Leave and expense requests the person can decide, for the Inbox and Reviews (ADR 0038). The
 * conditions match {@link Lifecycle#decideLeave} and {@link Finance#decideExpense}: never your own
 * request; leave goes to its approver or a manager; an expense goes to whoever its approval chain waits
 * for ({@link ApprovalChain}), and an owner who isn't a manager only while it stays within the budget.
 */
@Component
class DecisionsWorkQueue implements WorkQueueSource {
  private static final String LEAVE_WHERE = """
       l.status = 'pending' and l.person_id <> :me and (l.approver_id = :me or :manager)""";
  private static final String EXPENSE_WHERE = " e.status = 'pending' and e.requester_id <> :me and" + ApprovalChain.decidableSql(ApprovalChain.EXPENSE, "e.id", "b.owner_id")
      + """
       and (:manager or b.id is null or b.owner_id <> :me or not
         (b.amount_cents - (select coalesce(sum(x.home_amount_cents), 0) from expense_requests x where x.budget_id = b.id and x.status in ('approved', 'paid'))
          < e.home_amount_cents))""";

  private final JdbcClient jdbc;
  private final Staff staff;

  DecisionsWorkQueue(JdbcClient jdbc, Staff staff) {
    this.jdbc = jdbc;
    this.staff = staff;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    UUID me = CurrentUser.require().membershipId();
    boolean manager = staff.manages(me);
    boolean finance = staff.financeManages(me);
    var out = new ArrayList<WorkItem>();
    out.addAll(jdbc.sql("""
            select l.id, u.name, t.name, l.from_date, l.to_date, l.days, l.created_at
            from leave_requests l join leave_types t on t.id = l.leave_type_id
            join memberships m on m.id = l.person_id join users u on u.id = m.user_id
            where""" + " " + LEAVE_WHERE + " order by l.created_at desc limit :lim")
        .param("me", me).param("manager", manager).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.APPROVAL, "leave", rs.getObject(1, UUID.class),
            rs.getString(2) + " asks for " + rs.getString(3).toLowerCase(java.util.Locale.ROOT).replaceFirst("\\s+leave$", "") + " leave",
            rs.getObject(4, LocalDate.class) + " to " + rs.getObject(5, LocalDate.class) + " · " + rs.getInt(6) + (rs.getInt(6) == 1 ? " day" : " days"),
            "/operations/people/leave", rs.getObject(7, OffsetDateTime.class).toInstant(), null))
        .list());
    out.addAll(jdbc.sql("""
            select e.id, u.name, e.amount_cents, e.category, b.name, e.created_at, e.currency
            from expense_requests e join memberships m on m.id = e.requester_id join users u on u.id = m.user_id
            left join budgets b on b.id = e.budget_id
            where""" + " " + EXPENSE_WHERE + " order by e.created_at desc limit :lim")
        .param("me", me).param("manager", manager).param("finance", finance).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.APPROVAL, "expense", rs.getObject(1, UUID.class),
            rs.getString(2) + " asks to spend " + money(rs.getLong(3)) + " " + rs.getString(7),
            rs.getString(4) + (rs.getString(5) == null ? "" : " · " + rs.getString(5)),
            "/operations/finance/expenses/" + rs.getObject(1, UUID.class), rs.getObject(6, OffsetDateTime.class).toInstant(), null))
        .list());
    return out.stream().sorted(Comparator.comparing(WorkItem::at).reversed()).limit(limit).toList();
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    UUID me = CurrentUser.require().membershipId();
    boolean manager = staff.manages(me);
    boolean finance = staff.financeManages(me);
    int leave = jdbc.sql("select count(*) from leave_requests l where " + LEAVE_WHERE)
        .param("me", me).param("manager", manager).query(Integer.class).single();
    int expenses = jdbc.sql("select count(*) from expense_requests e left join budgets b on b.id = e.budget_id where " + EXPENSE_WHERE)
        .param("me", me).param("manager", manager).param("finance", finance).query(Integer.class).single();
    return Map.of(WorkItem.APPROVAL, leave + expenses);
  }

  private static String money(long cents) {
    return String.format(java.util.Locale.ROOT, "%d.%02d", cents / 100, cents % 100);
  }
}
