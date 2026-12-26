package com.companybrain.operations;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Service desk, lifecycle, assets and budgets (ADR 0023). */
@RestController
@RequestMapping("/api/v1/operations")
class OperationsController {
  private final ServiceDesk desk;
  private final Lifecycle lifecycle;
  private final Finance finance;
  private final AssetCare care;
  private final RequestAssist assist;
  private final TeamLeave teamLeave;
  private final FxRates fx;
  private final ApprovalChain chain;
  private final OperationsOverview overview;
  private final AssetDesk assetDesk;

  OperationsController(ServiceDesk desk, Lifecycle lifecycle, Finance finance, AssetCare care, RequestAssist assist, TeamLeave teamLeave, FxRates fx, ApprovalChain chain,
      OperationsOverview overview, AssetDesk assetDesk) {
    this.assetDesk = assetDesk;
    this.desk = desk;
    this.fx = fx;
    this.chain = chain;
    this.overview = overview;
    this.assist = assist;
    this.teamLeave = teamLeave;
    this.lifecycle = lifecycle;
    this.finance = finance;
    this.care = care;
  }

  record SaveForm(@NotBlank String name, @NotBlank String category, @Nullable String description, @NotNull List<ServiceDesk.FormField> fields,
      @Nullable Integer slaHours, @Nullable UUID handlerTeamId, boolean published) {}

  record Submit(@NotNull Map<String, String> data, @Nullable String priority) {}

  record UpdateRequest(@Nullable String status, @Nullable UUID assigneeId, @Nullable String priority, @Nullable Boolean unassign) {}

  record LifecycleItemRequest(@NotBlank String title, @Nullable UUID assigneeId, @Nullable LocalDate dueDate) {}

  /** A blank tag keeps the one it has. A condition given here is kept in the history like a change of condition. */
  record AssetUpdate(@NotBlank String name, @Nullable String tag, @NotBlank String category, @Nullable LocalDate purchasedOn, @Nullable Long costCents,
      @Nullable LocalDate warrantyUntil, @Nullable String notes, @Nullable String make, @Nullable String model, @Nullable String serial, @Nullable String location,
      @Nullable String condition, @Nullable String supplier) {
    Finance.AssetFields fields() {
      return new Finance.AssetFields(name, tag, category, make, model, serial, location, condition, supplier, purchasedOn, costCents, warrantyUntil, notes);
    }
  }

  record ConditionRequest(@NotBlank String condition, @Nullable String note) {}

  record NextTag(String tag) {}

  record AssetImport(@NotNull String csv, @Nullable Boolean check) {}

  record ReturnRequest(@Nullable List<UUID> assetIds, @Nullable List<UUID> licenceIds) {}

  record MaintenanceRequest(@NotBlank String title, @NotNull LocalDate dueOn, @Nullable Integer everyMonths) {}

  record MaintenanceDone(@Nullable LocalDate doneOn, @Nullable Long costCents, @Nullable String note) {}

  record LicenceUpdate(@NotBlank String name, @Nullable String vendor, int seats, @Nullable LocalDate renewsOn, @Nullable Long costCents, @Nullable String notes,
      @Nullable String billing, @Nullable Boolean costPerSeat, @Nullable String renewal) {
    Finance.LicenceFields fields() {
      return new Finance.LicenceFields(name, vendor, seats, renewsOn, costCents, notes, billing, costPerSeat, renewal);
    }
  }

  record OperationsBudgetUpdate(@NotBlank String name, @Nullable UUID departmentId, int year, long amountCents, @NotNull UUID ownerId) {}

  record Body(@NotBlank String body, @Nullable Boolean internal) {}

  record ReplyDraftRequest(@Nullable String instruction) {}

  record StartProcess(@NotNull UUID personId, @NotBlank String kind, @Nullable LocalDate startDate) {}

  record Tick(boolean done) {}

  record LeaveTypeRequest(@NotBlank String name, int daysPerYear) {}

