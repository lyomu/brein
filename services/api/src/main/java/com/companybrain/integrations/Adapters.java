package com.companybrain.integrations;

import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import tools.jackson.databind.JsonNode;

/** The providers. Each is a few calls; the shapes follow each provider's published API. */
final class Adapters {
  private Adapters() {}

  static final class Google implements Adapter {
    public String id() { return "google"; }
    public String label() { return "Google Workspace"; }
    public boolean workspaceLevel() { return false; }
    public String calendarScope() { return "auth/calendar"; }
    public String signature() { return "channel-token"; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var me = Http.get(c.apiBase() + "/oauth2/v3/userinfo", token, Map.of());
      return me.path("email").asString(me.path("name").asString("Google account"));
    }

    public List<ExtEvent> listEvents(IntegrationProperties.ProviderConfig c, String token, Instant from, Instant to) {
      // singleEvents=false: a series comes once with its rule, changed and cancelled dates separately
      String window = "timeMin=" + Http.enc(from.toString()) + "&timeMax=" + Http.enc(to.toString());
      var res = Http.get(c.apiBase() + "/calendar/v3/calendars/primary/events?singleEvents=false&maxResults=2500&" + window, token, Map.of());
      return CalendarWire.googleList(res.path("items"),
          id -> Http.get(c.apiBase() + "/calendar/v3/calendars/primary/events/" + Http.enc(id) + "/instances?maxResults=500&" + window, token, Map.of()));
    }

    public Written insertEvent(IntegrationProperties.ProviderConfig c, String token, OutEvent e) {
      var r = Http.postJson(c.apiBase() + "/calendar/v3/calendars/primary/events", token, CalendarWire.googleBody(e));
      return new Written(r.path("id").asString(), r.path("etag").asString(""));
    }

    public Written updateEvent(IntegrationProperties.ProviderConfig c, String token, String id, OutEvent e) {
      var r = Http.patchJson(c.apiBase() + "/calendar/v3/calendars/primary/events/" + Http.enc(id), token, CalendarWire.googleBody(e));
      return new Written(id, r.path("etag").asString(""));
    }

    public void deleteEvent(IntegrationProperties.ProviderConfig c, String token, String id) {
      Http.delete(c.apiBase() + "/calendar/v3/calendars/primary/events/" + Http.enc(id), token);
    }

