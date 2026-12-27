package com.companybrain.billing;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * Paystack (decision d-14): works for a Kenya-registered seller, with cards and M-Pesa. A Paystack plan has one fixed
 * amount and no quantity, so each workspace gets its own plan priced at seats x seat price. A seat change makes a new plan,
 * charges the extra seats for what is left of the period on the saved card, and moves the subscription to the new plan from
 * the next renewal. Events are signed in x-paystack-signature (hex HMAC-SHA512 of the body with the secret key).
 */
@Component
class PaystackBillingProvider implements BillingProvider {
  /** Paystack's smallest charge is about one unit of the currency; anything less isn't worth a card charge. */
  private static final long MIN_CHARGE = 100;
  private final String api;
  private final String secretKey;

  PaystackBillingProvider(@Value("${cb.billing.paystack.secret-key:}") String secretKey,
      @Value("${cb.billing.paystack.api-url:https://api.paystack.co}") String api) {
    this.secretKey = secretKey == null ? "" : secretKey;
    this.api = api.replaceAll("/+$", "");
  }

  @Override
  public String key() {
    return "paystack";
  }

  @Override
  public boolean enabled() {
    return !secretKey.isBlank();
  }

  private JsonNode call(String method, String path, @Nullable Object body) {
    JsonNode r = ProviderHttp.json(method, api + path, secretKey, body);
    if (!r.path("status").asBoolean(true)) throw ApiException.conflict("billing_provider_error", "Paystack turned that down. Try again, or ask your administrator.");
    return r.path("data");
  }

  private String plan(String name, long amount, String currency, String interval) {
    var p = call("POST", "/plan", Map.of("name", name, "amount", amount, "currency", currency, "interval", interval.equals("year") ? "annually" : "monthly"));
    String code = ProviderHttp.text(p.path("plan_code"));
    if (code == null) throw ApiException.conflict("billing_provider_error", "Paystack didn't create the plan. Try again.");
    return code;
  }

  private static String planName(String planName, int seats, String interval, UUID tenant) {
    return "Company Brain " + planName + ", " + seats + (seats == 1 ? " seat" : " seats") + ", " + (interval.equals("year") ? "yearly" : "monthly")
        + " (" + tenant.toString().substring(0, 8) + ")";
  }

  @Override
  public Checkout checkout(CheckoutRequest r) {
    long amount = r.seatAmount() * r.seats();
    String code = plan(planName(r.planName(), r.seats(), r.interval(), r.tenantId()), amount, r.currency(), r.interval());
    var metadata = new LinkedHashMap<String, Object>();
    metadata.put("cb_tenant", r.tenantId().toString());
    metadata.put("cb_plan", r.plan());
    metadata.put("cb_seats", r.seats());
    metadata.put("cancel_action", r.cancelUrl());
    var t = call("POST", "/transaction/initialize", Map.of("email", r.email(), "amount", amount, "currency", r.currency(), "plan", code,
        "callback_url", r.successUrl(), "metadata", metadata));
    String url = ProviderHttp.text(t.path("authorization_url"));
    if (url == null) throw ApiException.conflict("billing_provider_error", "Paystack didn't return a payment page. Try again.");
    return new Checkout(url, null, code);
  }

  @Override
  public @Nullable String manageUrl(String customerId, @Nullable String subscriptionId, String returnUrl) {
    if (subscriptionId == null) return null;
    return ProviderHttp.text(call("GET", "/subscription/" + subscriptionId + "/manage/link", null).path("link"));
  }

  /** What the extra seats cost for the part of the period still to come, in the smallest unit. */
  static long prorated(int fromSeats, int toSeats, long seatAmount, String interval, @Nullable OffsetDateTime periodEnd, OffsetDateTime now) {
    if (toSeats <= fromSeats || periodEnd == null || !periodEnd.isAfter(now)) return 0;
    OffsetDateTime start = interval.equals("year") ? periodEnd.minusYears(1) : periodEnd.minusMonths(1);
    double left = Duration.between(now.isAfter(start) ? now : start, periodEnd).toSeconds();
    double whole = Duration.between(start, periodEnd).toSeconds();
    return Math.round((toSeats - fromSeats) * seatAmount * Math.min(1.0, left / whole));
  }

  @Override
  public SeatChange updateSeats(Held h, int seats) {
    if (h.customerId() == null || h.authorization() == null || h.token() == null || h.email() == null) {
      throw ApiException.conflict("billing_not_ready", "Paystack hasn't confirmed the first payment yet. Try again in a minute.");
    }
    UUID tenant = com.companybrain.shared.TenantContext.require();
    long extra = prorated(h.seats(), seats, h.seatAmount(), h.interval(), h.periodEnd(), OffsetDateTime.now());
    if (extra >= MIN_CHARGE) {
      call("POST", "/transaction/charge_authorization", Map.of("authorization_code", h.authorization(), "email", h.email(), "amount", extra,
          "currency", h.currency(), "metadata", Map.of("cb_tenant", tenant.toString(), "cb_kind", "seats", "cb_seats", seats)));
    } else {
      extra = 0;
    }
    String code = plan(planName(h.planName(), seats, h.interval(), tenant), h.seatAmount() * seats, h.currency(), h.interval());
    call("POST", "/subscription/disable", Map.of("code", h.subscriptionId(), "token", h.token()));
    var body = new LinkedHashMap<String, Object>();
    body.put("customer", h.customerId());
    body.put("plan", code);
    body.put("authorization", h.authorization());
    if (h.periodEnd() != null && h.periodEnd().isAfter(OffsetDateTime.now())) body.put("start_date", h.periodEnd().toString());
    var sub = call("POST", "/subscription", body);
    String id = ProviderHttp.text(sub.path("subscription_code"));
    if (id == null) throw ApiException.conflict("billing_provider_error", "Paystack didn't move the subscription. Ask support to check it.");
    return new SeatChange(id, code, ProviderHttp.text(sub.path("email_token")), extra);
  }

