package com.companybrain.billing;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

/** The workspace billing screen's API, and the payment provider's signed webhook (ADR 0034). */
@RestController
@RequestMapping("/api/v1")
class BillingController {
  private final Billing billing;

  BillingController(Billing billing) {
    this.billing = billing;
  }

  record SubscribeRequest(@NotBlank String plan, int seats) {}

  @GetMapping("/billing")
  Billing.BillingStatus status() {
    return billing.status();
  }

  @PostMapping("/billing/subscribe")
  Billing.BillingStatus subscribe(@Valid @RequestBody SubscribeRequest r) {
    return billing.subscribe(r.plan(), r.seats());
  }

  @PostMapping("/billing/cancel")
  Billing.BillingStatus cancel() {
    return billing.cancel();
  }

  /** Signed by the provider; the body is read as raw text so the signature covers exactly what was sent. */
  @PostMapping(value = "/webhooks/billing", consumes = "*/*")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void webhook(@RequestBody String body, @RequestHeader(value = "X-Billing-Signature", required = false) String signature) {
    billing.webhook(body, signature);
  }
}
