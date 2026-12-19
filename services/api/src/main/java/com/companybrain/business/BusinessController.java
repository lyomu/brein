package com.companybrain.business;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Procurement and CRM (ADR 0034). */
@RestController
@RequestMapping("/api/v1/business")
class BusinessController {
  private final Procurement procurement;
  private final Crm crm;

  BusinessController(Procurement procurement, Crm crm) {
    this.procurement = procurement;
    this.crm = crm;
  }

  record CostCentreRequest(@NotBlank String code, @NotBlank String name, @NotNull UUID ownerId) {}

  record VendorRequest(@NotBlank String name, @Nullable String contactEmail, @Nullable String notes) {}

  record BizStatusRequest(@NotBlank String status) {}

  record OrderRequest(@NotNull UUID vendorId, @NotNull UUID costCentreId, @NotBlank String description, long amountCents) {}

  record DecisionRequest(boolean approve, @Nullable String note) {}

  record InvoiceRequest(@NotNull UUID vendorId, @Nullable UUID poId, @NotBlank String number, long amountCents, @Nullable LocalDate dueOn) {}

  record LeadRequest(@NotBlank String name, @Nullable String company, @Nullable String email, @Nullable String source) {}

  record CustomerRequest(@NotBlank String name, @Nullable String website) {}

  record OpportunityRequest(@NotNull UUID customerId, @NotBlank String name, long amountCents, @Nullable LocalDate expectedClose) {}

  record ContractRequest(@NotBlank String status, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {}

  record TickRequest(boolean done) {}

  // Procurement
  @GetMapping("/cost-centres")
  List<Procurement.CostCentre> costCentres() {
    return procurement.costCentres();
  }

  @PostMapping("/cost-centres")
  @ResponseStatus(HttpStatus.CREATED)
  List<Procurement.CostCentre> addCostCentre(@Valid @RequestBody CostCentreRequest r) {
    return procurement.addCostCentre(r.code(), r.name(), r.ownerId());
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
    return procurement.requestOrder(r.vendorId(), r.costCentreId(), r.description(), r.amountCents());
  }

  @PostMapping("/orders/{id}/decision")
  Procurement.PurchaseOrder decide(@PathVariable UUID id, @RequestBody DecisionRequest r) {
    return procurement.decideOrder(id, r.approve(), r.note());
  }

  @PatchMapping("/orders/{id}")
  Procurement.PurchaseOrder orderStatus(@PathVariable UUID id, @Valid @RequestBody BizStatusRequest r) {
    return procurement.setOrderStatus(id, r.status());
  }

  @GetMapping("/invoices")
  List<Procurement.Invoice> invoices() {
    return procurement.invoices();
  }

  @PostMapping("/invoices")
  @ResponseStatus(HttpStatus.CREATED)
  List<Procurement.Invoice> addInvoice(@Valid @RequestBody InvoiceRequest r) {
    return procurement.addInvoice(r.vendorId(), r.poId(), r.number(), r.amountCents(), r.dueOn());
  }

  @PatchMapping("/invoices/{id}")
  List<Procurement.Invoice> invoiceStatus(@PathVariable UUID id, @Valid @RequestBody BizStatusRequest r) {
    return procurement.setInvoiceStatus(id, r.status());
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
  Crm.Customer convert(@PathVariable UUID id) {
    return crm.convertLead(id);
  }

  @GetMapping("/crm/customers")
  List<Crm.Customer> customers() {
    return crm.customers();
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
  List<Crm.Opportunity> stage(@PathVariable UUID id, @Valid @RequestBody BizStatusRequest r) {
    return crm.setStage(id, r.status());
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
