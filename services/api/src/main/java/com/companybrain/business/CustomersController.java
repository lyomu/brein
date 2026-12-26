package com.companybrain.business;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** A customer's own page, and changing what leads, opportunities and contracts say (ADR 0040). */
@RestController
@RequestMapping("/api/v1/business/crm")
class CustomersController {
  private final Crm crm;
  private final CustomerBook book;
  private final CrmCsv csv;

  CustomersController(Crm crm, CustomerBook book, CrmCsv csv) {
    this.crm = crm;
    this.book = book;
    this.csv = csv;
  }

  /** save: false reads the file and says what each row would do, changing nothing. */
  record ImportRequest(@NotBlank String csv, @Nullable Boolean save) {}

  record LeadUpdate(@NotBlank String name, @Nullable String company, @Nullable String email, @Nullable String source, @NotNull UUID ownerId) {}

  /** email, phone, address and industry: kept as they are when left out. */
  record CustomerUpdate(@NotBlank String name, @Nullable String website, @Nullable String notes, @NotNull UUID ownerId, @Nullable String email, @Nullable String phone,
      @Nullable String address, @Nullable String industry) {}

  /** probability: null to use the stage's default. */
  record OpportunityUpdate(@NotBlank String name, long amountCents, @Nullable LocalDate expectedClose, @NotNull UUID ownerId, @Nullable Integer probability, @Nullable String notes) {}

  record NewContract(@NotNull UUID customerId, @NotBlank String title, long valueCents, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, @Nullable String notes,
      @Nullable Boolean autoRenew, @Nullable Integer noticeDays) {}

  /** notes, autoRenew and noticeDays: kept as they are when left out. */
  record ContractUpdate(@NotBlank String title, long valueCents, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, @Nullable String notes, @Nullable Boolean autoRenew,
      @Nullable Integer noticeDays) {}

  record ContactRequest(@NotBlank String name, @Nullable String email, @Nullable String phone, @Nullable String jobTitle, boolean main) {}

  record HistoryRequest(@NotBlank String kind, @NotBlank String body, @Nullable UUID contactId, @Nullable Instant happenedAt) {}

  record FollowUpRequest(@NotNull UUID projectId, @NotBlank String title, @Nullable UUID assigneeId, @NotNull LocalDate dueDate) {}

  record StepRequest(@NotBlank String title) {}

  /** kind: leads, customers or contacts. */
  @PostMapping("/import/{kind}")
  CrmCsv.ImportResult importCsv(@PathVariable String kind, @Valid @RequestBody ImportRequest r) {
    return csv.importCsv(kind, r.csv(), Boolean.TRUE.equals(r.save()));
  }

