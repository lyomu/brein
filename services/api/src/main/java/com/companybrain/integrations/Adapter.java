package com.companybrain.integrations;

import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.util.List;

/** What differs between providers. Everything else (sign-in, tokens, health) is shared. */
interface Adapter {
  /**
   * An event on the other side. A series carries its rule and removed dates; a changed or cancelled date
   * of a series carries {@code seriesId} and the date it replaces; {@code flattenedFrom} names a series
   * whose rule Company Brain can't express, whose dates therefore come one by one.
   */
  record ExtEvent(String id, String title, Instant start, Instant end, String etag, boolean allDay, String timeZone,
      @Nullable com.companybrain.calendar.Events.RecurrenceRule rule, List<Instant> removed, @Nullable String seriesId,
      @Nullable Instant originalStart, boolean cancelled, @Nullable String flattenedFrom) {
    ExtEvent(String id, String title, Instant start, Instant end, String etag) {
      this(id, title, start, end, etag, false, "UTC", null, List.of(), null, null, false, null);
    }
  }

  /** An event to write on the other side: a single event or a whole series with its removed dates. */
  record OutEvent(String title, Instant start, Instant end, boolean allDay, String timeZone,
      @Nullable com.companybrain.calendar.Events.RecurrenceRule rule, List<Instant> removed) {}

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

  default Written insertEvent(IntegrationProperties.ProviderConfig c, String token, OutEvent e) {
    throw new UnsupportedOperationException();
  }

  default Written updateEvent(IntegrationProperties.ProviderConfig c, String token, String id, OutEvent e) {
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

  /**
   * Withdraws our access at the provider when someone disconnects. Returns true when the provider was told, false when
   * it has no way to withdraw a grant (the person then removes the app from their account at the provider).
   */
  default boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
    return false;
  }

  /** The revocation address beside a provider's token address (RFC 7009 style: Google, Salesforce, Zoom). */
  static String revokeUrl(IntegrationProperties.ProviderConfig c) {
    String t = c.tokenUrl() == null ? "" : c.tokenUrl();
    return t.endsWith("/token") ? t.substring(0, t.length() - "/token".length()) + "/revoke" : t;
  }

  /** How a webhook from this provider proves itself. */
  default String signature() {
    return "secret";
  }
}
