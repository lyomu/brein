package com.companybrain.identity;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeSet;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Workspace settings (time and calendar defaults, defaults for new people, a logo) and the owner's
 * security policy (ADR 0033 update). One row per workspace, made on first save; until then the
 * defaults apply. The policy is read on every signed-in request, so it is cached for 30 seconds and
 * forgotten on every instance (through Redis) the moment it changes.
 */
@Service
public class WorkspaceSettings {
  private static final Logger log = LoggerFactory.getLogger(WorkspaceSettings.class);
  static final String EVICTIONS = "cb:workspace-settings";
  static final int MAX_LOGO_BYTES = 256 * 1024;

  /** What every member may read: it sets their calendar and the logo in the menu. */
  public record WorkspaceGeneral(String name, String slug, boolean hasLogo, int logoVersion, String timeZone,
      @Schema(allowableValues = {"mon", "sun", "sat"}) String weekStart, List<Integer> workingDays, String dayStart, String dayEnd,
      String defaultRole, @Nullable UUID defaultLocationId, @Schema(allowableValues = {"en-GB", "en-US"}) String defaultLanguage,
      boolean canEdit) {}

  public record WorkspaceGeneralUpdate(String name, String timeZone, String weekStart, List<Integer> workingDays, String dayStart,
      String dayEnd, String defaultRole, @Nullable UUID defaultLocationId, String defaultLanguage) {}

  public record MemberWithoutMfa(UUID membershipId, String name, String email, List<String> roles) {}

  /** The owner's view of the security policy, with who still has no second step and the caller's own address. */
  public record WorkspaceSecurity(boolean requireMfa, @Nullable OffsetDateTime mfaGraceUntil, int sessionHours, @Nullable Integer idleMinutes,
      List<String> ipAllow, @Nullable OffsetDateTime sessionsRevokedAt, String yourIp, int members, List<MemberWithoutMfa> withoutMfa,
      boolean canEdit, boolean googleLogin, boolean microsoftLogin, List<String> loginsConfigured) {}

  /** {@code googleLogin} and {@code microsoftLogin} left out keep their current value (ADR 0053). */
  public record WorkspaceSecurityUpdate(boolean requireMfa, @Nullable OffsetDateTime mfaGraceUntil, int sessionHours,
      @Nullable Integer idleMinutes, List<String> ipAllow, @Nullable Boolean googleLogin, @Nullable Boolean microsoftLogin) {}

  /** What the request filter needs, cached per workspace. */
  record Policy(boolean requireMfa, @Nullable Instant mfaGraceUntil, int sessionHours, @Nullable Integer idleMinutes,
      List<IpRules.Range> ipAllow, @Nullable Instant sessionsRevokedAt, boolean googleLogin, boolean microsoftLogin) {
    static final Policy DEFAULT = new Policy(false, null, 12, null, List.of(), null, true, true);

    /** Whether this company lets people in with Google or Microsoft (ADR 0053). */
    boolean allowsLogin(String provider) {
      return "google".equals(provider) ? googleLogin : "microsoft".equals(provider) && microsoftLogin;
    }

    boolean mfaEnforcedNow() {
      return requireMfa && (mfaGraceUntil == null || !Instant.now().isBefore(mfaGraceUntil));
    }
  }

  record Logo(byte[] bytes, String contentType) {}

  private record Row(String timeZone, String weekStart, List<Integer> workingDays, LocalTime dayStart, LocalTime dayEnd, String defaultRole,
      @Nullable UUID defaultLocationId, String defaultLanguage, boolean hasLogo, int logoVersion, boolean requireMfa,
      @Nullable OffsetDateTime mfaGraceUntil, int sessionHours, @Nullable Integer idleMinutes, List<String> ipAllow,
      @Nullable OffsetDateTime sessionsRevokedAt, boolean googleLogin, boolean microsoftLogin) {
    static final Row DEFAULT = new Row("UTC", "mon", List.of(1, 2, 3, 4, 5), LocalTime.of(9, 0), LocalTime.of(17, 0), "member", null,
        "en-GB", false, 0, false, null, 12, null, List.of(), null, true, true);
  }

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final TenantDirectory tenants;
  private final StringRedisTemplate redis;
  private final SocialLogins socialLogins;
  /** The workspace applies to a query only inside a transaction, and the request filter runs outside one. */
  private final org.springframework.transaction.support.TransactionTemplate readTx;
  private final Cache<UUID, Policy> policies = Caffeine.newBuilder().expireAfterWrite(Duration.ofSeconds(30)).maximumSize(10_000).build();

