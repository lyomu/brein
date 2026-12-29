package com.companybrain.operations;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Service requests, leave and expense claims for the assistant's actions (AA-1 part 4, ADR 0054). Each
 * call goes through the same service as the screen, as the signed-in person, so the approvals these
 * areas already have still decide: the AI's card only sends the request in the person's name.
 * Amounts and currency are the person's; conversion and checks are the services'.
 */
@Service
@Transactional
public class OperationsForAi {
  /** What a change made: its id, a sentence for the card, and where to open it. */
  public record Made(UUID id, String message, String link) {}

  private final ServiceDesk desk;
  private final Lifecycle lifecycle;
  private final Finance finance;
  private final Staff staff;

  OperationsForAi(ServiceDesk desk, Lifecycle lifecycle, Finance finance, Staff staff) {
    this.desk = desk;
    this.lifecycle = lifecycle;
    this.finance = finance;
    this.staff = staff;
  }

  /** Requests, leave and claims are for members; guests and people from other companies are refused. */
  @Transactional(readOnly = true)
  public void requireMember() {
    if (!staff.isMember(CurrentUser.require().membershipId())) throw ApiException.forbidden("Requests, leave and expenses are for members of the workspace.");
  }

  // ---- Service requests ---------------------------------------------------------------------------

  private ServiceDesk.Form form(UUID formId) {
    return desk.forms().stream().filter(f -> f.id().equals(formId) && f.published()).findFirst()
        .orElseThrow(() -> ApiException.notFound("That form doesn't exist."));
  }

  /** The published forms with each field's key, type and options, so nothing is guessed. */
  @Transactional(readOnly = true)
  public String findForms() {
    requireMember();
    var forms = desk.forms().stream().filter(ServiceDesk.Form::published).toList();
    if (forms.isEmpty()) return "The workspace has no request forms yet.";
    var sb = new StringBuilder();
    for (var f : forms) {
      sb.append(f.id()).append(": ").append(f.name()).append(" (").append(f.category()).append(')');
      if (!f.description().isBlank()) sb.append(". ").append(f.description());
      sb.append("\n");
      for (var x : f.fields()) {
        sb.append("  - ").append(x.key()).append(": ").append(x.label()).append(", ").append(x.type()).append(x.required() ? ", required" : ", optional");
        if (!x.options().isEmpty()) sb.append(", one of ").append(String.join(" | ", x.options()));
        sb.append("\n");
      }
    }
    return sb.toString();
  }

  @Transactional(readOnly = true)
  public String formLabel(UUID formId) {
    return form(formId).name();
  }

  /** The answers with each field's label, in the form's order, for the card. */
  @Transactional(readOnly = true)
  public String answersLabel(UUID formId, Map<String, String> answers) {
    var sb = new StringBuilder();
    for (var x : form(formId).fields()) {
      String v = answers.get(x.key());
      if (v != null && !v.isBlank()) sb.append(x.label()).append(": ").append(v.strip()).append("\n");
    }
    return sb.toString().strip();
  }

  /** Refuses answers the form would refuse: unknown keys, missing required fields, a choice not on the list. */
  @Transactional(readOnly = true)
  public void checkAnswers(UUID formId, Map<String, String> answers) {
    requireMember();
    var f = form(formId);
    var keys = f.fields().stream().map(ServiceDesk.FormField::key).toList();
    for (String k : answers.keySet()) if (!keys.contains(k)) throw ApiException.badRequest("bad_field", "The form " + f.name() + " has no field " + k + ".");
    for (var x : f.fields()) {
      String v = answers.get(x.key());
      if (x.required() && (v == null || v.isBlank())) throw ApiException.badRequest("missing_field", x.label() + " is required.");
      if (v != null && !v.isBlank() && "select".equals(x.type()) && !x.options().contains(v.strip())) {
        throw ApiException.badRequest("bad_option", "Choose one of the options for " + x.label() + ".");
      }
    }
  }

