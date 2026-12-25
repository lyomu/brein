package com.companybrain.operations;

import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What needs the signed-in person across Operations (ADR 0023): one approvals inbox (leave, expenses,
 * and through {@link ApprovalSubjects} purchase orders and invoices) and the landing page that gathers
 * it with requests to work, reviews to write, one-to-ones coming up, their own open asks, and who's out.
 * Every list comes from the service that owns it, so the same rules on who sees what apply.
 */
@Service
@Transactional(readOnly = true)
public class OperationsOverview {
  static final int LIMIT = 10;
  private final ServiceDesk desk;
  private final Lifecycle lifecycle;
  private final Finance finance;
  private final TeamLeave teamLeave;
  private final FxRates fx;
  private final ObjectProvider<ApprovalSubjects> others;

  OperationsOverview(ServiceDesk desk, Lifecycle lifecycle, Finance finance, TeamLeave teamLeave, FxRates fx, ObjectProvider<ApprovalSubjects> others) {
    this.desk = desk;
    this.lifecycle = lifecycle;
    this.finance = finance;
    this.teamLeave = teamLeave;
    this.fx = fx;
    this.others = others;
  }

  /**
   * One thing waiting for the person's decision. Amounts are cents: amountCents in currency, homeAmountCents
   * in the home currency. steps is the approval chain for expenses and orders, empty otherwise.
   */
  public record ApprovalItem(@Schema(allowableValues = {"leave", "expense", "order", "invoice"}) String kind, UUID id, String title, String detail, String requesterName,
      @Nullable Long amountCents, @Nullable String currency, @Nullable Long homeAmountCents, Instant at, String link,
      @Schema(allowableValues = {"owner", "finance", "manager"}) @Nullable String waitingOn, List<ApprovalChain.ApprovalStep> steps) {}

  /** The Operations landing page: what needs the person now, then their own open asks. Each list is short. */
  public record OperationsHome(List<ApprovalItem> approvals, ServiceDesk.DeskQueueCounts queueCounts, List<ServiceDesk.Request> assignedRequests,
      List<ServiceDesk.Request> overdueRequests, List<ServiceDesk.Request> myRequests, List<Lifecycle.Review> reviewsToWrite,
      List<Lifecycle.OneOnOne> upcomingOneOnOnes, List<Lifecycle.Leave> myLeave, List<Finance.Expense> myExpenses,
      List<TeamLeave.TeamLeaveEntry> outThisWeek, String homeCurrency) {}

  public List<ApprovalItem> approvals() {
    var out = new ArrayList<ApprovalItem>();
    for (var l : lifecycle.leaveRequests()) {
      if (!l.canDecide()) continue;
      out.add(new ApprovalItem("leave", l.id(), l.personName() + " asks for " + l.type(), l.from() + " to " + l.to() + " · " + l.days() + (l.days() == 1 ? " day" : " days"),
          l.personName(), null, null, null, l.from().atStartOfDay(ZoneId.of("UTC")).toInstant(), "/operations/people/leave", null, List.of()));
    }
    for (var e : finance.expenses()) {
      if (!e.canDecide()) continue;
      out.add(new ApprovalItem("expense", e.id(), e.requesterName() + " asks to spend on " + e.category(), e.description().isBlank() ? (e.budgetName() == null ? "No budget" : e.budgetName()) : e.description(),
          e.requesterName(), e.amountCents(), e.currency(), e.homeAmountCents(), e.requestedAt(), "/operations/finance/expenses/" + e.id(), e.waitingOn(),
          finance.expenseDetail(e.id()).steps()));
    }
    others.orderedStream().forEach(s -> out.addAll(s.approvals()));
    out.sort(Comparator.comparing(ApprovalItem::at).reversed());
    return out;
  }

  public OperationsHome home() {
    UUID me = CurrentUser.require().membershipId();
    LocalDate today = LocalDate.now();
    LocalDate monday = today.with(DayOfWeek.MONDAY);
    var approvals = approvals();
    var reviews = lifecycle.reviews().stream().filter(r -> r.mine() && "pending".equals(r.status()) && "open".equals(r.cycleStatus())).limit(LIMIT).toList();
    var oneOnOnes = lifecycle.oneOnOnes().stream().filter(o -> !o.scheduledFor().isBefore(today) && !o.scheduledFor().isAfter(today.plusDays(7)))
        .sorted(Comparator.comparing(Lifecycle.OneOnOne::scheduledFor)).limit(LIMIT).toList();
    var leave = lifecycle.leaveRequests().stream().filter(l -> l.personId().equals(me) && ("pending".equals(l.status()) || ("approved".equals(l.status()) && !l.to().isBefore(today))))
        .sorted(Comparator.comparing(Lifecycle.Leave::from)).limit(LIMIT).toList();
    var expenses = finance.expenses().stream().filter(e -> e.requesterId().equals(me) && ("pending".equals(e.status()) || "approved".equals(e.status()))).limit(LIMIT).toList();
    var mine = desk.mine().stream().filter(r -> List.of("open", "in_progress", "waiting").contains(r.status())).limit(LIMIT).toList();
    return new OperationsHome(approvals.stream().limit(LIMIT * 2L).toList(), desk.queueCounts(), desk.queue("mine", null, null, null, null).stream().limit(LIMIT).toList(),
        desk.queue("overdue", null, null, null, null).stream().limit(LIMIT).toList(), mine, reviews, oneOnOnes, leave, expenses,
        teamLeave.whosOut(monday, monday.plusDays(6)), fx.homeCurrency());
  }
}
