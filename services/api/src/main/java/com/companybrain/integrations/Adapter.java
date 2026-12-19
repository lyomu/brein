package com.companybrain.integrations;

import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.util.List;

/** What differs between providers. Everything else (sign-in, tokens, health) is shared. */
interface Adapter {
  /** An event on the other side. */
  record ExtEvent(String id, String title, Instant start, Instant end, String etag) {}

  /** Id and etag of an event we wrote. */
  record Written(String id, String etag) {}

  String id();

  String label();

  /** Slack and Teams belong to the workspace and are connected by managers; the rest are personal accounts. */
  boolean workspaceLevel();

  /** Checks the token works and names the account. */
  String account(IntegrationProperties.ProviderConfig c, String token);

  /** The scope a calendar sync needs, or null when the provider has no calendar. */
  @Nullable
  default String calendarScope() {
    return null;
  }

  default List<ExtEvent> listEvents(IntegrationProperties.ProviderConfig c, String token, Instant from, Instant to) {
    throw new UnsupportedOperationException();
  }

  default Written insertEvent(IntegrationProperties.ProviderConfig c, String token, String title, Instant start, Instant end) {
    throw new UnsupportedOperationException();
  }

  default Written updateEvent(IntegrationProperties.ProviderConfig c, String token, String id, String title, Instant start, Instant end) {
    throw new UnsupportedOperationException();
  }

  default void deleteEvent(IntegrationProperties.ProviderConfig c, String token, String id) {
    throw new UnsupportedOperationException();
  }

  /** A non-calendar health check run by "sync now" (for GitHub, how many repositories the token sees). Returns a line for the log. */
  default String check(IntegrationProperties.ProviderConfig c, String token) {
    return account(c, token);
  }

  /** Posts a message (Slack, Teams). For Teams the "token" is the incoming-webhook address. */
  default void post(IntegrationProperties.ProviderConfig c, String token, @Nullable String channel, String text) {
    throw new UnsupportedOperationException();
  }

  /** Zoom and Figma want the client id and secret in a Basic header when trading a code for a token; the rest take them in the form. */
  default boolean tokenBasicAuth() {
    return false;
  }

  /** How a webhook from this provider proves itself. */
  default String signature() {
    return "secret";
  }
}