  WorkspaceSettings(JdbcClient jdbc, PermissionService permissions, AuditLog audit, TenantDirectory tenants, StringRedisTemplate redis,
      org.springframework.transaction.PlatformTransactionManager txManager, SocialLogins socialLogins) {
    this.socialLogins = socialLogins;
    this.readTx = new org.springframework.transaction.support.TransactionTemplate(txManager);
    this.readTx.setReadOnly(true);
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.tenants = tenants;
    this.redis = redis;
  }

  @Bean
  static RedisMessageListenerContainer workspaceSettingsEvictions(RedisConnectionFactory redis, org.springframework.beans.factory.ObjectProvider<WorkspaceSettings> settings) {
    var container = new RedisMessageListenerContainer();
    container.setConnectionFactory(redis);
    container.addMessageListener((message, pattern) -> {
      try {
        settings.getObject().forget(UUID.fromString(new String(message.getBody(), java.nio.charset.StandardCharsets.UTF_8)));
      } catch (IllegalArgumentException ignored) {
        // Not ours.
      }
    }, new ChannelTopic(EVICTIONS));
    return container;
  }

  void forget(UUID tenantId) {
    policies.invalidate(tenantId);
  }

  private void changed(UUID tenantId) {
    forget(tenantId);
    try {
      redis.convertAndSend(EVICTIONS, tenantId.toString());
    } catch (RuntimeException e) {
      log.warn("Other instances not told about a workspace settings change; they catch up within 30 seconds: {}", e.toString());
    }
  }

  // ---- Read ----