    public boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
      // Revoking the refresh token withdraws the whole grant.
      Http.postForm(Adapter.revokeUrl(c), Map.of("token", refresh != null ? refresh : access));
      return true;
    }
  }

  static final class Microsoft implements Adapter {
    public String id() { return "microsoft"; }
    public String label() { return "Microsoft 365"; }
    public boolean workspaceLevel() { return false; }
    public String calendarScope() { return "Calendars.ReadWrite"; }
    public String signature() { return "client-state"; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var me = Http.get(c.apiBase() + "/v1.0/me", token, Map.of());
      return me.path("userPrincipalName").asString(me.path("displayName").asString("Microsoft account"));
    }

    public List<ExtEvent> listEvents(IntegrationProperties.ProviderConfig c, String token, Instant from, Instant to) {
      var utc = Map.of("Prefer", "outlook.timezone=\"UTC\"");
      var res = Http.get(c.apiBase() + "/v1.0/me/calendarView?$top=1000&startDateTime=" + Http.enc(from.toString()) + "&endDateTime=" + Http.enc(to.toString()), token, utc);
      return CalendarWire.graphList(res, id -> Http.get(c.apiBase() + "/v1.0/me/events/" + Http.enc(id), token, utc));
    }

    public Written insertEvent(IntegrationProperties.ProviderConfig c, String token, OutEvent e) {
      var r = Http.postJson(c.apiBase() + "/v1.0/me/events", token, CalendarWire.graphBody(e));
      return new Written(r.path("id").asString(), r.path("changeKey").asString(""));
    }

    public Written updateEvent(IntegrationProperties.ProviderConfig c, String token, String id, OutEvent e) {
      var r = Http.patchJson(c.apiBase() + "/v1.0/me/events/" + Http.enc(id), token, CalendarWire.graphBody(e));
      return new Written(id, r.path("changeKey").asString(""));
    }

    public void deleteEvent(IntegrationProperties.ProviderConfig c, String token, String id) {
      Http.delete(c.apiBase() + "/v1.0/me/events/" + Http.enc(id), token);
    }
  }

  static final class GitHub implements Adapter {
    public String id() { return "github"; }
    public String label() { return "GitHub"; }
    public boolean workspaceLevel() { return false; }
    public String signature() { return "hmac-sha256"; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      return Http.get(c.apiBase() + "/user", token, Map.of("X-GitHub-Api-Version", "2022-11-28")).path("login").asString("GitHub account");
    }

    public String check(IntegrationProperties.ProviderConfig c, String token) {
      var repos = Http.get(c.apiBase() + "/user/repos?per_page=100", token, Map.of("X-GitHub-Api-Version", "2022-11-28"));
      return "Can see " + (repos.isArray() ? repos.size() : 0) + " repositories";
    }

    public boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
      String pair = c.clientId() + ":" + (c.clientSecret() == null ? "" : c.clientSecret());
      Http.deleteJson(c.apiBase() + "/applications/" + Http.enc(c.clientId()) + "/grant",
          Map.of("Authorization", "Basic " + java.util.Base64.getEncoder().encodeToString(pair.getBytes(java.nio.charset.StandardCharsets.UTF_8)),
              "X-GitHub-Api-Version", "2022-11-28"),
          Map.of("access_token", access));
      return true;
    }
  }

  static final class Slack implements Adapter {
    public String id() { return "slack"; }
    public String label() { return "Slack"; }
    public boolean workspaceLevel() { return true; }
    public String signature() { return "slack-v0"; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.postJson(c.apiBase() + "/auth.test", token, Map.of());
      if (!r.path("ok").asBoolean(false)) throw new Http.Failure(0, "Slack refused the token (" + r.path("error").asString("unknown") + ").");
      return r.path("team").asString("Slack workspace");
    }

    public void post(IntegrationProperties.ProviderConfig c, String token, @Nullable String channel, String text) {
      if (channel == null || channel.isBlank()) throw new Http.Failure(0, "Choose a Slack channel.");
      var r = Http.postJson(c.apiBase() + "/chat.postMessage", token, Map.of("channel", channel, "text", text));
      if (!r.path("ok").asBoolean(false)) throw new Http.Failure(0, "Slack did not post the message (" + r.path("error").asString("unknown") + ").");
    }

    public boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
      var r = Http.postForm(c.apiBase() + "/auth.revoke", Map.of(), Map.of("Authorization", "Bearer " + access));
      if (!r.path("ok").asBoolean(false)) throw new Http.Failure(0, "Slack did not withdraw the token (" + r.path("error").asString("unknown") + ").");
      return true;
    }
  }

  static final class Teams implements Adapter {
    public String id() { return "teams"; }
    public String label() { return "Microsoft Teams"; }
    public boolean workspaceLevel() { return true; }

    public String account(IntegrationProperties.ProviderConfig c, String webhook) {
      return "Teams channel";
    }

    public void post(IntegrationProperties.ProviderConfig c, String webhook, @Nullable String channel, String text) {
      Http.postJson(webhook, null, Map.of("text", text));
    }
  }

  /** HubSpot (CRM). Account name from the account-info API; the check reads one contact to prove the scope. */
  static final class HubSpot implements Adapter {
    public String id() { return "hubspot"; }
    public String label() { return "HubSpot"; }
    public boolean workspaceLevel() { return true; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.get(c.apiBase() + "/account-info/v3/details", token, Map.of());
      return "HubSpot account " + r.path("portalId").asString("");
    }

    public String check(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.get(c.apiBase() + "/crm/v3/objects/contacts?limit=1", token, Map.of());
      return "Can read contacts" + (r.path("results").isArray() ? "" : " (none returned)");
    }

    public boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
      if (refresh == null) return false;
      Http.delete(c.apiBase() + "/oauth/v1/refresh-tokens/" + Http.enc(refresh), null);
      return true;
    }
  }

  /** Salesforce (CRM). The login host answers the OpenID user-info call for the signed-in person. */
  static final class Salesforce implements Adapter {
    public String id() { return "salesforce"; }
    public String label() { return "Salesforce"; }
    public boolean workspaceLevel() { return true; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.get(c.apiBase() + "/services/oauth2/userinfo", token, Map.of());
      return r.path("organization_id").asString("").isBlank() ? r.path("name").asString("Salesforce user") : r.path("name").asString("Salesforce user") + " (" + r.path("organization_id").asString() + ")";
    }

    public boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
      Http.postForm(Adapter.revokeUrl(c), Map.of("token", refresh != null ? refresh : access));
      return true;
    }
  }

  /** Figma (design files). */
  static final class Figma implements Adapter {
    public String id() { return "figma"; }
    public String label() { return "Figma"; }
    public boolean workspaceLevel() { return false; }
    public boolean tokenBasicAuth() { return true; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.get(c.apiBase() + "/v1/me", token, Map.of());
      return r.path("handle").asString(r.path("email").asString("Figma account"));
    }
  }

  /** Zoom (meetings). The check counts upcoming meetings. */
  static final class Zoom implements Adapter {
    public String id() { return "zoom"; }
    public String label() { return "Zoom"; }
    public boolean workspaceLevel() { return false; }
    public boolean tokenBasicAuth() { return true; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.get(c.apiBase() + "/users/me", token, Map.of());
      return r.path("email").asString(r.path("display_name").asString("Zoom account"));
    }

    public String check(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.get(c.apiBase() + "/users/me/meetings?type=upcoming&page_size=30", token, Map.of());
      return "Can see " + (r.path("meetings").isArray() ? r.path("meetings").size() : 0) + " upcoming meetings";
    }

    public boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
      String pair = c.clientId() + ":" + (c.clientSecret() == null ? "" : c.clientSecret());
      Http.postForm(Adapter.revokeUrl(c), Map.of("token", access),
          Map.of("Authorization", "Basic " + java.util.Base64.getEncoder().encodeToString(pair.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
      return true;
    }
  }

  /** Dropbox (documents). Its API takes POST with no body for "no arguments". */
  static final class Dropbox implements Adapter {
    public String id() { return "dropbox"; }
    public String label() { return "Dropbox"; }
    public boolean workspaceLevel() { return false; }

    public String account(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.postEmpty(c.apiBase() + "/users/get_current_account", token);
      return r.path("name").path("display_name").asString("Dropbox account");
    }

    public String check(IntegrationProperties.ProviderConfig c, String token) {
      var r = Http.postJson(c.apiBase() + "/files/list_folder", token, Map.of("path", "", "limit", 20));
      return "Can list " + (r.path("entries").isArray() ? r.path("entries").size() : 0) + " items at the top level";
    }

    public boolean revoke(IntegrationProperties.ProviderConfig c, String access, @Nullable String refresh) {
      Http.postEmpty(c.apiBase() + "/auth/token/revoke", access);
      return true;
    }
  }
}
