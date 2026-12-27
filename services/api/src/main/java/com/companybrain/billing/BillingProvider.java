package com.companybrain.billing;

import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

/**
 * What the platform needs from a payment provider (ADR 0049). Paystack and Stripe are real adapters; the small REST
 * contract stays for tests. One is chosen per install with {@code cb.billing.provider}. Providers are always called
 * outside a database transaction, and their errors never carry a response body, which could echo keys.
 */
interface BillingProvider {
  /** paystack, stripe or rest. */
  String key();

  boolean enabled();

  /** Whether the owner pays on the provider's own page (Paystack, Stripe) rather than being charged directly. */
  default boolean hostedCheckout() {
    return true;
  }

  /** What a checkout is for: the plan, its seats and the price of one seat for one interval, in the smallest unit. */
  record CheckoutRequest(UUID tenantId, String workspaceName, String email, @Nullable String customerId, String plan, String planName, int seats,
      long seatAmount, String currency, String interval, String successUrl, String cancelUrl) {}

  /** The page to send the owner to, the customer if the provider made one already, and the plan it made (Paystack prices per plan). */
  record Checkout(String url, @Nullable String customerId, @Nullable String planCode) {}

  Checkout checkout(CheckoutRequest request);

  /** The provider's page where the owner changes the card or downloads invoices; null when it has none. */
  @Nullable String manageUrl(String customerId, @Nullable String subscriptionId, String returnUrl);

  /** What the account holds that a seat change or a cancellation needs. Paystack needs its token and card authorisation. */
  record Held(String subscriptionId, @Nullable String customerId, @Nullable String token, @Nullable String authorization, @Nullable String email,
      String plan, String planName, int seats, long seatAmount, String currency, String interval, @Nullable OffsetDateTime periodEnd) {}

  /** What changed after a seat change: Paystack replaces its subscription, so the ids may be new. */
  record SeatChange(String subscriptionId, @Nullable String planCode, @Nullable String token, long proratedCharged) {}

  /** Changes the seat count; more seats are charged for what is left of the period, fewer take effect at renewal. */
  SeatChange updateSeats(Held held, int seats);

  /** Stops renewal at the end of the paid period. */
  void cancelAtPeriodEnd(Held held);

  /** Ends it now (used only when no period is paid for). */
  void cancel(String subscriptionId);

  // ---- events -----------------------------------------------------------------------------------------

  /** A provider event in our own words. Anything we don't act on comes back as {@code ignored}. */
  record Event(String id, String type, @Nullable UUID tenantId, @Nullable String customerId, @Nullable String subscriptionId,
      @Nullable String status, long amount, String currency, String description, @Nullable OffsetDateTime periodEnd,
      @Nullable String invoiceUrl, @Nullable String planCode, @Nullable String token, @Nullable String authorization,
      @Nullable String card, @Nullable Integer seats, boolean cancelAtPeriodEnd) {

    static final String PAID = "paid", FAILED = "failed", SUBSCRIBED = "subscribed", UPDATED = "updated", CANCELLED = "cancelled", IGNORED = "ignored";

    static Event ignored(String id) {
      return new Event(id, IGNORED, null, null, null, null, 0, "USD", "", null, null, null, null, null, null, null, false);
    }
  }

  /** Checks the signature against the raw body and reads the event. Throws when the signature is wrong. */
  Event parse(String body, Map<String, String> headers);
}
