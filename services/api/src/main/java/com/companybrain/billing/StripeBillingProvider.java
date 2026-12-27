package com.companybrain.billing;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * Stripe (decision d-14). The owner pays on Stripe Checkout with one subscription item whose quantity is the seat count;
 * the price is sent inline, so no products need setting up in Stripe. Card changes and invoices live in Stripe's customer
 * portal. More seats are invoiced at once for the rest of the period; fewer apply from the next invoice. Tax is the
 * operator's to configure in Stripe. Events are signed in Stripe-Signature (HMAC-SHA256 of "timestamp.body").
 */
@Component
class StripeBillingProvider implements BillingProvider {
  private static final long TOLERANCE_SECONDS = 300;
  private final String api;
  private final String secretKey;
  private final String webhookSecret;

  StripeBillingProvider(@Value("${cb.billing.stripe.secret-key:}") String secretKey, @Value("${cb.billing.stripe.webhook-secret:}") String webhookSecret,
      @Value("${cb.billing.stripe.api-url:https://api.stripe.com}") String api) {
    this.secretKey = secretKey == null ? "" : secretKey;
    this.webhookSecret = webhookSecret == null ? "" : webhookSecret;
    this.api = api.replaceAll("/+$", "");
  }

  @Override
  public String key() {
    return "stripe";
  }

  @Override
  public boolean enabled() {
    return !secretKey.isBlank();
  }

  @Override
  public Checkout checkout(CheckoutRequest r) {
    var f = new LinkedHashMap<String, String>();
    f.put("mode", "subscription");
    f.put("success_url", r.successUrl());
    f.put("cancel_url", r.cancelUrl());
    f.put("client_reference_id", r.tenantId().toString());
    f.put("metadata[cb_tenant]", r.tenantId().toString());
    f.put("subscription_data[metadata][cb_tenant]", r.tenantId().toString());
    f.put("subscription_data[metadata][cb_plan]", r.plan());
    if (r.customerId() != null) f.put("customer", r.customerId());
    else f.put("customer_email", r.email());
    f.put("line_items[0][quantity]", Integer.toString(r.seats()));
    f.put("line_items[0][price_data][currency]", r.currency().toLowerCase());
    f.put("line_items[0][price_data][unit_amount]", Long.toString(r.seatAmount()));
    f.put("line_items[0][price_data][recurring][interval]", r.interval());
    f.put("line_items[0][price_data][product_data][name]", "Company Brain " + r.planName() + " (per seat)");
    f.put("billing_address_collection", "required");
    f.put("tax_id_collection[enabled]", "true");
    var s = ProviderHttp.form("POST", api + "/v1/checkout/sessions", secretKey, f);
    String url = ProviderHttp.text(s.path("url"));
    if (url == null) throw ApiException.conflict("billing_provider_error", "Stripe didn't return a checkout page. Try again.");
    return new Checkout(url, ProviderHttp.text(s.path("customer")), null);
  }

  @Override
  public @Nullable String manageUrl(String customerId, @Nullable String subscriptionId, String returnUrl) {
    var s = ProviderHttp.form("POST", api + "/v1/billing_portal/sessions", secretKey, Map.of("customer", customerId, "return_url", returnUrl));
    return ProviderHttp.text(s.path("url"));
  }

  @Override
  public SeatChange updateSeats(Held held, int seats) {
    var sub = ProviderHttp.form("GET", api + "/v1/subscriptions/" + held.subscriptionId(), secretKey, Map.of());
    String item = ProviderHttp.text(sub.path("items").path("data").path(0).path("id"));
    if (item == null) throw ApiException.conflict("billing_provider_error", "Stripe has no seat line on this subscription.");
    ProviderHttp.form("POST", api + "/v1/subscription_items/" + item, secretKey, Map.of(
        "quantity", Integer.toString(seats),
        "proration_behavior", seats > held.seats() ? "always_invoice" : "none"));
    return new SeatChange(held.subscriptionId(), null, null, 0);
  }

  @Override
  public void cancelAtPeriodEnd(Held held) {
    ProviderHttp.form("POST", api + "/v1/subscriptions/" + held.subscriptionId(), secretKey, Map.of("cancel_at_period_end", "true"));
  }

  @Override
  public void cancel(String subscriptionId) {
    ProviderHttp.form("DELETE", api + "/v1/subscriptions/" + subscriptionId, secretKey, Map.of());
  }

  // ---- events -----------------------------------------------------------------------------------------