  private Row row() {
    return jdbc.sql("""
            select time_zone, week_start, working_days, day_start, day_end, default_role, default_location_id, default_language,
                   logo is not null, logo_version, require_mfa, mfa_grace_until, session_hours, idle_minutes, ip_allow, sessions_revoked_at,
                   google_login, microsoft_login
            from tenant_settings""")
        .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), ints(rs.getArray(3)), rs.getObject(4, LocalTime.class),
            rs.getObject(5, LocalTime.class), rs.getString(6), rs.getObject(7, UUID.class), rs.getString(8), rs.getBoolean(9), rs.getInt(10),
            rs.getBoolean(11), rs.getObject(12, OffsetDateTime.class), rs.getInt(13), (Integer) rs.getObject(14), strings(rs.getArray(15)),
            rs.getObject(16, OffsetDateTime.class), rs.getBoolean(17), rs.getBoolean(18)))
        .optional().orElse(Row.DEFAULT);
  }

  /** The cached policy of the current workspace. Never fails a request: a read error falls back to no extra rules. */
  Policy policy() {
    UUID tenant = TenantContext.current().orElse(null);
    if (tenant == null) return Policy.DEFAULT;
    return policies.get(tenant, t -> {
      try {
        Row r = readTx.execute(s -> row());
        List<IpRules.Range> ranges;
        try {
          ranges = IpRules.parse(r.ipAllow());
        } catch (ApiException e) {
          ranges = List.of();
        }
        return new Policy(r.requireMfa(), r.mfaGraceUntil() == null ? null : r.mfaGraceUntil().toInstant(), r.sessionHours(), r.idleMinutes(),
            ranges, r.sessionsRevokedAt() == null ? null : r.sessionsRevokedAt().toInstant(), r.googleLogin(), r.microsoftLogin());
      } catch (RuntimeException e) {
        log.warn("Could not read the workspace security policy; applying none for now: {}", e.toString());
        return Policy.DEFAULT;
      }
    });
  }

  private UUID me() {
    var user = CurrentUser.require();
    if (!user.isTenantUser()) throw ApiException.forbidden("Only people in the workspace can do this.");
    return user.membershipId();
  }

  private boolean isOwner(UUID membershipId) {
    return permissions.tenantRoles(membershipId).contains("owner");
  }

  private boolean canManage(UUID membershipId) {
    return permissions.tenantPermissions(Principal.membership(membershipId)).contains(Permissions.ORG_MANAGE);
  }

  @Transactional(readOnly = true)
  public WorkspaceGeneral general() {
    UUID me = CurrentUser.require().membershipId();
    var tenant = tenants.findById(TenantContext.require()).orElseThrow();
    Row r = row();
    boolean canEdit = CurrentUser.require().isTenantUser() && canManage(me);
    return new WorkspaceGeneral(tenant.name(), tenant.slug(), r.hasLogo(), r.logoVersion(), r.timeZone(), r.weekStart(), r.workingDays(),
        r.dayStart().toString(), r.dayEnd().toString(), r.defaultRole(), r.defaultLocationId(), r.defaultLanguage(), canEdit);
  }

  /** The role an invitation starts with, unless the inviter chooses another. */
  @Transactional(readOnly = true)
  public String defaultRole() {
    return row().defaultRole();
  }

  /** Where a new person is based until they choose; null when no default is set. */
  @Transactional(readOnly = true)
  public @Nullable UUID defaultLocation() {
    return row().defaultLocationId();
  }

  @Transactional(readOnly = true)
  public WorkspaceSecurity security(String yourIp) {
    UUID me = me();
    if (!canManage(me)) throw ApiException.forbidden("Only owners and admins can see the security policy.");
    Row r = row();
    var without = jdbc.sql("""
            select m.id, u.name, u.email from memberships m join users u on u.id = m.user_id
            where m.status = 'active' and m.kind = 'member' and not u.mfa_enabled order by lower(u.name)""")
        .query((rs, n) -> new MemberWithoutMfa(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), List.of()))
        .list().stream().map(m -> new MemberWithoutMfa(m.membershipId(), m.name(), m.email(), permissions.tenantRoles(m.membershipId()))).toList();
    int members = jdbc.sql("select count(*) from memberships where status = 'active' and kind = 'member'").query(Integer.class).single();
    return new WorkspaceSecurity(r.requireMfa(), r.mfaGraceUntil(), r.sessionHours(), r.idleMinutes(), r.ipAllow(), r.sessionsRevokedAt(),
        yourIp, members, without, isOwner(me), r.googleLogin(), r.microsoftLogin(), socialLogins.configured());
  }

  // ---- Write ----

  @Transactional
  public WorkspaceGeneral updateGeneral(WorkspaceGeneralUpdate b) {
    UUID me = me();
    if (!canManage(me)) throw ApiException.forbidden("Only owners and admins can change workspace settings.");
    String name = b.name() == null ? "" : b.name().strip();
    if (name.isEmpty() || name.length() > 80) throw ApiException.badRequest("invalid_name", "Give the workspace a name of up to 80 characters.");
    String zone = checkZone(b.timeZone());
    if (!List.of("mon", "sun", "sat").contains(b.weekStart())) throw ApiException.badRequest("invalid_week_start", "The week starts on Monday, Sunday or Saturday.");
    var days = new TreeSet<Integer>(b.workingDays() == null ? List.of() : b.workingDays());
    if (days.isEmpty() || days.first() < 1 || days.last() > 7) throw ApiException.badRequest("invalid_days", "Choose at least one working day.");
    LocalTime start = time(b.dayStart()), end = time(b.dayEnd());
    if (!end.isAfter(start)) throw ApiException.badRequest("invalid_hours", "The working day has to end after it starts.");
    String role = b.defaultRole() == null ? "member" : b.defaultRole();
    if ("owner".equals(role)) throw ApiException.badRequest("invalid_role", "New people can't start as owners.");
    if (jdbc.sql("select count(*) from roles where key = ?").param(role).query(Integer.class).single() == 0) {
      throw ApiException.badRequest("invalid_role", "That role doesn't exist.");
    }
    if (b.defaultLocationId() != null
        && jdbc.sql("select count(*) from locations where id = ?").param(b.defaultLocationId()).query(Integer.class).single() == 0) {
      throw ApiException.badRequest("invalid_location", "That location doesn't exist.");
    }
    String language = b.defaultLanguage() == null ? "en-GB" : b.defaultLanguage();
    if (!List.of("en-GB", "en-US").contains(language)) throw ApiException.badRequest("invalid_language", "Choose English (UK) or English (US).");

    UUID tenant = TenantContext.require();
    var tenantRow = tenants.findById(tenant).orElseThrow();
    Row before = row();
    if (!name.equals(tenantRow.name())) {
      boolean renamed = Boolean.TRUE.equals(jdbc.sql("select cb_rename_own_workspace(?)").param(name).query(Boolean.class).single());
      if (!renamed) throw ApiException.badRequest("invalid_name", "The workspace could not be renamed.");
      tenants.evict(tenantRow.slug());
    }
    jdbc.sql("""
            insert into tenant_settings (tenant_id, time_zone, week_start, working_days, day_start, day_end, default_role, default_location_id,
                                         default_language, updated_by)
            values (:t, :zone, :week, cast(:days as smallint[]), :start, :end, :role, :loc, :lang, :me)
            on conflict (tenant_id) do update set time_zone = excluded.time_zone, week_start = excluded.week_start,
              working_days = excluded.working_days, day_start = excluded.day_start, day_end = excluded.day_end,
              default_role = excluded.default_role, default_location_id = excluded.default_location_id,
              default_language = excluded.default_language, updated_by = excluded.updated_by, updated_at = now()""")
        .param("t", tenant).param("zone", zone).param("week", b.weekStart()).param("days", arrayText(days)).param("start", start)
        .param("end", end).param("role", role).param("loc", b.defaultLocationId()).param("lang", language).param("me", me).update();

    var changes = new LinkedHashMap<String, Object>();
    diff(changes, "name", tenantRow.name(), name);
    diff(changes, "timeZone", before.timeZone(), zone);
    diff(changes, "weekStart", before.weekStart(), b.weekStart());
    diff(changes, "workingDays", before.workingDays(), List.copyOf(days));
    diff(changes, "dayStart", before.dayStart().toString(), start.toString());
    diff(changes, "dayEnd", before.dayEnd().toString(), end.toString());
    diff(changes, "defaultRole", before.defaultRole(), role);
    diff(changes, "defaultLocation", before.defaultLocationId(), b.defaultLocationId());
    diff(changes, "defaultLanguage", before.defaultLanguage(), language);
    if (!changes.isEmpty()) audit.record("workspace.settings_changed", "tenant", tenant, changes);
    return general();
  }

  @Transactional
  public WorkspaceSecurity updateSecurity(WorkspaceSecurityUpdate b, String yourIp) {
    UUID me = me();
    if (!isOwner(me)) throw ApiException.forbidden("Only an owner can change the security policy.");
    if (b.sessionHours() < 1 || b.sessionHours() > 720) throw ApiException.badRequest("invalid_session", "A session lasts between 1 hour and 30 days.");
    if (b.idleMinutes() != null && (b.idleMinutes() < 5 || b.idleMinutes() > 1440)) {
      throw ApiException.badRequest("invalid_idle", "Idle sign-out is between 5 minutes and 24 hours, or off.");
    }
    var ranges = IpRules.parse(b.ipAllow() == null ? List.of() : b.ipAllow());
    if (ranges.size() > 50) throw ApiException.badRequest("too_many_ips", "Up to 50 addresses or ranges.");
    if (!ranges.isEmpty() && !IpRules.allowed(ranges, yourIp)) {
      throw ApiException.badRequest("would_lock_you_out",
          "Your own address (" + yourIp + ") isn't in the list, so saving it would sign you out. Add it first.");
    }
    var texts = ranges.stream().map(IpRules.Range::text).distinct().toList();
    OffsetDateTime grace = b.requireMfa() ? b.mfaGraceUntil() : null;
    if (grace != null && grace.isAfter(OffsetDateTime.now().plusDays(90))) {
      throw ApiException.badRequest("invalid_grace", "Give people at most 90 days to turn on two-step verification.");
    }
    UUID tenant = TenantContext.require();
    Row before = row();
    boolean google = b.googleLogin() == null ? before.googleLogin() : b.googleLogin();
    boolean microsoft = b.microsoftLogin() == null ? before.microsoftLogin() : b.microsoftLogin();
    jdbc.sql("""
            insert into tenant_settings (tenant_id, require_mfa, mfa_grace_until, session_hours, idle_minutes, ip_allow, google_login,
              microsoft_login, updated_by)
            values (:t, :mfa, :grace, :hours, :idle, cast(:ips as text[]), :google, :microsoft, :me)
            on conflict (tenant_id) do update set require_mfa = excluded.require_mfa, mfa_grace_until = excluded.mfa_grace_until,
              session_hours = excluded.session_hours, idle_minutes = excluded.idle_minutes, ip_allow = excluded.ip_allow,
              google_login = excluded.google_login, microsoft_login = excluded.microsoft_login,
              updated_by = excluded.updated_by, updated_at = now()""")
        .param("t", tenant).param("mfa", b.requireMfa()).param("grace", grace).param("hours", b.sessionHours())
        .param("idle", b.idleMinutes()).param("ips", arrayText(texts)).param("google", google).param("microsoft", microsoft)
        .param("me", me).update();
    var changes = new LinkedHashMap<String, Object>();
    diff(changes, "requireMfa", before.requireMfa(), b.requireMfa());
    diff(changes, "mfaGraceUntil", before.mfaGraceUntil() == null ? null : before.mfaGraceUntil().toInstant().toString(),
        grace == null ? null : grace.toInstant().toString());
    diff(changes, "sessionHours", before.sessionHours(), b.sessionHours());
    diff(changes, "idleMinutes", before.idleMinutes(), b.idleMinutes());
    diff(changes, "ipAllow", before.ipAllow(), texts);
    diff(changes, "googleLogin", before.googleLogin(), google);
    diff(changes, "microsoftLogin", before.microsoftLogin(), microsoft);
    if (!changes.isEmpty()) audit.record("workspace.security_changed", "tenant", tenant, changes);
    changed(tenant);
    return security(yourIp);
  }

  /** Ends every session in the workspace that started before now; the caller signs in again at the returned moment. */
  @Transactional
  public Instant signOutEveryone() {
    UUID me = me();
    if (!isOwner(me)) throw ApiException.forbidden("Only an owner can sign everyone out.");
    UUID tenant = TenantContext.require();
    Instant now = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    jdbc.sql("""
            insert into tenant_settings (tenant_id, sessions_revoked_at, updated_by) values (?, ?, ?)
            on conflict (tenant_id) do update set sessions_revoked_at = excluded.sessions_revoked_at, updated_by = excluded.updated_by, updated_at = now()""")
        .params(tenant, OffsetDateTime.ofInstant(now, ZoneOffset.UTC), me).update();
    audit.record("workspace.sessions_revoked", "tenant", tenant, Map.of());
    changed(tenant);
    return now;
  }

  // ---- Logo ----

  @Transactional(readOnly = true)
  public @Nullable Logo logo() {
    return jdbc.sql("select logo, logo_type from tenant_settings where logo is not null")
        .query((rs, n) -> new Logo(rs.getBytes(1), rs.getString(2))).optional().orElse(null);
  }

  @Transactional
  public WorkspaceGeneral setLogo(byte[] bytes) {
    UUID me = me();
    if (!canManage(me)) throw ApiException.forbidden("Only owners and admins can change the logo.");
    if (bytes.length == 0 || bytes.length > MAX_LOGO_BYTES) throw ApiException.badRequest("invalid_logo", "Use a picture of up to 256 KB.");
    String type = imageType(bytes);
    if (type == null) throw ApiException.badRequest("invalid_logo", "Use a PNG, JPEG or WebP picture.");
    UUID tenant = TenantContext.require();
    jdbc.sql("""
            insert into tenant_settings (tenant_id, logo, logo_type, logo_version, updated_by) values (?, ?, ?, 1, ?)
            on conflict (tenant_id) do update set logo = excluded.logo, logo_type = excluded.logo_type,
              logo_version = tenant_settings.logo_version + 1, updated_by = excluded.updated_by, updated_at = now()""")
        .params(tenant, bytes, type, me).update();
    audit.record("workspace.logo_changed", "tenant", tenant, Map.of("bytes", bytes.length, "type", type));
    return general();
  }

  @Transactional
  public WorkspaceGeneral removeLogo() {
    UUID me = me();
    if (!canManage(me)) throw ApiException.forbidden("Only owners and admins can change the logo.");
    int n = jdbc.sql("update tenant_settings set logo = null, logo_type = null, logo_version = logo_version + 1, updated_by = ?, updated_at = now() where logo is not null")
        .param(me).update();
    if (n > 0) audit.record("workspace.logo_removed", "tenant", TenantContext.require(), Map.of());
    return general();
  }

  /** Recognises the picture by its first bytes, never by the name or the type the browser claims. */
  static @Nullable String imageType(byte[] b) {
    if (b.length >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
    if (b.length >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) return "image/jpeg";
    if (b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
      return "image/webp";
    }
    return null;
  }

  // ---- Helpers ----

  private static void diff(Map<String, Object> changes, String key, @Nullable Object before, @Nullable Object after) {
    if (Objects.equals(before, after)) return;
    var pair = new LinkedHashMap<String, Object>();
    pair.put("from", before == null ? "" : before);
    pair.put("to", after == null ? "" : after);
    changes.put(key, pair);
  }

  private static String checkZone(@Nullable String zone) {
    try {
      if (zone == null || zone.isBlank() || zone.length() > 60) throw new DateTimeException("blank");
      return ZoneId.of(zone.strip()).getId();
    } catch (DateTimeException e) {
      throw ApiException.badRequest("invalid_time_zone", "Choose a time zone from the list.");
    }
  }

  private static LocalTime time(@Nullable String s) {
    try {
      return LocalTime.parse(s == null ? "" : s.strip()).withSecond(0).withNano(0);
    } catch (DateTimeException e) {
      throw ApiException.badRequest("invalid_hours", "Give working hours as HH:MM.");
    }
  }

  private static String arrayText(java.util.Collection<?> values) {
    var sb = new StringBuilder("{");
    for (Object v : values) {
      if (sb.length() > 1) sb.append(',');
      sb.append('"').append(v.toString().replace("\\", "\\\\").replace("\"", "\\\"")).append('"');
    }
    return sb.append('}').toString();
  }

  private static List<Integer> ints(@Nullable java.sql.Array a) throws java.sql.SQLException {
    if (a == null) return List.of();
    var out = new ArrayList<Integer>();
    for (Object o : (Object[]) a.getArray()) out.add(((Number) o).intValue());
    return out;
  }

  private static List<String> strings(@Nullable java.sql.Array a) throws java.sql.SQLException {
    if (a == null) return List.of();
    var out = new ArrayList<String>();
    for (Object o : (Object[]) a.getArray()) out.add((String) o);
    return out;
  }
}