  public Made submitRequest(UUID formId, Map<String, String> answers, @Nullable String priority) {
    var r = desk.submit(formId, answers, priority);
    return new Made(r.id(), "Request \"" + r.title() + "\" sent. The service desk handles it from here.", "/operations/requests/" + r.id());
  }

  // ---- Leave --------------------------------------------------------------------------------------

  /** Leave types with the days left this year. */
  @Transactional(readOnly = true)
  public String findLeaveTypes() {
    requireMember();
    var balances = lifecycle.balances();
    if (balances.isEmpty()) return "The workspace has no leave types yet.";
    var sb = new StringBuilder();
    for (var b : balances) sb.append(b.typeId()).append(": ").append(b.type()).append(", ").append(b.remaining()).append(" days left this year\n");
    return sb.toString();
  }

  @Transactional(readOnly = true)
  public String leaveTypeLabel(UUID typeId) {
    return lifecycle.leaveTypes().stream().filter(t -> t.id().equals(typeId)).findFirst().map(Lifecycle.LeaveType::name)
        .orElseThrow(() -> ApiException.notFound("That leave type doesn't exist."));
  }

  /** Refuses what the leave screen would: dates, working days and the days left. */
  @Transactional(readOnly = true)
  public void checkLeave(UUID typeId, LocalDate from, LocalDate to) {
    requireMember();
    leaveTypeLabel(typeId);
    if (to.isBefore(from)) throw ApiException.badRequest("bad_dates", "The end is before the start.");
    int days = Lifecycle.workingDays(from, to);
    if (days < 1) throw ApiException.badRequest("no_working_days", "That range has no working days.");
    var left = lifecycle.balances().stream().filter(b -> b.typeId().equals(typeId)).findFirst().map(Lifecycle.Balance::remaining).orElse(0);
    if (days > left) throw ApiException.conflict("not_enough_leave", "Only " + left + " days are left of that leave.");
  }

  public static int workingDays(LocalDate from, LocalDate to) {
    return Lifecycle.workingDays(from, to);
  }

  public Made requestLeave(UUID typeId, LocalDate from, LocalDate to, @Nullable String reason) {
    var l = lifecycle.requestLeave(typeId, from, to, reason);
    return new Made(l.id(), "Asked for " + l.days() + (l.days() == 1 ? " day" : " days") + " of " + l.type() + ", " + l.from() + " to " + l.to()
        + ". It waits for your manager's decision.", "/operations/people/leave");
  }

  public void cancelLeave(UUID id) {
    lifecycle.cancelLeave(id);
  }

  // ---- Expenses -----------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public String findBudgets() {
    requireMember();
    var list = finance.budgets().stream().filter(b -> b.year() == LocalDate.now().getYear()).toList();
    if (list.isEmpty()) return "No budgets this year. A claim can be made without one.";
    var sb = new StringBuilder();
    for (var b : list) sb.append(b.id()).append(": ").append(b.name()).append(", owned by ").append(b.ownerName()).append("\n");
    return sb.toString();
  }

  @Transactional(readOnly = true)
  public String budgetLabel(UUID budgetId) {
    return finance.budgets().stream().filter(b -> b.id().equals(budgetId)).findFirst().map(Finance.Budget::name)
        .orElseThrow(() -> ApiException.notFound("That budget doesn't exist."));
  }

  /** Sends a claim through the expense approvals; the amount is converted to the home currency by the rates service. */
  public Made requestExpense(@Nullable UUID budgetId, long amountCents, @Nullable String currency, String category, @Nullable String merchant,
      @Nullable String description, @Nullable LocalDate spentOn) {
    var e = finance.requestExpense(new Finance.ExpenseInput(budgetId, currency, spentOn, merchant, description, null, amountCents, category, null));
    return new Made(e.id(), "Claim for " + money(e.amountCents()) + " " + e.currency() + " sent for approval. Add the receipt on its page.",
        "/operations/finance/expenses/" + e.id());
  }

  public void withdrawExpense(UUID id) {
    finance.withdrawExpense(id);
  }

  static String money(long cents) {
    return String.format("%d.%02d", cents / 100, Math.abs(cents % 100));
  }
}