  record LeaveRequest(@NotNull UUID typeId, @NotNull LocalDate from, @NotNull LocalDate to, @Nullable String reason) {}

  record Decide(boolean approve, @Nullable String note) {}

  record CycleRequest(@NotBlank String name, @NotNull LocalDate startsOn, @NotNull LocalDate endsOn, @Nullable List<Lifecycle.ReviewQuestion> questions, @Nullable Boolean selfReviews) {}

  record SubmitReview(@Nullable Integer rating, @Nullable String notes, @Nullable Map<String, String> answers) {}

  record ReviewDraft(@Nullable Map<String, String> answers, @Nullable Integer rating, @Nullable String notes) {}

  record PointRequest(@NotBlank String body) {}

  record PointPatch(@Nullable Boolean done, @Nullable String body) {}

  record PrivateNote(@Nullable String body) {}

  record OneOnOneRequest(@NotNull UUID reportId, @Nullable LocalDate scheduledFor, @Nullable String agenda) {}

  record OneOnOnePatch(@Nullable String agenda, @Nullable String notes) {}

  /** Only name is needed (category is device if left out); a blank tag gets the next one. personId or teamId hands it over straight away. */
  record AssetRequest(@NotBlank String name, @Nullable String tag, @Nullable String category, @Nullable LocalDate purchasedOn, @Nullable Long costCents,
      @Nullable String make, @Nullable String model, @Nullable String serial, @Nullable String location, @Nullable String condition, @Nullable String supplier,
      @Nullable LocalDate warrantyUntil, @Nullable String notes, @Nullable UUID personId, @Nullable UUID teamId) {
    Finance.AssetFields fields() {
      return new Finance.AssetFields(name, tag, category == null || category.isBlank() ? "device" : category, make, model, serial, location, condition, supplier, purchasedOn,
          costCents, warrantyUntil, notes);
    }
  }

  record AssignAsset(@Nullable UUID personId, @Nullable String status, @Nullable UUID teamId) {}

  record LicenceRequest(@NotBlank String name, @Nullable String vendor, int seats, @Nullable LocalDate renewsOn, @Nullable Long costCents, @Nullable String notes,
      @Nullable String billing, @Nullable Boolean costPerSeat, @Nullable String renewal) {
    Finance.LicenceFields fields() {
      return new Finance.LicenceFields(name, vendor, seats, renewsOn, costCents, notes, billing, costPerSeat, renewal);
    }
  }

  record Seat(@NotNull UUID personId) {}

  record BudgetRequest(@NotBlank String name, @Nullable UUID departmentId, int year, long amountCents, @Nullable UUID ownerId) {}

  /** Without lines, amountCents, category and taxCents make one line. */
  record ExpenseRequest(@Nullable UUID budgetId, @Nullable Long amountCents, @Nullable String category, @Nullable String description, @Nullable String currency, @Nullable Long taxCents,
      @Nullable LocalDate spentOn, @Nullable String merchant, @Nullable List<Finance.ExpenseLineInput> lines) {
    Finance.ExpenseInput input() {
      return new Finance.ExpenseInput(budgetId, currency, spentOn, merchant, description, lines, amountCents, category, taxCents);
    }
  }

  /** paidOn: today when left out. */
  record ExpensePaid(@Nullable LocalDate paidOn, @Nullable String reference) {}

  record HomeCurrencyRequest(@NotBlank String currency) {}

  record RateOverrideRequest(@NotBlank String currency, @NotNull java.math.BigDecimal rateToHome, @Nullable LocalDate fromDate) {}

  record TiersRequest(@NotNull List<ApprovalChain.ApprovalTier> tiers) {}

  // ---- Service desk ----

  @GetMapping("/forms")
  List<ServiceDesk.Form> forms() {
    return desk.forms();
  }