  @Override
  public void cancelAtPeriodEnd(Held h) {
    if (h.token() == null) throw ApiException.conflict("billing_not_ready", "Paystack hasn't confirmed the subscription yet. Try again in a minute.");
    // Paystack stops future charges at once; the period already paid for stays ours to honour.
    call("POST", "/subscription/disable", Map.of("code", h.subscriptionId(), "token", h.token()));
  }

  @Override
  public void cancel(String subscriptionId) {
    var sub = call("GET", "/subscription/" + subscriptionId, null);
    String token = ProviderHttp.text(sub.path("email_token"));
    if (token != null) call("POST", "/subscription/disable", Map.of("code", subscriptionId, "token", token));
  }

  // ---- events -----------------------------------------------------------------------------------------

  @Override
  public Event parse(String body, Map<String, String> headers) {
    if (secretKey.isBlank()) throw ApiException.notFound("Not found.");
    if (!ProviderHttp.same(ProviderHttp.hmac("HmacSHA512", secretKey, body), headers.get("x-paystack-signature"))) throw ProviderHttp.badSignature();
    JsonNode event = ProviderHttp.JSON.readTree(body);
    JsonNode d = event.path("data");
    String type = event.path("event").asString("");
    String customer = ProviderHttp.text(d.path("customer").path("customer_code"));
    String currency = ProviderHttp.text(d.path("currency"));
    currency = currency == null ? "USD" : currency.toUpperCase();
    return switch (type) {
      case "charge.success" -> {
        JsonNode meta = metadata(d.path("metadata"));
        JsonNode auth = d.path("authorization");
        boolean reusable = auth.path("reusable").asBoolean(false);
        String card = ProviderHttp.text(auth.path("last4")) == null ? null
            : (auth.path("brand").asString("Card").strip() + " ending " + auth.path("last4").asString()).strip();
        String channel = auth.path("channel").asString("");
        if (card == null && channel.equals("mobile_money")) card = "Mobile money " + auth.path("mobile_money_number").asString("").strip();
        boolean seats = "seats".equals(meta.path("cb_kind").asString(""));
        yield new Event("charge:" + d.path("id").asString(d.path("reference").asString("")), Event.PAID,
            StripeBillingProvider.uuid(ProviderHttp.text(meta.path("cb_tenant"))), customer, null, "active", d.path("amount").asLong(0), currency,
            seats ? "Extra seats for this period" : "Subscription", null, null, ProviderHttp.text(d.path("plan").path("plan_code")), null,
            reusable ? ProviderHttp.text(auth.path("authorization_code")) : null, card, null, false);
      }
      case "subscription.create" -> new Event("sub:" + d.path("subscription_code").asString(""), Event.SUBSCRIBED, null, customer,
          ProviderHttp.text(d.path("subscription_code")), "active", 0, currency, "", date(d.path("next_payment_date")), null,
          ProviderHttp.text(d.path("plan").path("plan_code")), ProviderHttp.text(d.path("email_token")),
          ProviderHttp.text(d.path("authorization").path("authorization_code")), null, null, false);
      case "invoice.payment_failed" -> new Event("inv:" + d.path("invoice_code").asString(""), Event.FAILED, null, customer,
          ProviderHttp.text(d.path("subscription").path("subscription_code")), "past_due", d.path("amount").asLong(0), currency, "", null, null,
          null, null, null, null, null, false);
      case "invoice.update" -> d.path("paid").asBoolean(false)
          ? new Event("inv:" + d.path("invoice_code").asString(""), Event.UPDATED, null, customer, ProviderHttp.text(d.path("subscription").path("subscription_code")),
              "active", 0, currency, "", date(d.path("subscription").path("next_payment_date")), null, null, null, null, null, null, false)
          : Event.ignored("inv:" + d.path("invoice_code").asString(""));
      case "subscription.not_renew", "subscription.disable" -> new Event("sub-end:" + d.path("subscription_code").asString(""), Event.CANCELLED, null, customer,
          ProviderHttp.text(d.path("subscription_code")), "cancelled", 0, currency, "", date(d.path("next_payment_date")), null,
          ProviderHttp.text(d.path("plan").path("plan_code")), null, null, null, null, true);
      default -> Event.ignored(type + ":" + d.path("id").asString(""));
    };
  }

  /** Paystack echoes metadata back as an object or, sometimes, as a JSON string. */
  private static JsonNode metadata(JsonNode m) {
    if (m.isString()) {
      try {
        return ProviderHttp.JSON.readTree(m.asString());
      } catch (RuntimeException e) {
        return ProviderHttp.JSON.createObjectNode();
      }
    }
    return m;
  }

  private static @Nullable OffsetDateTime date(JsonNode n) {
    String s = ProviderHttp.text(n);
    if (s == null) return null;
    try {
      return OffsetDateTime.parse(s);
    } catch (java.time.format.DateTimeParseException e) {
      return null;
    }
  }
}