  @Override
  public Event parse(String body, Map<String, String> headers) {
    if (webhookSecret.isBlank()) throw ApiException.notFound("Not found.");
    verify(body, headers.get("stripe-signature"), Instant.now());
    JsonNode event = ProviderHttp.JSON.readTree(body);
    String id = event.path("id").asString("");
    if (id.isBlank()) throw ApiException.badRequest("bad_event", "The event has no id.");
    JsonNode o = event.path("data").path("object");
    return switch (event.path("type").asString("")) {
      case "checkout.session.completed" -> new Event(id, Event.SUBSCRIBED, uuid(firstText(o.path("client_reference_id"), o.path("metadata").path("cb_tenant"))),
          ProviderHttp.text(o.path("customer")), ProviderHttp.text(o.path("subscription")), "active", 0, currency(o), "", null, null, null, null, null, null, null, false);
      case "invoice.paid", "invoice.payment_failed" -> {
        JsonNode details = o.path("parent").path("subscription_details");
        String sub = firstText(o.path("subscription"), details.path("subscription"));
        UUID tenant = uuid(firstText(o.path("subscription_details").path("metadata").path("cb_tenant"), details.path("metadata").path("cb_tenant")));
        boolean paid = event.path("type").asString("").equals("invoice.paid");
        String number = ProviderHttp.text(o.path("number"));
        yield new Event(id, paid ? Event.PAID : Event.FAILED, tenant, ProviderHttp.text(o.path("customer")), sub, paid ? "active" : "past_due",
            o.path(paid ? "amount_paid" : "amount_due").asLong(0), currency(o), number == null ? "Subscription" : "Invoice " + number,
            epoch(o.path("lines").path("data").path(0).path("period").path("end")), ProviderHttp.text(o.path("hosted_invoice_url")),
            null, null, null, null, null, false);
      }
      case "customer.subscription.created", "customer.subscription.updated" -> {
        JsonNode item = o.path("items").path("data").path(0);
        OffsetDateTime end = epoch(item.path("current_period_end"));
        if (end == null) end = epoch(o.path("current_period_end"));
        yield new Event(id, Event.UPDATED, uuid(ProviderHttp.text(o.path("metadata").path("cb_tenant"))), ProviderHttp.text(o.path("customer")),
            ProviderHttp.text(o.path("id")), o.path("status").asString("active"), 0, currency(o), "", end, null, null, null, null, null,
            item.path("quantity").isMissingNode() ? null : item.path("quantity").asInt(), o.path("cancel_at_period_end").asBoolean(false));
      }
      case "customer.subscription.deleted" -> new Event(id, Event.CANCELLED, uuid(ProviderHttp.text(o.path("metadata").path("cb_tenant"))),
          ProviderHttp.text(o.path("customer")), ProviderHttp.text(o.path("id")), "cancelled", 0, currency(o), "", null, null, null, null, null, null, null, false);
      default -> Event.ignored(id);
    };
  }

  /** Stripe's scheme: {@code t=<seconds>,v1=<hex>[,v1=...]}, HMAC-SHA256 over "t.body", and a five-minute window against replays. */
  void verify(String body, @Nullable String header, Instant now) {
    if (header == null || header.isBlank()) throw ProviderHttp.badSignature();
    String t = null;
    var signatures = new java.util.ArrayList<String>();
    for (String part : header.split(",")) {
      String[] kv = part.strip().split("=", 2);
      if (kv.length != 2) continue;
      if (kv[0].equals("t")) t = kv[1];
      else if (kv[0].equals("v1")) signatures.add(kv[1]);
    }
    if (t == null || signatures.isEmpty()) throw ProviderHttp.badSignature();
    long ts;
    try {
      ts = Long.parseLong(t);
    } catch (NumberFormatException e) {
      throw ProviderHttp.badSignature();
    }
    if (Math.abs(now.getEpochSecond() - ts) > TOLERANCE_SECONDS) throw ProviderHttp.badSignature();
    String expected = ProviderHttp.hmac("HmacSHA256", webhookSecret, t + "." + body);
    if (signatures.stream().noneMatch(s -> ProviderHttp.same(expected, s))) throw ProviderHttp.badSignature();
  }

  private static String currency(JsonNode o) {
    String c = ProviderHttp.text(o.path("currency"));
    return c == null ? "USD" : c.toUpperCase();
  }

  private static @Nullable OffsetDateTime epoch(JsonNode n) {
    if (n == null || !n.isNumber()) return null;
    return OffsetDateTime.ofInstant(Instant.ofEpochSecond(n.asLong()), ZoneOffset.UTC);
  }

  private static @Nullable String firstText(JsonNode a, JsonNode b) {
    String s = ProviderHttp.text(a);
    return s != null ? s : ProviderHttp.text(b);
  }

  static @Nullable UUID uuid(@Nullable String s) {
    if (s == null) return null;
    try {
      return UUID.fromString(s);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }
}