  @PostMapping("/forms")
  @ResponseStatus(HttpStatus.CREATED)
  ServiceDesk.Form createForm(@Valid @RequestBody SaveForm req) {
    return desk.saveForm(null, req.name(), req.category(), req.description(), req.fields(), req.slaHours(), req.handlerTeamId(), req.published());
  }

  @PutMapping("/forms/{id}")
  ServiceDesk.Form updateForm(@PathVariable UUID id, @Valid @RequestBody SaveForm req) {
    return desk.saveForm(id, req.name(), req.category(), req.description(), req.fields(), req.slaHours(), req.handlerTeamId(), req.published());
  }

  @PostMapping("/forms/{id}/submit")
  @ResponseStatus(HttpStatus.CREATED)
  ServiceDesk.Request submit(@PathVariable UUID id, @Valid @RequestBody Submit req) {
    return desk.submit(id, req.data(), req.priority());
  }

  @GetMapping("/requests/mine")
  List<ServiceDesk.Request> mine() {
    return desk.mine();
  }

  @GetMapping("/features")
  RequestAssist.OperationsFeatures features() {
    return assist.features();
  }

  @GetMapping("/requests/queue")
  List<ServiceDesk.Request> queue(@RequestParam(required = false) @Nullable String view, @RequestParam(required = false) @Nullable String q,
      @RequestParam(required = false) @Nullable UUID formId, @RequestParam(required = false) @Nullable String priority, @RequestParam(required = false) @Nullable UUID assigneeId) {
    return desk.queue(view, q, formId, priority, assigneeId);
  }

  @GetMapping("/requests/queue/counts")
  ServiceDesk.DeskQueueCounts queueCounts() {
    return desk.queueCounts();
  }

  @GetMapping("/requests/report")
  ServiceDesk.RequestReport requestReport(@RequestParam(defaultValue = "30") int days) {
    return desk.report(days);
  }

  @GetMapping("/requests/{id}")
  ServiceDesk.Request request(@PathVariable UUID id) {
    return desk.get(id);
  }

  @PatchMapping("/requests/{id}")
  ServiceDesk.Request updateRequest(@PathVariable UUID id, @Valid @RequestBody UpdateRequest req) {
    return desk.update(id, req.status(), req.assigneeId(), req.priority(), Boolean.TRUE.equals(req.unassign()));
  }

  @GetMapping("/requests/{id}/comments")
  List<ServiceDesk.Comment> comments(@PathVariable UUID id) {
    return desk.comments(id);
  }

  @PostMapping("/requests/{id}/comments")
  @ResponseStatus(HttpStatus.CREATED)
  List<ServiceDesk.Comment> comment(@PathVariable UUID id, @Valid @RequestBody Body req) {
    return desk.comment(id, req.body(), Boolean.TRUE.equals(req.internal()));
  }

  @GetMapping("/requests/{id}/timeline")
  List<ServiceDesk.DeskTimelineEntry> timeline(@PathVariable UUID id) {
    return desk.timeline(id);
  }

  @PostMapping("/requests/{id}/draft-reply")
  RequestAssist.DraftReply draftReply(@PathVariable UUID id, @Valid @RequestBody ReplyDraftRequest req) {
    return assist.draftReply(id, req.instruction());
  }

  // ---- Lifecycle ----

  @GetMapping("/lifecycle")
  List<Lifecycle.Process> processes() {
    return lifecycle.processes();
  }

  @PostMapping("/lifecycle")
  @ResponseStatus(HttpStatus.CREATED)
  Lifecycle.Process start(@Valid @RequestBody StartProcess req) {
    return lifecycle.start(req.personId(), req.kind(), req.startDate());
  }

  @PutMapping("/lifecycle/items/{id}")
  Lifecycle.Process tick(@PathVariable UUID id, @Valid @RequestBody Tick req) {
    return lifecycle.tick(id, req.done());
  }

