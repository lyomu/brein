package com.companybrain.business;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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

/** Procurement and CRM (ADR 0034). */
@RestController
@RequestMapping("/api/v1/business")
class BusinessController {
  private final Procurement procurement;
  private final Crm crm;
  private final Spending spending;
  private final Ledger ledger;

  BusinessController(Procurement procurement, Crm crm, Spending spending, Ledger ledger) {
    this.ledger = ledger;
    this.procurement = procurement;
    this.crm = crm;
    this.spending = spending;
  }

  record OrderAssets(int count, @NotBlank String name, @Nullable String category) {}

  record CostCentreRequest(@NotBlank String code, @NotBlank String name, @NotNull UUID ownerId, @Nullable UUID departmentId, @Nullable Long yearlyBudgetCents) {}

  record CostCentreUpdate(@NotBlank String code, @NotBlank String name, @NotNull UUID ownerId, boolean active, @Nullable UUID departmentId, @Nullable Long yearlyBudgetCents) {}

  record InvoiceUpdate(@Nullable UUID poId, @NotBlank String number, long amountCents, @Nullable LocalDate dueOn, @Nullable String note, @Nullable String currency, @Nullable Integer taxRateBp) {}

  record InvoiceStatusRequest(@NotBlank String status, @Nullable String note) {}

  record VendorRequest(@NotBlank String name, @Nullable String contactEmail, @Nullable String notes) {}

  record BizStatusRequest(@NotBlank String status) {}

  record OrderRequest(@NotNull UUID vendorId, @NotNull UUID costCentreId, @NotBlank String description, long amountCents, @Nullable String currency, @Nullable Integer taxRateBp) {}

  record DecisionRequest(boolean approve, @Nullable String note) {}

  record InvoiceRequest(@NotNull UUID vendorId, @Nullable UUID poId, @NotBlank String number, long amountCents, @Nullable LocalDate dueOn, @Nullable String currency, @Nullable Integer taxRateBp) {}

  record LeadRequest(@NotBlank String name, @Nullable String company, @Nullable String email, @Nullable String source) {}

  record CustomerRequest(@NotBlank String name, @Nullable String website) {}

  record OpportunityRequest(@NotNull UUID customerId, @NotBlank String name, long amountCents, @Nullable LocalDate expectedClose) {}

  record ContractRequest(@NotBlank String status, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {}

  record TickRequest(boolean done) {}

  /** reason: required when the stage is lost. */
  record StageRequest(@NotBlank String status, @Nullable String reason) {}

  /** customerId: join an existing customer instead of making one; opportunity: a first deal. */
  record ConvertRequest(@Nullable UUID customerId, @Nullable @Valid Crm.NewDeal opportunity) {}

  // Procurement
  @GetMapping("/cost-centres")
  List<Procurement.CostCentre> costCentres() {
    return procurement.costCentres();
  }

  @PostMapping("/cost-centres")
  @ResponseStatus(HttpStatus.CREATED)
  List<Procurement.CostCentre> addCostCentre(@Valid @RequestBody CostCentreRequest r) {
    return procurement.addCostCentre(r.code(), r.name(), r.ownerId(), r.departmentId(), r.yearlyBudgetCents());
  }

  @PutMapping("/cost-centres/{id}")
  List<Procurement.CostCentre> updateCostCentre(@PathVariable UUID id, @Valid @RequestBody CostCentreUpdate r) {
    return procurement.updateCostCentre(id, r.code(), r.name(), r.ownerId(), r.active(), r.departmentId(), r.yearlyBudgetCents());
  }

  @GetMapping("/vendors")
  List<Procurement.Vendor> vendors() {
    return procurement.vendors();
  }

  @PostMapping("/vendors")
  @ResponseStatus(HttpStatus.CREATED)
  List<Procurement.Vendor> addVendor(@Valid @RequestBody VendorRequest r) {
    return procurement.addVendor(r.name(), r.contactEmail(), r.notes());
  }

  @PutMapping("/vendors/{id}")
  List<Procurement.Vendor> updateVendor(@PathVariable UUID id, @Valid @RequestBody VendorRequest r) {
    return procurement.updateVendor(id, r.name(), r.contactEmail(), r.notes());
  }

  @PatchMapping("/vendors/{id}")
  List<Procurement.Vendor> vendorStatus(@PathVariable UUID id, @Valid @RequestBody BizStatusRequest r) {
    return procurement.setVendorStatus(id, r.status());
  }

  @GetMapping("/orders")
  List<Procurement.PurchaseOrder> orders() {
    return procurement.orders();
  }

  @PostMapping("/orders")
  @ResponseStatus(HttpStatus.CREATED)
  Procurement.PurchaseOrder requestOrder(@Valid @RequestBody OrderRequest r) {
    return procurement.requestOrder(r.vendorId(), r.costCentreId(), r.description(), r.amountCents(), r.currency(), r.taxRateBp());
  }

  @PostMapping("/orders/{id}/decision")
  Procurement.PurchaseOrder decide(@PathVariable UUID id, @RequestBody DecisionRequest r) {
    return procurement.decideOrder(id, r.approve(), r.note());
  }

  @PatchMapping("/orders/{id}")
  Procurement.PurchaseOrder orderStatus(@PathVariable UUID id, @Valid @RequestBody BizStatusRequest r) {
    return procurement.setOrderStatus(id, r.status());
  }

  @PostMapping("/orders/{id}/assets")
  @ResponseStatus(HttpStatus.CREATED)
  List<com.companybrain.operations.Finance.Asset> addOrderAssets(@PathVariable UUID id, @Valid @RequestBody OrderAssets r) {
    return procurement.addAssets(id, r.count(), r.name(), r.category());
  }

  @GetMapping("/orders/{id}/assets")
  List<com.companybrain.operations.Finance.Asset> orderAssets(@PathVariable UUID id) {
    return procurement.orderAssets(id);
  }

  @GetMapping("/invoices")
  List<Procurement.Invoice> invoices() {
    return procurement.invoices();
  }

  @PostMapping("/invoices")
  @ResponseStatus(HttpStatus.CREATED)
  List<Procurement.Invoice> addInvoice(@Valid @RequestBody InvoiceRequest r) {
    return procurement.addInvoice(r.vendorId(), r.poId(), r.number(), r.amountCents(), r.dueOn(), r.currency(), r.taxRateBp());
  }

  @PutMapping("/invoices/{id}")
  List<Procurement.Invoice> updateInvoice(@PathVariable UUID id, @Valid @RequestBody InvoiceUpdate r) {
    return procurement.updateInvoice(id, r.poId(), r.number(), r.amountCents(), r.dueOn(), r.note(), r.currency(), r.taxRateBp());
  }

  @PatchMapping("/invoices/{id}")
  List<Procurement.Invoice> invoiceStatus(@PathVariable UUID id, @Valid @RequestBody InvoiceStatusRequest r) {
    return procurement.setInvoiceStatus(id, r.status(), r.note());
  }

  @GetMapping("/spending")
  Spending.Summary spending(@RequestParam(required = false) @Nullable Integer year) {
    return spending.summary(year);
  }

  /** Invoices received and expenses paid between two days, as one CSV in a layout accounting tools import. Finance only. */
  @GetMapping("/exports/ledger")
  ResponseEntity<String> ledger(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from, @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    return ResponseEntity.ok().header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=utf-8")
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"ledger-" + from + "-to-" + to + ".csv\"").body(ledger.csv(from, to));
  }

