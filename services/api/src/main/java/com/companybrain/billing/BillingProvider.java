package com.companybrain.billing;

import java.time.OffsetDateTime;

/** What the platform needs from a payment provider. One implementation talks to a REST provider; tests use a stand-in server. */
interface BillingProvider {
  boolean enabled();

  /** Creates the provider's customer record for a workspace and returns its id. */
  String createCustomer(String name, String email, String reference);

  record Subscription(String id, String status, OffsetDateTime currentPeriodEnd) {}

  Subscription subscribe(String customerId, String plan, int seats);

  void cancel(String subscriptionId);
}
