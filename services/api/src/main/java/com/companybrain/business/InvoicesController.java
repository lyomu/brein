package com.companybrain.business;

import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Invoices to customers (ADR 0047). Needs crm.manage. */
@RestController
@RequestMapping("/api/v1/business/crm/invoices")
class InvoicesController {
  private final Invoices invoices;

  InvoicesController(Invoices invoices) {
    this.invoices = invoices;
  }

  /** Every invoice, or one customer's, or those made from one opportunity's quotes. */
  @GetMapping
  List<Invoices.CrmInvoiceSummary> list(@RequestParam(required = false) @Nullable UUID customerId, @RequestParam(required = false) @Nullable UUID opportunityId) {
    return invoices.invoices(customerId, opportunityId);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Invoices.CrmInvoice create(@RequestBody Invoices.NewCrmInvoice r) {
    return invoices.create(r);
  }

  @GetMapping("/{id}")
  Invoices.CrmInvoice invoice(@PathVariable UUID id) {
    return invoices.invoice(id);
  }

  @PutMapping("/{id}")
  Invoices.CrmInvoice update(@PathVariable UUID id, @RequestBody Invoices.CrmInvoiceInput r) {
    return invoices.update(id, r);
  }

  @PostMapping("/{id}/issue")
  Invoices.CrmInvoice issue(@PathVariable UUID id) {
    return invoices.issue(id);
  }

  @PostMapping("/{id}/pay")
  Invoices.CrmInvoice pay(@PathVariable UUID id, @RequestBody(required = false) @Nullable Invoices.CrmInvoicePayment r) {
    return invoices.pay(id, r);
  }

  @PostMapping("/{id}/void")
  Invoices.CrmInvoice voidInvoice(@PathVariable UUID id) {
    return invoices.voidInvoice(id);
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    invoices.delete(id);
  }
}