  /** what: orders, invoices or spending. */
  @GetMapping("/exports/{what}")
  ResponseEntity<String> export(@PathVariable String what, @RequestParam(required = false) @Nullable Integer year) {
    return ResponseEntity.ok().header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=utf-8")
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + ("spending".equals(what) || "orders".equals(what) ? what : "invoices") + ".csv\"").body(spending.export(what, year));
  }

  // CRM
  @GetMapping("/crm/leads")
  List<Crm.Lead> leads() {
    return crm.leads();
  }

  @PostMapping("/crm/leads")
  @ResponseStatus(HttpStatus.CREATED)
  List<Crm.Lead> addLead(@Valid @RequestBody LeadRequest r) {
    return crm.addLead(r.name(), r.company(), r.email(), r.source());
  }

  @PatchMapping("/crm/leads/{id}")
  List<Crm.Lead> leadStatus(@PathVariable UUID id, @Valid @RequestBody BizStatusRequest r) {
    return crm.setLeadStatus(id, r.status());
  }

  @PostMapping("/crm/leads/{id}/convert")
  Crm.Customer convert(@PathVariable UUID id, @Valid @RequestBody(required = false) @Nullable ConvertRequest r) {
    return crm.convertLead(id, r == null ? null : r.customerId(), r == null ? null : r.opportunity());
  }

  /** archived: list only the archived customers instead. */
  @GetMapping("/crm/customers")
  List<Crm.Customer> customers(@RequestParam(defaultValue = "false") boolean archived) {
    return crm.customers(archived);
  }

  @PostMapping("/crm/customers")
  @ResponseStatus(HttpStatus.CREATED)
  Crm.Customer addCustomer(@Valid @RequestBody CustomerRequest r) {
    return crm.addCustomer(r.name(), r.website());
  }

  @GetMapping("/crm/customers/{id}/onboarding")
  List<Crm.OnboardingItem> onboarding(@PathVariable UUID id) {
    return crm.onboarding(id);
  }

  @PatchMapping("/crm/onboarding/{id}")
  List<Crm.OnboardingItem> tick(@PathVariable UUID id, @RequestBody TickRequest r) {
    return crm.tick(id, r.done());
  }

  @GetMapping("/crm/opportunities")
  List<Crm.Opportunity> opportunities() {
    return crm.opportunities();
  }

  @PostMapping("/crm/opportunities")
  @ResponseStatus(HttpStatus.CREATED)
  List<Crm.Opportunity> addOpportunity(@Valid @RequestBody OpportunityRequest r) {
    return crm.addOpportunity(r.customerId(), r.name(), r.amountCents(), r.expectedClose());
  }

  @PatchMapping("/crm/opportunities/{id}")
  List<Crm.Opportunity> stage(@PathVariable UUID id, @Valid @RequestBody StageRequest r) {
    return crm.setStage(id, r.status(), r.reason());
  }

  @GetMapping("/crm/pipeline")
  Crm.Pipeline pipeline() {
    return crm.pipeline();
  }

  @GetMapping("/crm/contracts")
  List<Crm.Contract> contracts() {
    return crm.contracts();
  }

  @PatchMapping("/crm/contracts/{id}")
  List<Crm.Contract> contract(@PathVariable UUID id, @Valid @RequestBody ContractRequest r) {
    return crm.setContract(id, r.status(), r.startsOn(), r.endsOn());
  }
}