  @PostMapping("/lifecycle/{id}/items")
  @ResponseStatus(HttpStatus.CREATED)
  Lifecycle.Process addLifecycleItem(@PathVariable UUID id, @Valid @RequestBody LifecycleItemRequest req) {
    return lifecycle.addItem(id, req.title(), req.assigneeId(), req.dueDate());
  }

  @DeleteMapping("/lifecycle/items/{id}")
  Lifecycle.Process deleteLifecycleItem(@PathVariable UUID id) {
    return lifecycle.deleteItem(id);
  }

  @PutMapping("/leave/types/{id}")
  List<Lifecycle.LeaveType> updateLeaveType(@PathVariable UUID id, @Valid @RequestBody LeaveTypeRequest req) {
    return lifecycle.updateLeaveType(id, req.name(), req.daysPerYear());
  }

  @PostMapping("/reviews/cycles/{id}/close")
  List<Lifecycle.Cycle> closeCycle(@PathVariable UUID id) {
    return lifecycle.closeCycle(id);
  }

  @GetMapping("/leave/types")
  List<Lifecycle.LeaveType> leaveTypes() {
    return lifecycle.leaveTypes();
  }

  @PostMapping("/leave/types")
  @ResponseStatus(HttpStatus.CREATED)
  List<Lifecycle.LeaveType> addLeaveType(@Valid @RequestBody LeaveTypeRequest req) {
    return lifecycle.addLeaveType(req.name(), req.daysPerYear());
  }

  @GetMapping("/leave/balances")
  List<Lifecycle.Balance> balances() {
    return lifecycle.balances();
  }

  @GetMapping("/leave/calendar")
  List<TeamLeave.TeamLeaveEntry> whosOut(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from, @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    return teamLeave.whosOut(from, to);
  }

  @GetMapping("/leave/balances/team")
  List<TeamLeave.TeamBalance> teamBalances(@RequestParam(required = false) @Nullable Integer year) {
    return teamLeave.teamBalances(year);
  }

  @GetMapping("/leave")
  List<Lifecycle.Leave> leave() {
    return lifecycle.leaveRequests();
  }

  @PostMapping("/leave")
  @ResponseStatus(HttpStatus.CREATED)
  Lifecycle.Leave requestLeave(@Valid @RequestBody LeaveRequest req) {
    return lifecycle.requestLeave(req.typeId(), req.from(), req.to(), req.reason());
  }

  @PostMapping("/leave/{id}/decision")
  Lifecycle.Leave decideLeave(@PathVariable UUID id, @Valid @RequestBody Decide req) {
    return lifecycle.decideLeave(id, req.approve(), req.note());
  }

  @PostMapping("/leave/{id}/cancel")
  Lifecycle.Leave cancelLeave(@PathVariable UUID id) {
    return lifecycle.cancelLeave(id);
  }

  @GetMapping("/reviews/cycles")
  List<Lifecycle.Cycle> cycles() {
    return lifecycle.cycles();
  }

  @PostMapping("/reviews/cycles")
  @ResponseStatus(HttpStatus.CREATED)
  Lifecycle.Cycle startCycle(@Valid @RequestBody CycleRequest req) {
    return lifecycle.startCycle(req.name(), req.startsOn(), req.endsOn(), req.questions(), Boolean.TRUE.equals(req.selfReviews()));
  }

  @GetMapping("/reviews")
  List<Lifecycle.Review> reviews() {
    return lifecycle.reviews();
  }

  @PostMapping("/reviews/{id}")
  List<Lifecycle.Review> submitReview(@PathVariable UUID id, @Valid @RequestBody SubmitReview req) {
    return lifecycle.submitReview(id, req.rating(), req.notes(), req.answers());
  }

  @PatchMapping("/reviews/{id}")
  Lifecycle.Review saveReviewDraft(@PathVariable UUID id, @Valid @RequestBody ReviewDraft req) {
    return lifecycle.saveReviewDraft(id, req.answers(), req.rating(), req.notes());
  }

