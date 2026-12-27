package com.companybrain.billing;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.HashMap;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The workspace billing screen's API, and the payment providers' signed webhooks (ADR 0034, ADR 0049). */
@RestController
@RequestMapping("/api/v1")
class BillingController {
  private final Billing billing;

  BillingController(Billing billing) {
    this.billing = billing;
  }

  record SubscribeRequest(@NotBlank String plan, int seats) {}

  record CheckoutRequest(@NotBlank String plan, int seats, @Schema(allowableValues = {"month", "year"}) @Nullable String interval) {}

  record SeatsRequest(int seats) {}

  @GetMapping("/billing")
  Billing.BillingStatus status() {
    return billing.status();
  }

  /** Charges at once; only the stand-in provider does that. Paystack and Stripe go through {@code /billing/checkout}. */
  @PostMapping("/billing/subscribe")
  Billing.BillingStatus subscribe(@Valid @RequestBody SubscribeRequest r) {
    return billing.subscribe(r.plan(), r.seats());
  }

  @PostMapping("/billing/checkout")
  Billing.CheckoutResult checkout(@Valid @RequestBody CheckoutRequest r) {
    return billing.checkout(r.plan(), r.seats(), r.interval());
  }

  @PostMapping("/billing/seats")
  Billing.BillingStatus seats(@RequestBody SeatsRequest r) {
    return billing.changeSeats(r.seats());
  }

  @PostMapping("/billing/manage")
  Billing.ManageLink manage() {
    return billing.manage();
  }

  @PutMapping("/billing/contact")
  Billing.BillingStatus contact(@RequestBody Billing.BillingContact r) {
    return billing.updateContact(r);
  }

  @PostMapping("/billing/cancel")
  Billing.BillingStatus cancel() {
    return billing.cancel();
  }

  /** The stand-in's events, signed and sent to the workspace's own address. The body is read raw so the signature covers exactly what was sent. */
  @PostMapping(value = "/webhooks/billing", consumes = "*/*")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void webhook(@RequestBody String body, @RequestHeader(value = "X-Billing-Signature", required = false) String signature) {
    billing.webhook(body, signature);
  }

  /** Paystack's and Stripe's events: one address for the whole install, set in the provider's dashboard. */
  @PostMapping(value = "/webhooks/billing/{provider}", consumes = "*/*")
  @ResponseStatus(HttpStatus.OK)
  void providerWebhook(@PathVariable String provider, @RequestBody String body, @RequestHeader HttpHeaders headers) {
    Map<String, String> h = new HashMap<>();
    headers.forEach((k, v) -> {
      if (!v.isEmpty()) h.put(k.toLowerCase(), v.getFirst());
    });
    billing.webhook(provider, body, h);
  }
}
