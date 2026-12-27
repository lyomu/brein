package com.companybrain.business;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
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
  private final DocumentNumbers numbers;

  BusinessController(Procurement procurement, Crm crm, Spending spending, Ledger ledger, DocumentNumbers numbers) {
    this.ledger = ledger;
    this.numbers = numbers;
    this.procurement = procurement;
    this.crm = crm;
    this.spending = spending;
  }

  record OrderAssets(int count, @NotBlank String name, @Nullable String category) {}

  /** How each kind of document is numbered, with the number the next one gets. */
  @GetMapping("/document-numbering")
  List<DocumentNumbers.DocumentFormat> documentNumbering() {
    return numbers.formats();
  }

  /** Changes how one kind of document is numbered; documents already numbered keep their numbers. */
  @PutMapping("/document-numbering/{docType}")
  DocumentNumbers.DocumentFormat updateDocumentNumbering(@PathVariable String docType, @RequestBody DocumentNumbers.DocumentFormatChange body) {
    return numbers.update(docType, body);
  }

  record CostCentreRequest(@NotBlank String code, @NotBlank String name, @NotNull UUID ownerId, @Nullable UUID departmentId, @Nullable Long yearlyBudgetCents) {}

  record CostCentreUpdate(@NotBlank String code, @NotBlank String name, @NotNull UUID ownerId, boolean active, @Nullable UUID departmentId, @Nullable Long yearlyBudgetCents) {}

  /** Without lines and amountCents, the invoice keeps its lines. */
  record InvoiceUpdate(@Nullable UUID poId, @NotBlank String number, @Nullable Long amountCents, @Nullable LocalDate dueOn, @Nullable String note, @Nullable String currency,
      @Nullable Integer taxRateBp, @Nullable LocalDate issuedOn, @Nullable List<Procurement.InvoiceLineInput> lines) {}

  /** paidOn, paymentMethod and paymentReference: when marking it paid. */
  record InvoiceStatusRequest(@NotBlank String status, @Nullable String note, @Nullable LocalDate paidOn, @Nullable String paymentMethod, @Nullable String paymentReference) {}

  record VendorRequest(@NotBlank String name, @Nullable String contactEmail, @Nullable String notes, @Nullable String phone, @Nullable String website, @Nullable String address,
      @Nullable String taxId, @Nullable Integer paymentTermsDays, @Nullable String defaultCurrency) {
    Procurement.VendorInput input() {
      return new Procurement.VendorInput(name, contactEmail, notes, phone, website, address, taxId, paymentTermsDays, defaultCurrency);
    }
  }

  record BizStatusRequest(@NotBlank String status) {}

  /** Without lines, amountCents and taxRateBp make one line from the description. */
  record OrderRequest(@NotNull UUID vendorId, @NotNull UUID costCentreId, @NotBlank String description, @Nullable Long amountCents, @Nullable String currency, @Nullable Integer taxRateBp,
      @Nullable List<Procurement.OrderLineInput> lines, @Nullable LocalDate expectedOn, @Nullable String deliveryAddress, @Nullable String vendorReference, @Nullable String notes) {
    Procurement.OrderInput input() {
      return new Procurement.OrderInput(vendorId, costCentreId, description, currency, lines, amountCents, taxRateBp, expectedOn, deliveryAddress, vendorReference, notes);
    }
  }

  record ReceiveRequest(@NotNull List<Procurement.ReceiveLine> lines) {}

  record CancelRequest(@Nullable String note) {}

  record DecisionRequest(boolean approve, @Nullable String note) {}

  /** Without lines, amountCents and taxRateBp make one line. dueOn: the vendor's payment terms after issuedOn when left out. */
  record InvoiceRequest(@NotNull UUID vendorId, @Nullable UUID poId, @Nullable @Schema(description = "The supplier's own number for their invoice, when it has one") String number, @Nullable Long amountCents, @Nullable LocalDate dueOn, @Nullable String currency,
      @Nullable Integer taxRateBp, @Nullable LocalDate issuedOn, @Nullable List<Procurement.InvoiceLineInput> lines, @Nullable String note) {}

  record LeadRequest(@NotBlank String name, @Nullable String company, @Nullable String email, @Nullable String source) {}

  /** ownerId: whoever adds it when left out. */
  record CustomerRequest(@NotBlank String name, @Nullable String website, @Nullable String notes, @Nullable UUID ownerId, @Nullable String email, @Nullable String phone,
      @Nullable String address, @Nullable String industry) {}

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
    return procurement.addVendor(r.input());
  }

  @PutMapping("/vendors/{id}")
  List<Procurement.Vendor> updateVendor(@PathVariable UUID id, @Valid @RequestBody VendorRequest r) {
    return procurement.updateVendor(id, r.input());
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
    return procurement.requestOrder(r.input());
  }

  @GetMapping("/orders/{id}")
  Procurement.PurchaseOrder order(@PathVariable UUID id) {
    return procurement.order(id);
  }

  @PutMapping("/orders/{id}")
  Procurement.PurchaseOrder updateOrder(@PathVariable UUID id, @Valid @RequestBody OrderRequest r) {
    return procurement.updateOrder(id, r.input());
  }

  @PostMapping("/orders/{id}/receive")
  Procurement.PurchaseOrder receive(@PathVariable UUID id, @Valid @RequestBody ReceiveRequest r) {
    return procurement.receive(id, r.lines());
  }

  @PostMapping("/orders/{id}/cancel")
  Procurement.PurchaseOrder cancel(@PathVariable UUID id, @RequestBody(required = false) @Nullable CancelRequest r) {
    return procurement.cancel(id, r == null ? null : r.note());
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
    return procurement.addInvoice(new Procurement.InvoiceInput(r.vendorId(), r.poId(), r.number(), r.issuedOn(), r.dueOn(), r.currency(), r.lines(), r.amountCents(), r.taxRateBp(), r.note()));
  }

  @GetMapping("/invoices/{id}")
  Procurement.Invoice invoice(@PathVariable UUID id) {
    return procurement.invoice(id);
  }

  @PutMapping("/invoices/{id}")
  List<Procurement.Invoice> updateInvoice(@PathVariable UUID id, @Valid @RequestBody InvoiceUpdate r) {
    // The vendor stays; the service reads it from the invoice.
    return procurement.updateInvoice(id, new Procurement.InvoiceInput(new UUID(0, 0), r.poId(), r.number(), r.issuedOn(), r.dueOn(), r.currency(), r.lines(), r.amountCents(), r.taxRateBp(), r.note()));
  }

  @PatchMapping("/invoices/{id}")
  List<Procurement.Invoice> invoiceStatus(@PathVariable UUID id, @Valid @RequestBody InvoiceStatusRequest r) {
    return procurement.setInvoiceStatus(id, r.status(), r.note(), r.paidOn(), r.paymentMethod(), r.paymentReference());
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
    return crm.addCustomer(new Crm.CustomerInput(r.name(), r.website(), r.notes(), r.ownerId(), r.email(), r.phone(), r.address(), r.industry()));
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