  @GetMapping("/one-on-ones")
  List<Lifecycle.OneOnOne> oneOnOnes() {
    return lifecycle.oneOnOnes();
  }

  @PostMapping("/one-on-ones")
  @ResponseStatus(HttpStatus.CREATED)
  Lifecycle.OneOnOne scheduleOneOnOne(@Valid @RequestBody OneOnOneRequest req) {
    return lifecycle.scheduleOneOnOne(req.reportId(), req.scheduledFor(), req.agenda());
  }

  @PatchMapping("/one-on-ones/{id}")
  Lifecycle.OneOnOne updateOneOnOne(@PathVariable UUID id, @Valid @RequestBody OneOnOnePatch req) {
    return lifecycle.updateOneOnOne(id, req.agenda(), req.notes());
  }

  @GetMapping("/one-on-ones/{id}")
  Lifecycle.OneOnOne oneOnOne(@PathVariable UUID id) {
    return lifecycle.oneOnOne(id);
  }

  @PostMapping("/one-on-ones/{id}/points")
  @ResponseStatus(HttpStatus.CREATED)
  Lifecycle.OneOnOne addPoint(@PathVariable UUID id, @Valid @RequestBody PointRequest req) {
    return lifecycle.addPoint(id, req.body());
  }

  @PatchMapping("/one-on-ones/{id}/points/{pointId}")
  Lifecycle.OneOnOne updatePoint(@PathVariable UUID id, @PathVariable UUID pointId, @Valid @RequestBody PointPatch req) {
    return lifecycle.updatePoint(id, pointId, req.done(), req.body());
  }

  @DeleteMapping("/one-on-ones/{id}/points/{pointId}")
  Lifecycle.OneOnOne deletePoint(@PathVariable UUID id, @PathVariable UUID pointId) {
    return lifecycle.deletePoint(id, pointId);
  }

  @PutMapping("/one-on-ones/{id}/private-note")
  Lifecycle.OneOnOne savePrivateNote(@PathVariable UUID id, @Valid @RequestBody PrivateNote req) {
    return lifecycle.savePrivateNote(id, req.body());
  }

  // ---- Assets, licences, budgets, expenses ----

  @GetMapping("/assets")
  List<Finance.Asset> assets() {
    return finance.assets();
  }

  @PostMapping("/assets")
  @ResponseStatus(HttpStatus.CREATED)
  List<Finance.Asset> addAsset(@Valid @RequestBody AssetRequest req) {
    return finance.addAsset(req.fields(), req.personId(), req.teamId());
  }

  @GetMapping("/assets/next-tag")
  NextTag nextTag() {
    return new NextTag(finance.nextTag());
  }

