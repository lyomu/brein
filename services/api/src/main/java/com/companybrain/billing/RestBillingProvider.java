package com.companybrain.billing;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * A small REST contract kept for tests and stand-ins: POST /customers, POST /subscriptions, PATCH and DELETE
 * /subscriptions/{id}, bearer key. It charges directly, with no hosted page. Its events arrive on the workspace's own
 * address, signed with a hex HMAC-SHA256 of the body in X-Billing-Signature.
 */
@Component
class RestBillingProvider implements BillingProvider {
  private final String url;
  private final String key;
  private final String webhookSecret;

  RestBillingProvider(@Value("${cb.billing.provider-url:}") String url, @Value("${cb.billing.api-key:}") String key,
      @Value("${cb.billing.webhook-secret:}") String webhookSecret) {
    this.url = url == null ? "" : url.replaceAll("/+$", "");
    this.key = key == null ? "" : key;
    this.webhookSecret = webhookSecret == null ? "" : webhookSecret;
  }

  @Override
  public String key() {
    return "rest";
  }

  @Override
  public boolean enabled() {
    return !url.isBlank();
  }

  @Override
  public boolean hostedCheckout() {
    return false;
  }

  boolean acceptsEvents() {
    return !webhookSecret.isBlank();
  }

  String createCustomer(String name, String email, String reference) {
    return ProviderHttp.json("POST", url + "/customers", key, Map.of("name", name, "email", email, "reference", reference)).path("id").asString();
  }

  record Subscription(String id, String status, @Nullable OffsetDateTime currentPeriodEnd) {}

  Subscription subscribe(String customerId, String plan, int seats) {
    var r = ProviderHttp.json("POST", url + "/subscriptions", key, Map.of("customer", customerId, "plan", plan, "seats", seats));
    String end = r.path("currentPeriodEnd").asString("");
    return new Subscription(r.path("id").asString(), r.path("status").asString("active"), end.isBlank() ? null : OffsetDateTime.parse(end));
  }

  @Override
  public Checkout checkout(CheckoutRequest request) {
    throw new UnsupportedOperationException("The REST provider charges directly.");
  }

  @Override
  public @Nullable String manageUrl(String customerId, @Nullable String subscriptionId, String returnUrl) {
    return null;
  }

  @Override
  public SeatChange updateSeats(Held held, int seats) {
    ProviderHttp.json("PATCH", url + "/subscriptions/" + held.subscriptionId(), key, Map.of("seats", seats));
    return new SeatChange(held.subscriptionId(), null, null, 0);
  }

  @Override
  public void cancelAtPeriodEnd(Held held) {
    cancel(held.subscriptionId());
  }

  @Override
  public void cancel(String subscriptionId) {
    ProviderHttp.json("DELETE", url + "/subscriptions/" + subscriptionId, key, null);
  }

  @Override
  public Event parse(String body, Map<String, String> headers) {
    if (webhookSecret.isBlank()) throw ApiException.notFound("Not found.");
    if (!ProviderHttp.same(ProviderHttp.hmac("HmacSHA256", webhookSecret, body), headers.get("x-billing-signature"))) throw ProviderHttp.badSignature();
    JsonNode event = ProviderHttp.JSON.readTree(body);
    String id = event.path("id").asString("");
    if (id.isBlank()) throw ApiException.badRequest("bad_event", "The event has no id.");
    JsonNode data = event.path("data");
    String type = switch (event.path("type").asString("")) {
      case "invoice.paid" -> Event.PAID;
      case "invoice.payment_failed" -> Event.FAILED;
      case "subscription.updated" -> Event.UPDATED;
      case "subscription.cancelled" -> Event.CANCELLED;
      default -> Event.IGNORED;
    };
    return new Event(id, type, TenantContext.current().orElse(null), null, null, data.path("status").asString("active"),
        data.path("amountCents").asLong(0), "USD", data.path("description").asString(""), null, null, null, null, null, null, null, false);
  }
}
