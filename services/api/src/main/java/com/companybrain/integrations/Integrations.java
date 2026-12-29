package com.companybrain.integrations;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.automation.UrlGuard;
import com.companybrain.identity.SecretBox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/**
 * Connections to outside services. Calls to a provider never happen inside a database transaction:
 * each step reads or writes in a short transaction of its own, and the outside call happens between them.
 * Tokens are sealed at rest and never returned by the API.
 */
@Service
public class Integrations {
  private static final int STATE_MINUTES = 10;

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final TransactionTemplate fresh;
  private final IntegrationProperties props;
  private final CbProperties cb;
  private final SecretBox box;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final UrlGuard urls;
  private final CalendarSync calendarSync;
  private final com.companybrain.shared.ActingAs actingAs;
  private final com.companybrain.notifications.Notifications notifications;
  private final Map<String, Adapter> adapters = new LinkedHashMap<>();

  Integrations(JdbcClient jdbc, PlatformTransactionManager tm, IntegrationProperties props, CbProperties cb, SecretBox box, PermissionService permissions,
      AuditLog audit, UrlGuard urls, CalendarSync calendarSync, com.companybrain.shared.ActingAs actingAs,
      com.companybrain.notifications.Notifications notifications) {
    this.actingAs = actingAs;
    this.notifications = notifications;
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(tm);
    this.fresh = new TransactionTemplate(tm);
    this.fresh.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    this.props = props;
    this.cb = cb;
    this.box = box;
    this.permissions = permissions;
    this.audit = audit;
    this.urls = urls;
    this.calendarSync = calendarSync;
    for (Adapter a : List.of(new Adapters.Google(), new Adapters.Microsoft(), new Adapters.GitHub(), new Adapters.Slack(), new Adapters.Teams(), new Adapters.HubSpot(), new Adapters.Salesforce(), new Adapters.Figma(), new Adapters.Zoom(), new Adapters.Dropbox())) adapters.put(a.id(), a);
  }

  // ---- views --------------------------------------------------------------------------------

  public record IntegrationView(UUID id, String provider, String account, String scopes,
      @Schema(allowableValues = {"connected", "degraded", "error"}) String status, int failures, @Nullable Instant lastSyncAt, @Nullable Instant lastWebhookAt,
      @Nullable String lastError, String connectedByName, boolean mine, boolean hasWebhookSecret, @Nullable AutoSync lastAutoSync) {}

  /** The last sync the background worker ran on its own (every 15 minutes, for calendars). */
  public record AutoSync(Instant at, boolean ok, String detail) {}

  /**
   * One service. setup says whose app it signs in with: "workspace" (an admin entered it here), "installation" (the server's
   * settings), "none" (no app yet) or "not_needed" (Teams). Managers also see the client id of the workspace's app, the
   * redirect address to register with the service and the scopes it asks for.
   */
  public record ProviderView(String id, String name, boolean configured, boolean workspaceLevel, boolean calendar, boolean canConnect, List<IntegrationView> connections,
      @Schema(allowableValues = {"workspace", "installation", "none", "not_needed"}) String setup, boolean canSetUp, @Nullable String clientId,
      @Nullable String redirectUri, String scopes) {}

  /** A workspace's own app with a service. The secret may be left out on a change to keep the one saved. */
  public record AppInput(@Nullable String clientId, @Nullable String clientSecret) {}

  public record LogEntry(UUID id, String kind, boolean ok, String detail, Instant at) {}

  public record WebhookSetup(String url, String secret) {}

  record Conn(UUID id, String provider, UUID by, @Nullable String access, @Nullable String refresh, @Nullable Instant expiresAt, String scopes, @Nullable String secret) {}

  record WebhookResult(int status, String body, String contentType) {}

  // ---- access -------------------------------------------------------------------------------

  private UUID me() {
    UUID id = CurrentUser.require().membershipId();
    if (!permissions.tenantPermissions(Principal.membership(id)).contains(Permissions.MEMBERS_VIEW)) throw ApiException.forbidden("Integrations are for workspace members.");
    return id;
  }