  @GetMapping("/assets/import/template")
  ResponseEntity<String> importTemplate() {
    return ResponseEntity.ok().header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=utf-8").header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"assets.csv\"").body(assetDesk.importTemplate());
  }

  /** csv is the file as text. With check, nothing is added. */
  @PostMapping("/assets/import")
  AssetDesk.AssetImportResult importAssets(@Valid @RequestBody AssetImport req) {
    return assetDesk.importAssets(req.csv(), Boolean.TRUE.equals(req.check()));
  }

  @PutMapping("/assets/{id}/condition")
  Finance.Asset assetCondition(@PathVariable UUID id, @Valid @RequestBody ConditionRequest req) {
    return finance.setCondition(id, req.condition(), req.note());
  }

  @GetMapping("/people/{personId}/equipment")
  AssetDesk.Equipment equipment(@PathVariable UUID personId) {
    return assetDesk.equipment(personId);
  }

  /** Takes back the assets and seats named, or everything when neither list is given. */
  @PostMapping("/people/{personId}/equipment/return")
  AssetDesk.Equipment returnEquipment(@PathVariable UUID personId, @RequestBody(required = false) @Nullable ReturnRequest req) {
    return assetDesk.returnEquipment(personId, req == null ? null : req.assetIds(), req == null ? null : req.licenceIds());
  }

  @PutMapping("/assets/{id}")
  List<Finance.Asset> assignAsset(@PathVariable UUID id, @Valid @RequestBody AssignAsset req) {
    return finance.assignAsset(id, req.personId(), req.teamId(), req.status());
  }

  @GetMapping("/assets/{id}")
  AssetCare.AssetDetail asset(@PathVariable UUID id) {
    return care.detail(id);
  }

  @PutMapping("/assets/{id}/details")
  Finance.Asset updateAsset(@PathVariable UUID id, @Valid @RequestBody AssetUpdate req) {
    return finance.updateAsset(id, req.fields());
  }

  @PostMapping("/assets/{id}/maintenance")
  @ResponseStatus(HttpStatus.CREATED)
  AssetCare.AssetDetail scheduleMaintenance(@PathVariable UUID id, @Valid @RequestBody MaintenanceRequest req) {
    return care.schedule(id, req.title(), req.dueOn(), req.everyMonths());
  }

  @PostMapping("/assets/{id}/maintenance/{itemId}/done")
  AssetCare.AssetDetail maintenanceDone(@PathVariable UUID id, @PathVariable UUID itemId, @Valid @RequestBody MaintenanceDone req) {
    return care.done(id, itemId, req.doneOn(), req.costCents(), req.note());
  }

  @DeleteMapping("/assets/{id}/maintenance/{itemId}")
  AssetCare.AssetDetail cancelMaintenance(@PathVariable UUID id, @PathVariable UUID itemId) {
    return care.cancel(id, itemId);
  }

  @PutMapping("/licences/{id}")
  List<Finance.Licence> updateLicence(@PathVariable UUID id, @Valid @RequestBody LicenceUpdate req) {
    return finance.updateLicence(id, req.fields());
  }

  @GetMapping("/licences/{id}")
  AssetDesk.LicenceDetail licence(@PathVariable UUID id) {
    return assetDesk.licenceDetail(id);
  }

  @DeleteMapping("/licences/{id}")
  List<Finance.Licence> deleteLicence(@PathVariable UUID id) {
    return finance.deleteLicence(id);
  }

  @GetMapping("/licences/{id}/seats")
  List<Finance.SeatHolder> seatHolders(@PathVariable UUID id) {
    return finance.seatHolders(id);
  }

  @PutMapping("/budgets/{id}")
  List<Finance.Budget> updateBudget(@PathVariable UUID id, @Valid @RequestBody OperationsBudgetUpdate req) {
    return finance.updateBudget(id, req.name(), req.departmentId(), req.year(), req.amountCents(), req.ownerId());
  }

  @GetMapping("/expenses/export")
  ResponseEntity<String> exportExpenses() {
    return ResponseEntity.ok().header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=utf-8").header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"expenses.csv\"").body(finance.exportExpenses());
  }

  @GetMapping("/licences")
  List<Finance.Licence> licences() {
    return finance.licences();
  }

  @PostMapping("/licences")
  @ResponseStatus(HttpStatus.CREATED)
  List<Finance.Licence> addLicence(@Valid @RequestBody LicenceRequest req) {
    return finance.addLicence(req.fields());
  }

  @PostMapping("/licences/{id}/seats")
  List<Finance.Licence> assignSeat(@PathVariable UUID id, @Valid @RequestBody Seat req) {
    return finance.assignSeat(id, req.personId());
  }

  @DeleteMapping("/licences/{id}/seats/{personId}")
  List<Finance.Licence> releaseSeat(@PathVariable UUID id, @PathVariable UUID personId) {
    return finance.releaseSeat(id, personId);
  }

  @GetMapping("/budgets")
  List<Finance.Budget> budgets() {
    return finance.budgets();
  }

  @PostMapping("/budgets")
  @ResponseStatus(HttpStatus.CREATED)
  List<Finance.Budget> addBudget(@Valid @RequestBody BudgetRequest req) {
    return finance.addBudget(req.name(), req.departmentId(), req.year(), req.amountCents(), req.ownerId());
  }

  @GetMapping("/expenses")
  List<Finance.Expense> expenses() {
    return finance.expenses();
  }

  @PostMapping("/expenses")
  @ResponseStatus(HttpStatus.CREATED)
  Finance.Expense requestExpense(@Valid @RequestBody ExpenseRequest req) {
    return finance.requestExpense(req.input());
  }

  @PutMapping("/expenses/{id}")
  Finance.Expense updateExpense(@PathVariable UUID id, @Valid @RequestBody ExpenseRequest req) {
    return finance.updateExpense(id, req.input(), false);
  }

  /** Sends a declined or withdrawn claim again, with its details as given. */
  @PostMapping("/expenses/{id}/resubmit")
  Finance.Expense resubmitExpense(@PathVariable UUID id, @Valid @RequestBody ExpenseRequest req) {
    return finance.updateExpense(id, req.input(), true);
  }

  @PostMapping("/expenses/{id}/withdraw")
  Finance.Expense withdrawExpense(@PathVariable UUID id) {
    return finance.withdrawExpense(id);
  }

  @GetMapping("/expenses/{id}")
  Finance.ExpenseDetail expense(@PathVariable UUID id) {
    return finance.expenseDetail(id);
  }

  @GetMapping("/budgets/{id}")
  Finance.BudgetDetail budget(@PathVariable UUID id) {
    return finance.budgetDetail(id);
  }

  // ---- Currencies, rates and approval limits ----

  @GetMapping("/finance/settings")
  FxRates.FinanceSettings financeSettings() {
    return fx.settings();
  }

  @PutMapping("/finance/settings")
  FxRates.FinanceSettings setHomeCurrency(@Valid @RequestBody HomeCurrencyRequest req) {
    return fx.setHomeCurrency(req.currency());
  }

  @GetMapping("/finance/rates")
  List<FxRates.FxRate> rates() {
    return fx.rates();
  }

  @GetMapping("/finance/rate-overrides")
  List<FxRates.FxRateOverride> rateOverrides() {
    return fx.overrides();
  }

  @PostMapping("/finance/rate-overrides")
  @ResponseStatus(HttpStatus.CREATED)
  List<FxRates.FxRateOverride> addRateOverride(@Valid @RequestBody RateOverrideRequest req) {
    return fx.addOverride(req.currency(), req.rateToHome(), req.fromDate());
  }

  @DeleteMapping("/finance/rate-overrides/{id}")
  List<FxRates.FxRateOverride> deleteRateOverride(@PathVariable UUID id) {
    return fx.deleteOverride(id);
  }

  /** kind: order or expense. */
  @GetMapping("/finance/approval-tiers/{kind}")
  List<ApprovalChain.ApprovalTier> tiers(@PathVariable String kind) {
    return chain.tiers(kind);
  }

  @PutMapping("/finance/approval-tiers/{kind}")
  List<ApprovalChain.ApprovalTier> saveTiers(@PathVariable String kind, @Valid @RequestBody TiersRequest req) {
    return chain.saveTiers(kind, req.tiers());
  }

  // ---- Landing and approvals ----

  @GetMapping("/home")
  OperationsOverview.OperationsHome home() {
    return overview.home();
  }

  @GetMapping("/approvals")
  List<OperationsOverview.ApprovalItem> approvals() {
    return overview.approvals();
  }

  @PostMapping("/expenses/{id}/decision")
  Finance.Expense decideExpense(@PathVariable UUID id, @Valid @RequestBody Decide req) {
    return finance.decideExpense(id, req.approve(), req.note());
  }

  @PostMapping("/expenses/{id}/paid")
  Finance.Expense paid(@PathVariable UUID id, @RequestBody(required = false) @Nullable ExpensePaid req) {
    return finance.markPaid(id, req == null ? null : req.paidOn(), req == null ? null : req.reference());
  }
}