  /** what: leads, customers, contacts, opportunities, contracts, products or quotes. */
  @GetMapping("/exports/{what}")
  ResponseEntity<String> export(@PathVariable String what) {
    String body = csv.export(what);
    return ResponseEntity.ok().header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=utf-8")
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + what + ".csv\"").body(body);
  }

  @GetMapping("/owners")
  List<Crm.Owner> owners() {
    return crm.owners();
  }

  @PutMapping("/leads/{id}")
  List<Crm.Lead> updateLead(@PathVariable UUID id, @Valid @RequestBody LeadUpdate r) {
    return crm.updateLead(id, r.name(), r.company(), r.email(), r.source(), r.ownerId());
  }

  @PutMapping("/opportunities/{id}")
  List<Crm.Opportunity> updateOpportunity(@PathVariable UUID id, @Valid @RequestBody OpportunityUpdate r) {
    return crm.updateOpportunity(id, r.name(), r.amountCents(), r.expectedClose(), r.ownerId(), r.probability(), r.notes());
  }

  @DeleteMapping("/opportunities/{id}")
  List<Crm.Opportunity> deleteOpportunity(@PathVariable UUID id) {
    return crm.deleteOpportunity(id);
  }

  @DeleteMapping("/leads/{id}")
  List<Crm.Lead> deleteLead(@PathVariable UUID id) {
    return crm.deleteLead(id);
  }

  @DeleteMapping("/contracts/{id}")
  List<Crm.Contract> deleteContract(@PathVariable UUID id) {
    return crm.deleteContract(id);
  }

  @PostMapping("/customers/{id}/archive")
  Crm.Customer archive(@PathVariable UUID id) {
    return crm.archiveCustomer(id, true);
  }

  @PostMapping("/customers/{id}/restore")
  Crm.Customer restore(@PathVariable UUID id) {
    return crm.archiveCustomer(id, false);
  }

  @PostMapping("/contracts")
  @ResponseStatus(HttpStatus.CREATED)
  List<Crm.Contract> addContract(@Valid @RequestBody NewContract r) {
    return crm.addContract(r.customerId(), new Crm.ContractInput(r.title(), r.valueCents(), r.startsOn(), r.endsOn(), r.notes(), r.autoRenew(), r.noticeDays()));
  }

  @GetMapping("/contracts/{id}")
  Crm.Contract contract(@PathVariable UUID id) {
    return crm.contract(id);
  }

  /** A new draft that continues this contract from the day after it ends. */
  @PostMapping("/contracts/{id}/renew")
  @ResponseStatus(HttpStatus.CREATED)
  Crm.Contract renewContract(@PathVariable UUID id) {
    return crm.renewContract(id);
  }

  @GetMapping("/leads/{id}")
  CustomerBook.LeadDetail lead(@PathVariable UUID id) {
    return book.lead(id);
  }

  @GetMapping("/opportunities/{id}")
  Crm.Opportunity opportunity(@PathVariable UUID id) {
    return crm.opportunityFor(id);
  }

  @PutMapping("/contracts/{id}")
  List<Crm.Contract> updateContract(@PathVariable UUID id, @Valid @RequestBody ContractUpdate r) {
    return crm.updateContract(id, new Crm.ContractInput(r.title(), r.valueCents(), r.startsOn(), r.endsOn(), r.notes(), r.autoRenew(), r.noticeDays()));
  }

  @GetMapping("/customers/{id}")
  Crm.Customer customer(@PathVariable UUID id) {
    return crm.customer(id);
  }

  @PutMapping("/customers/{id}")
  Crm.Customer updateCustomer(@PathVariable UUID id, @Valid @RequestBody CustomerUpdate r) {
    return crm.updateCustomer(id, new Crm.CustomerInput(r.name(), r.website(), r.notes(), r.ownerId(), r.email(), r.phone(), r.address(), r.industry()));
  }

  @PostMapping("/customers/{id}/onboarding")
  @ResponseStatus(HttpStatus.CREATED)
  List<Crm.OnboardingItem> addStep(@PathVariable UUID id, @Valid @RequestBody StepRequest r) {
    return crm.addOnboarding(id, r.title());
  }

  @DeleteMapping("/customers/{id}/onboarding/{itemId}")
  List<Crm.OnboardingItem> deleteStep(@PathVariable UUID id, @PathVariable UUID itemId) {
    return crm.deleteOnboarding(id, itemId);
  }

  @GetMapping("/customers/{id}/contacts")
  List<CustomerBook.CrmContact> contacts(@PathVariable UUID id) {
    return book.contacts(id);
  }

  @PostMapping("/customers/{id}/contacts")
  @ResponseStatus(HttpStatus.CREATED)
  List<CustomerBook.CrmContact> addContact(@PathVariable UUID id, @Valid @RequestBody ContactRequest r) {
    return book.saveContact(id, null, r.name(), r.email(), r.phone(), r.jobTitle(), r.main());
  }

  @PutMapping("/customers/{id}/contacts/{contactId}")
  List<CustomerBook.CrmContact> updateContact(@PathVariable UUID id, @PathVariable UUID contactId, @Valid @RequestBody ContactRequest r) {
    return book.saveContact(id, contactId, r.name(), r.email(), r.phone(), r.jobTitle(), r.main());
  }

  @DeleteMapping("/customers/{id}/contacts/{contactId}")
  List<CustomerBook.CrmContact> deleteContact(@PathVariable UUID id, @PathVariable UUID contactId) {
    return book.deleteContact(id, contactId);
  }

  @GetMapping("/customers/{id}/history")
  List<CustomerBook.HistoryItem> history(@PathVariable UUID id) {
    return book.history(id);
  }

  @PostMapping("/customers/{id}/history")
  @ResponseStatus(HttpStatus.CREATED)
  List<CustomerBook.HistoryItem> addHistory(@PathVariable UUID id, @Valid @RequestBody HistoryRequest r) {
    return book.addHistory(id, r.kind(), r.body(), r.contactId(), r.happenedAt());
  }

  @DeleteMapping("/customers/{id}/history/{itemId}")
  List<CustomerBook.HistoryItem> deleteHistory(@PathVariable UUID id, @PathVariable UUID itemId) {
    return book.deleteHistory(id, itemId);
  }

  @GetMapping("/customers/{id}/follow-ups")
  CustomerBook.FollowUps followUps(@PathVariable UUID id) {
    return book.followUps(id);
  }

  @PostMapping("/customers/{id}/follow-ups")
  @ResponseStatus(HttpStatus.CREATED)
  CustomerBook.FollowUps addFollowUp(@PathVariable UUID id, @Valid @RequestBody FollowUpRequest r) {
    return book.addFollowUp(id, r.projectId(), r.title(), r.assigneeId(), r.dueDate());
  }
}