  private boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  private <T> T inTx(Supplier<T> work) {
    return tx.execute(s -> work.get());
  }

  private Adapter adapter(String provider) {
    var a = adapters.get(provider);
    if (a == null) throw ApiException.notFound("Unknown service.");
    return a;
  }

  private static Instant instant(java.sql.ResultSet rs, int col) throws java.sql.SQLException {
    var t = rs.getObject(col, OffsetDateTime.class);
    return t == null ? null : t.toInstant();
  }

  private static OffsetDateTime at(Instant i) {
    return i == null ? null : OffsetDateTime.ofInstant(i, ZoneOffset.UTC);
  }

  private String slug() {
    return inTx(() -> jdbc.sql("select slug from tenants where id = ?").param(TenantContext.require()).query(String.class).single());
  }

  // ---- listing ------------------------------------------------------------------------------

  public List<ProviderView> list() {
    UUID me = me();
    boolean manages = manages(me);
    String base = manages ? cb.appUrl() : null;
    return inTx(() -> {
      var apps = new java.util.HashMap<String, String>();
      jdbc.sql("select provider, client_id from integration_apps").query((rs, n) -> apps.put(rs.getString(1), rs.getString(2))).list();
      var rows = jdbc.sql("""

              select i.id, i.provider, i.account_label, i.scopes, i.status, i.failures, i.last_sync_at, i.last_webhook_at, i.last_error, u.name,
                     i.connected_by, i.signing_secret is not null, al.at, al.ok, al.detail
              from integrations i join memberships m on m.id = i.connected_by join users u on u.id = m.user_id
              left join lateral (select l.at, l.ok, l.detail from integration_log l where l.integration_id = i.id and l.kind = 'auto-sync'
                                 order by l.at desc limit 1) al on true
              order by i.created_at""")
          .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getInt(6),
              instant(rs, 7), instant(rs, 8), rs.getString(9), rs.getString(10), rs.getObject(11, UUID.class), rs.getBoolean(12),
              rs.getObject(13) == null ? null : new AutoSync(instant(rs, 13), rs.getBoolean(14), rs.getString(15))})
          .list();
      var out = new ArrayList<ProviderView>();
      for (var a : adapters.values()) {
        var cfg = props.of(a.id());
        var conns = new ArrayList<IntegrationView>();
        for (var r : rows) {
          if (!r[1].equals(a.id())) continue;
          boolean mine = r[10].equals(me);
          if (!(mine || manages || a.workspaceLevel())) continue;
          conns.add(new IntegrationView((UUID) r[0], (String) r[1], (String) r[2], (String) r[3], (String) r[4], (int) r[5], (Instant) r[6], (Instant) r[7],
              (String) r[8], (String) r[9], mine, (boolean) r[11], (AutoSync) r[12]));
        }
        boolean own = apps.containsKey(a.id());
        boolean configured = own || cfg.configured();
        String setup = !hasApp(a.id()) ? "not_needed" : own ? "workspace" : cfg.configured() ? "installation" : "none";
        out.add(new ProviderView(a.id(), a.label(), configured, a.workspaceLevel(), a.calendarScope() != null, configured && (!a.workspaceLevel() || manages), conns,
            setup, manages && hasApp(a.id()), manages ? apps.get(a.id()) : null,
            base != null && hasApp(a.id()) ? base + "/api/v1/integrations/callback/" + a.id() : null, cfg.scopes() == null ? "" : cfg.scopes()));
      }
      return out;
    });
  }

  private IntegrationView view(UUID id) {
    for (var p : list()) for (var c : p.connections()) if (c.id().equals(id)) return c;
    throw ApiException.notFound("Connection not found.");
  }

  public List<LogEntry> log(UUID id) {
    UUID me = me();
    boolean manages = manages(me);
    return inTx(() -> {
      var by = jdbc.sql("select connected_by from integrations where id = ?").param(id).query(UUID.class).optional().orElseThrow(() -> ApiException.notFound("Connection not found."));
      if (!by.equals(me) && !manages) throw ApiException.notFound("Connection not found.");
      return jdbc.sql("select id, kind, ok, detail, at from integration_log where integration_id = ? order by at desc limit 30").param(id)
          .query((rs, n) -> new LogEntry(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getString(4), instant(rs, 5))).list();
    });
  }

  // ---- the workspace's own apps --------------------------------------------------------------

  /** Every service but Teams signs in through an app registered with it; Teams connects with a webhook address. */
  private static boolean hasApp(String provider) {
    return !provider.equals("teams");
  }

  /** The settings to sign in with: the workspace's own app when an admin entered one, else the installation's. */
  IntegrationProperties.ProviderConfig config(String provider) {
    var base = props.of(provider);
    if (!hasApp(provider)) return base;
    var app = inTx(() -> jdbc.sql("select client_id, client_secret from integration_apps where provider = ?").param(provider)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional());
    return app.map(r -> new IntegrationProperties.ProviderConfig(r[0], box.open(r[1]), base.authUrl(), base.tokenUrl(), base.apiBase(), base.scopes(), base.pkce()))
        .orElse(base);
  }

  private void requireSetUp(UUID me, String provider) {
    adapter(provider);
    if (!manages(me)) throw ApiException.forbidden("Only people who manage the workspace can set up services.");
    if (!hasApp(provider)) throw ApiException.badRequest("no_app", "Teams connects with an incoming-webhook address, not an app.");
  }

  /** Saves the workspace's app with a service. The secret is sealed and never shown again. */
  public List<ProviderView> saveApp(String provider, AppInput in) {
    UUID me = me();
    requireSetUp(me, provider);
    String clientId = in.clientId() == null ? "" : in.clientId().strip();
    if (clientId.isEmpty() || clientId.length() > 300 || clientId.chars().anyMatch(Character::isWhitespace)) {
      throw ApiException.badRequest("bad_client_id", "Paste the client ID exactly as the service shows it.");
    }
    String secret = in.clientSecret() == null ? "" : in.clientSecret().strip();
    if (secret.length() > 2000) throw ApiException.badRequest("bad_client_secret", "That client secret is too long.");
    inTx(() -> {
      var before = jdbc.sql("select client_id from integration_apps where provider = ?").param(provider).query(String.class).optional();
      if (before.isEmpty() && secret.isEmpty()) throw ApiException.badRequest("secret_needed", "Paste the client secret too.");
      if (before.isEmpty()) {
        jdbc.sql("insert into integration_apps (tenant_id, provider, client_id, client_secret, updated_by) values (?, ?, ?, ?, ?)")
            .params(TenantContext.require(), provider, clientId, box.seal(secret), me).update();
      } else {
        jdbc.sql("update integration_apps set client_id = ?, client_secret = coalesce(?, client_secret), updated_by = ?, updated_at = now() where provider = ?")
            .params(clientId, secret.isEmpty() ? null : box.seal(secret), me, provider).update();
      }
      audit.record("integration.app_saved", "integration_app", provider, Map.of("provider", provider, "newSecret", !secret.isEmpty(),
          "clientChanged", before.map(b -> !b.equals(clientId)).orElse(true)));
      return null;
    });
    return list();
  }

  /** Removes the workspace's app; the service falls back to the installation's app, if it has one. */
  public List<ProviderView> removeApp(String provider) {
    UUID me = me();
    requireSetUp(me, provider);
    inTx(() -> {
      int gone = jdbc.sql("delete from integration_apps where provider = ?").param(provider).update();
      if (gone > 0) audit.record("integration.app_removed", "integration_app", provider, Map.of("provider", provider));
      return null;
    });
    return list();
  }

  // ---- connecting ---------------------------------------------------------------------------

  /**
   * One fixed callback per provider on the shared address, so each provider's app is registered once (ADR 0052 point 6).
   * The state starts with the company's name; the shared address sends the browser on to that company's path, where the
   * usual membership check runs before this callback does.
   */
  private String redirectUri(String provider) {
    return cb.appUrl() + "/api/v1/integrations/callback/" + provider;
  }

  /** The address to send the person to for signing in at the provider. */
  public String startConnect(String provider) {
    UUID me = me();
    var a = adapter(provider);
    var cfg = config(provider);
    if (!cfg.configured() || cfg.authUrl() == null) throw ApiException.conflict("not_configured", a.label() + " isn't set up yet. Someone who manages the workspace can add its app in its settings.");
    if (a.workspaceLevel() && !manages(me)) throw ApiException.forbidden("Only people who manage the workspace can connect " + a.label() + ".");
    if (provider.equals("teams")) throw ApiException.badRequest("use_webhook", "Teams connects with an incoming-webhook address.");
    String state = slug() + "." + OAuth.random();
    String verifier = cfg.usesPkce() ? OAuth.random() : "";
    return inTx(() -> {
      jdbc.sql("delete from integration_states where created_at < now() - make_interval(mins => ?)").param(STATE_MINUTES).update();
      jdbc.sql("insert into integration_states (state, tenant_id, membership_id, provider, verifier) values (?, ?, ?, ?, ?)")
          .params(state, TenantContext.require(), me, provider, verifier).update();
      return OAuth.authorizeUrl(cfg, redirectUri(provider), state, cfg.scopes() == null ? "" : cfg.scopes(), verifier.isEmpty() ? null : verifier);
    });
  }

  /** Finishes the sign-in. Returns where to send the browser next; never throws for a provider problem. */
  public String callback(String provider, @Nullable String code, @Nullable String state, @Nullable String error) {
    UUID me = me();
    var a = adapter(provider);
    var cfg = config(provider);
    String back = "/admin/integrations";
    if (error != null || code == null || state == null) return back + "?error=" + Http.enc("The sign-in was cancelled.");
    String verifier = inTx(() -> {
      var row = jdbc.sql("select membership_id, verifier from integration_states where state = ? and provider = ? and created_at > now() - make_interval(mins => ?)")
          .params(state, provider, STATE_MINUTES).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional();
      jdbc.sql("delete from integration_states where state = ?").param(state).update();
      return row.isPresent() && row.get()[0].equals(me.toString()) ? row.get()[1] : null;
    });
    if (verifier == null) return back + "?error=" + Http.enc("That sign-in link was not valid or has expired. Try again.");
    try {
      var tokens = OAuth.exchange(cfg, code, redirectUri(provider), verifier.isEmpty() ? null : verifier, adapters.get(provider).tokenBasicAuth());
      String account = a.account(cfg, tokens.access());
      String scopes = tokens.scope() != null ? tokens.scope() : cfg.scopes() == null ? "" : cfg.scopes();
      UUID id = inTx(() -> {
        UUID existing = jdbc.sql("select id from integrations where provider = ? and connected_by = ?").params(provider, me).query(UUID.class).optional().orElse(null);
        UUID target = existing != null ? existing : UUID.randomUUID();
        if (existing == null) {
          jdbc.sql("insert into integrations (id, tenant_id, provider, connected_by) values (?, ?, ?, ?)").params(target, TenantContext.require(), provider, me).update();
        }
        jdbc.sql("""
                update integrations set account_label = ?, scopes = ?, access_token = ?, refresh_token = coalesce(?, refresh_token), expires_at = ?,
                       status = 'connected', failures = 0, last_error = null where id = ?""")
            .params(account, scopes, box.seal(tokens.access()), tokens.refresh() == null ? null : box.seal(tokens.refresh()), at(tokens.expiresAt()), target).update();
        note(target, "connect", true, "Connected " + account);
        audit.record("integration.connected", "integration", target, Map.of("provider", provider));
        return target;
      });
      return back + "?connected=" + provider;
    } catch (Http.Failure f) {
      return back + "?error=" + Http.enc(f.getMessage());
    }
  }

  /** Teams has no sign-in: a manager pastes the channel's incoming-webhook address. */
  public IntegrationView connectTeams(String webhookUrl) {
    UUID me = me();
    if (!manages(me)) throw ApiException.forbidden("Only people who manage the workspace can connect Teams.");
    var uri = urls.check(webhookUrl);
    UUID id = inTx(() -> {
      UUID existing = jdbc.sql("select id from integrations where provider = 'teams' and connected_by = ?").param(me).query(UUID.class).optional().orElse(null);
      UUID target = existing != null ? existing : UUID.randomUUID();
      if (existing == null) jdbc.sql("insert into integrations (id, tenant_id, provider, connected_by) values (?, ?, 'teams', ?)").params(target, TenantContext.require(), me).update();
      jdbc.sql("update integrations set account_label = 'Teams channel', scopes = 'incoming-webhook', signing_secret = ?, status = 'connected', failures = 0, last_error = null where id = ?")
          .params(box.seal(uri.toString()), target).update();
      note(target, "connect", true, "Saved the Teams webhook address");
      audit.record("integration.connected", "integration", target, Map.of("provider", "teams"));
      return target;
    });
    return view(id);
  }

  /**
   * Disconnects: first withdraws our access at the provider where it offers that (outside any transaction, and a failure
   * there doesn't stop the disconnect), then deletes our copy of the tokens. Returns what happened at the provider.
   */
  public String disconnect(UUID id) {
    UUID me = me();
    boolean manages = manages(me);
    var row = inTx(() -> jdbc.sql("select connected_by, provider from integrations where id = ?").param(id).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
        .orElseThrow(() -> ApiException.notFound("Connection not found.")));
    if (!row[0].equals(me) && !manages) throw ApiException.notFound("Connection not found.");
    String provider = (String) row[1];
    String atProvider = revokeQuietly(conn(id));
    inTx(() -> {
      jdbc.sql("delete from integrations where id = ?").param(id).update();
      audit.record("integration.disconnected", "integration", id, Map.of("provider", provider, "atProvider", atProvider));
      return null;
    });
    return atProvider;
  }

  /** "revoked", "not_offered" (the provider has no way to withdraw a grant) or "failed". */
  private String revokeQuietly(Conn c) {
    var a = adapters.get(c.provider());
    if (a == null || c.provider().equals("teams") || c.access() == null) return "not_offered";
    try {
      return a.revoke(config(c.provider()), c.access(), c.refresh()) ? "revoked" : "not_offered";
    } catch (Http.Failure | IllegalArgumentException e) {
      return "failed";
    }
  }

  /** A secret the provider will sign webhook calls with. Shown once; stored sealed. Teams has no inbound webhooks. */
  public WebhookSetup webhookSecret(UUID id, @Nullable String secret) {
    UUID me = me();
    boolean manages = manages(me);
    String chosen = secret == null || secret.isBlank() ? OAuth.random() : secret.trim();
    if (chosen.length() < 8 || chosen.length() > 200) throw ApiException.badRequest("bad_secret", "A webhook secret is 8 to 200 characters.");
    String provider = inTx(() -> {
      var row = jdbc.sql("select connected_by, provider from integrations where id = ?").param(id).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
          .orElseThrow(() -> ApiException.notFound("Connection not found."));
      if (!row[0].equals(me) && !manages) throw ApiException.notFound("Connection not found.");
      if (row[1].equals("teams")) throw ApiException.badRequest("no_webhooks", "Teams only receives messages from us.");
      jdbc.sql("update integrations set signing_secret = ? where id = ?").params(box.seal(chosen), id).update();
      return (String) row[1];
    });
    return new WebhookSetup(cb.workspaceApiUrl(slug()) + "/webhooks/integrations/" + id, chosen);
  }

  // ---- tokens and health --------------------------------------------------------------------

  Conn conn(UUID id) {
    return inTx(() -> jdbc.sql("select id, provider, connected_by, access_token, refresh_token, expires_at, scopes, signing_secret from integrations where id = ?")
        .param(id)
        .query((rs, n) -> new Conn(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), open(rs.getString(4)), open(rs.getString(5)), instant(rs, 6),
            rs.getString(7), open(rs.getString(8))))
        .optional().orElseThrow(() -> ApiException.notFound("Connection not found.")));
  }

  private String open(@Nullable String sealed) {
    return sealed == null ? null : box.open(sealed);
  }

  /** The access token, refreshed first when it is about to expire. */
  String freshToken(Conn c) {
    if (c.access() == null) throw new Http.Failure(0, "Not signed in. Reconnect.");
    if (c.expiresAt() != null && c.expiresAt().isBefore(Instant.now().plusSeconds(60))) {
      if (c.refresh() == null) throw new Http.Failure(0, "The sign-in expired. Reconnect.");
      var t = OAuth.refresh(config(c.provider()), c.refresh(), adapters.get(c.provider()).tokenBasicAuth());
      inTx(() -> jdbc.sql("update integrations set access_token = ?, refresh_token = coalesce(?, refresh_token), expires_at = ? where id = ?")
          .params(box.seal(t.access()), t.refresh() == null ? null : box.seal(t.refresh()), at(t.expiresAt()), c.id()).update());
      return t.access();
    }
    return c.access();
  }

  private void note(UUID integrationId, String kind, boolean ok, String detail) {
    jdbc.sql("insert into integration_log (id, tenant_id, integration_id, kind, ok, detail) values (?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), integrationId, kind, ok, detail.length() > 500 ? detail.substring(0, 500) : detail).update();
  }

  /** One failure makes a connection "degraded"; three in a row make it an "error". A success clears both. */
  private void health(UUID id, String kind, boolean ok, String detail) {
    fresh.executeWithoutResult(s -> {
      note(id, kind, ok, detail);
      if (kind.equals("sync") || kind.equals("auto-sync")) {
        if (ok) {
          jdbc.sql("update integrations set failures = 0, status = 'connected', last_error = null, last_sync_at = now() where id = ?").param(id).update();
        } else {
          jdbc.sql("""
                  update integrations set failures = failures + 1, last_error = ?,
                         status = case when failures + 1 >= 3 then 'error' else 'degraded' end where id = ?""")
              .params(detail.length() > 300 ? detail.substring(0, 300) : detail, id).update();
        }
      }
    });
  }

  // ---- sync ---------------------------------------------------------------------------------

  public record SyncResult(IntegrationView connection, String summary) {}

  /** Runs one sync as the person who connected the account. */
  public SyncResult sync(UUID id) {
    UUID me = me();
    var c = conn(id);
    if (!c.by().equals(me)) throw ApiException.notFound("Connection not found.");
    var a = adapter(c.provider());
    if (a.calendarScope() != null && !c.scopes().contains(a.calendarScope())) {
      throw ApiException.conflict("missing_scope", "This connection was made without calendar access. Disconnect and connect again, and allow it.");
    }
    String summary = runSync(c, me, "sync"); // before the view, so it shows the status after this sync
    return new SyncResult(view(id), summary);
  }

  /**
   * A repair a workspace let support make (ADR 0050): runs a connection's sync again as the person who connected it, which also starts a
   * stopped connection again. The support module checks the session's repair first. Returns the status before and after, and what the
   * sync said. Refused when the person who connected it has left.
   */
  public com.companybrain.shared.Repaired syncForSupport(UUID id) {
    if (!com.companybrain.shared.SupportContext.current().map(s -> s.mayRepair("integrations")).orElse(false)) {
      throw ApiException.forbidden("The workspace hasn't allowed this repair.");
    }
    var c = conn(id);
    String before = inTx(() -> jdbc.sql("select status from integrations where id = ?").param(id).query(String.class).single());
    var a = adapter(c.provider());
    String summary = actingAs.run(c.by(), () -> runSync(conn(id), c.by(), "sync"));
    if (summary == null) throw ApiException.conflict("connector_left", "The person who connected this has left. An admin needs to connect it again.");
    String after = inTx(() -> jdbc.sql("select status from integrations where id = ?").param(id).query(String.class).single());
    return new com.companybrain.shared.Repaired("integration", id, "Ran the " + a.label() + " sync again: " + summary,
        java.util.Map.of("status", before), java.util.Map.of("status", after));
  }

  /**
   * The background pass (every 15 minutes): syncs every calendar connection that has calendar access and
   * hasn't stopped, each as the person who connected it. Three failures in a row stop a connection
   * (status error) and tell its owner; connecting again or "Sync now" starts it again.
   */
  public int autoSync() {
    var rows = inTx(() -> jdbc.sql("select id, provider, connected_by, scopes from integrations where status <> 'error' order by created_at")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4)}).list());
    int ran = 0;
    for (var r : rows) {
      var a = adapters.get((String) r[1]);
      if (a == null || a.calendarScope() == null || !config(a.id()).configured() || !((String) r[3]).contains(a.calendarScope())) continue;
      UUID id = (UUID) r[0];
      UUID by = (UUID) r[2];
      var result = actingAs.run(by, () -> runSync(conn(id), by, "auto-sync"));
      if (result == null) continue; // the person left; the connection waits for an admin to remove it
      ran++;
      boolean stopped = inTx(() -> jdbc.sql("select status = 'error' from integrations where id = ?").param(id).query(Boolean.class).single());
      if (stopped) {
        notifications.notify(by, com.companybrain.notifications.NotificationType.INTEGRATION_FAILED,
            "Automatic sync stopped for your " + a.label() + " connection", result, "/admin/integrations", null);
      }
    }
    return ran;
  }

  private String runSync(Conn c, UUID me, String kind) {
    UUID id = c.id();
    var a = adapter(c.provider());
    var cfg = config(c.provider());
    String summary;
    try {
      String token = a.workspaceLevel() ? null : freshToken(c);
      if (a.calendarScope() != null) {
        summary = calendarSync.run(id, me, a, cfg, token).summary();
      } else if (c.provider().equals("teams")) {
        summary = "Webhook address saved";
      } else {
        summary = a.check(cfg, c.access());
      }
      health(id, kind, true, summary);
    } catch (Http.Failure f) {
      summary = f.getMessage();
      health(id, kind, false, summary);
    }
    return summary;
  }

  // ---- webhooks in --------------------------------------------------------------------------

  private static boolean same(String a, String b) {
    return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
  }

  private static String hmac(String secret, String data) {
    try {
      var mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return java.util.HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
    } catch (java.security.GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  /** Checks a call from a provider against the secret saved for that connection, records it, and answers. */
  WebhookResult webhook(UUID id, Map<String, String> headers, @Nullable String validationToken, byte[] raw) {
    Conn c;
    try {
      c = conn(id);
    } catch (ApiException e) {
      return new WebhookResult(404, "{}", "application/json");
    }
    var a = adapters.get(c.provider());
    if (c.secret() == null || a == null || c.provider().equals("teams")) return new WebhookResult(404, "{}", "application/json");
    String body = new String(raw, StandardCharsets.UTF_8);
    JsonNode json = null;
    try {
      if (!body.isBlank() && body.strip().startsWith("{")) json = Http.JSON.readTree(body);
    } catch (RuntimeException ignored) {
      json = null;
    }
    boolean ok = false;
    String what = "";
    switch (a.signature()) {
      case "hmac-sha256" -> {
        String sig = headers.getOrDefault("x-hub-signature-256", "");
        ok = sig.startsWith("sha256=") && same(sig.substring(7), hmac(c.secret(), body));
        what = "event " + headers.getOrDefault("x-github-event", "?");
      }
      case "slack-v0" -> {
        String ts = headers.getOrDefault("x-slack-request-timestamp", "");
        String sig = headers.getOrDefault("x-slack-signature", "");
        try {
          boolean recent = Math.abs(Instant.now().getEpochSecond() - Long.parseLong(ts)) <= 300;
          ok = recent && sig.startsWith("v0=") && same(sig.substring(3), hmac(c.secret(), "v0:" + ts + ":" + body));
        } catch (NumberFormatException e) {
          ok = false;
        }
        what = "slack " + (json == null ? "?" : json.path("type").asString("?"));
      }
      case "channel-token" -> {
        ok = same(headers.getOrDefault("x-goog-channel-token", ""), c.secret());
        what = "calendar " + headers.getOrDefault("x-goog-resource-state", "change");
      }
      case "client-state" -> {
        if (validationToken != null) {
          return new WebhookResult(200, validationToken, "text/plain");
        }
        int n = 0;
        ok = json != null && json.path("value").isArray() && json.path("value").size() > 0;
        if (ok) {
          for (JsonNode v : json.path("value")) {
            n++;
            if (!same(v.path("clientState").asString(""), c.secret())) ok = false;
          }
        }
        what = n + " calendar change(s)";
      }
      default -> ok = false;
    }
    final boolean valid = ok;
    final String line = valid ? "Accepted " + what : "Rejected: the signature did not match";
    fresh.executeWithoutResult(s -> {
      note(id, "webhook", valid, line);
      if (valid) jdbc.sql("update integrations set last_webhook_at = now() where id = ?").param(id).update();
    });
    if (!valid) return new WebhookResult(401, "{\"status\":401,\"code\":\"bad_signature\"}", "application/json");
    if (json != null && "url_verification".equals(json.path("type").asString(""))) {
      return new WebhookResult(200, Http.JSON.writeValueAsString(Map.of("challenge", json.path("challenge").asString(""))), "application/json");
    }
    return new WebhookResult(200, "{}", "application/json");
  }

  // ---- messages out (Slack, Teams) ----------------------------------------------------------

  private Conn workspaceConn(String provider) {
    return inTx(() -> jdbc.sql("select id from integrations where provider = ? and status <> 'error' order by created_at desc limit 1").param(provider)
        .query(UUID.class).optional().map(this::conn).orElse(null));
  }

  private void deliver(Conn c, @Nullable String channel, String text) {
    var a = adapter(c.provider());
    try {
      a.post(config(c.provider()), c.provider().equals("teams") ? c.secret() : c.access(), channel, text);
      health(c.id(), "message", true, "Sent a message" + (channel == null ? "" : " to " + channel));
    } catch (Http.Failure f) {
      health(c.id(), "message", false, f.getMessage());
      throw f;
    }
  }

  /** Sends now (the "send a test message" button). Managers only. */
  public String sendTest(String provider, @Nullable String channel, String text) {
    UUID me = me();
    if (!manages(me)) throw ApiException.forbidden("Only people who manage the workspace can send test messages.");
    var c = workspaceConn(provider);
    if (c == null) throw ApiException.conflict("not_connected", "Connect it first.");
    try {
      deliver(c, channel, text);
      return "Sent";
    } catch (Http.Failure f) {
      throw ApiException.conflict("send_failed", f.getMessage());
    }
  }

  /** For the workflow builder: sends once the surrounding transaction has committed. Returns a line for the run history. */
  String queueMessage(String provider, @Nullable String channel, String text) {
    if (!adapters.containsKey(provider) || !adapters.get(provider).workspaceLevel()) return "Refused: choose Slack or Teams";
    var c = workspaceConn(provider);
    if (c == null) return "Refused: " + adapters.get(provider).label() + " is not connected";
    if (text.isBlank() || text.length() > 3000) return "Refused: the message is empty or too long";
    Runnable send = () -> {
      try {
        deliver(c, channel, text);
      } catch (RuntimeException ignored) {
        // already recorded in the connection's health
      }
    };
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          send.run();
        }
      });
    } else {
      send.run();
    }
    return "Queued a message to " + adapters.get(provider).label();
  }

  /** Counts for the reports. */
  public Map<String, Integer> counts() {
    return inTx(() -> {
      var m = new HashMap<String, Integer>();
      m.put("connected", jdbc.sql("select count(*) from integrations where status = 'connected'").query(Integer.class).single());
      m.put("attention", jdbc.sql("select count(*) from integrations where status <> 'connected'").query(Integer.class).single());
      return m;
    });
  }
}
