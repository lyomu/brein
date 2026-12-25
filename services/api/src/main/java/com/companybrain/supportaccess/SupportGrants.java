package com.companybrain.supportaccess;

import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.SupportContext;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Administration > Support access (ADR 0041 decision 30): a workspace's owners and admins answer support's requests, offer access
 * themselves, see what support opened, and revoke access, which ends any session on its next request.
 */
@Service
class SupportGrants {
  static final int MAX_HOURS = 72;
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final SupportSessions sessions;

  SupportGrants(JdbcClient jdbc, PlatformTransactionManager txManager, PermissionService permissions, AuditLog audit, SupportSessions sessions) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.permissions = permissions;
    this.audit = audit;
    this.sessions = sessions;
  }

  public record SupportGrantView(UUID id,
      @Schema(allowableValues = {"requested", "active", "declined", "revoked", "expired"}) String status,
      List<String> areas, @Nullable Integer hours, String reason, @Nullable String requestedBy, boolean offered, @Nullable String decidedBy,
      OffsetDateTime createdAt, @Nullable OffsetDateTime decidedAt, @Nullable OffsetDateTime expiresAt, @Nullable OffsetDateTime revokedAt,
      @Schema(allowableValues = {"grant", "break_glass"}) String kind, List<String> repairs) {}

  public record SupportSessionView(UUID id, UUID grantId, String staffName, List<String> areas, OffsetDateTime startedAt,
      @Nullable OffsetDateTime enteredAt, OffsetDateTime endsAt, @Nullable OffsetDateTime endedAt,
      @Nullable @Schema(allowableValues = {"left", "revoked", "expired"}) String endReason, long views,
      @Schema(allowableValues = {"grant", "break_glass"}) String kind, List<String> repairs, long changes) {}

  public record SupportAccess(List<SupportGrantView> grants, List<SupportSessionView> sessions, int maxHours) {}

  public record SupportPageView(String path, OffsetDateTime firstAt, long times) {}

  private SessionUser requireAdmin() {
    var me = CurrentUser.get().filter(SessionUser::isTenantUser)
        .orElseThrow(() -> ApiException.forbidden("Only the workspace's owners and admins manage support access."));
    var roles = permissions.tenantRoles(me.membershipId());
    if (!roles.contains("owner") && !roles.contains("admin")) {
      throw ApiException.forbidden("Only the workspace's owners and admins manage support access.");
    }
    return me;
  }

  SupportAccess list() {
    requireAdmin();
    return tx.execute(s -> new SupportAccess(
        jdbc.sql("""
                select g.id, case when g.status = 'active' and g.expires_at <= now() then 'expired' else g.status end, g.areas, g.hours,
                       g.reason, g.requested_by, g.offered, u.name, g.created_at, g.decided_at, g.expires_at, g.revoked_at, g.kind, g.repairs
                from support_grants g
                left join memberships m on m.id = g.granted_by left join users u on u.id = m.user_id
                order by g.created_at desc limit 50""")
            .query((rs, n) -> new SupportGrantView(rs.getObject(1, UUID.class), rs.getString(2), List.copyOf(new TreeSet<>(SupportSessions.areas(rs.getArray(3)))),
                (Integer) rs.getObject(4), rs.getString(5), rs.getString(6), rs.getBoolean(7), rs.getString(8), rs.getObject(9, OffsetDateTime.class),
                rs.getObject(10, OffsetDateTime.class), rs.getObject(11, OffsetDateTime.class), rs.getObject(12, OffsetDateTime.class), rs.getString(13),
                List.copyOf(new TreeSet<>(SupportSessions.areas(rs.getArray(14))))))
            .list(),
        jdbc.sql("""
                select s.id, s.grant_id, s.staff_name, s.areas, s.started_at, s.entered_at, s.ends_at,
                       coalesce(s.ended_at, case when s.ends_at <= now() then s.ends_at end),
                       coalesce(s.end_reason, case when s.ends_at <= now() then 'expired' end),
                       (select count(*) from support_views v where v.session_id = s.id), s.kind, s.repairs,
                       (select count(*) from support_repairs r where r.session_id = s.id)
                from support_sessions s order by s.started_at desc limit 50""")
            .query((rs, n) -> new SupportSessionView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
                List.copyOf(new TreeSet<>(SupportSessions.areas(rs.getArray(4)))), rs.getObject(5, OffsetDateTime.class),
                rs.getObject(6, OffsetDateTime.class), rs.getObject(7, OffsetDateTime.class), rs.getObject(8, OffsetDateTime.class), rs.getString(9),
                rs.getLong(10), rs.getString(11), List.copyOf(new TreeSet<>(SupportSessions.areas(rs.getArray(12)))), rs.getLong(13)))
            .list(),
        MAX_HOURS));
  }

  void requireAdminForChanges() {
    requireAdmin();
  }

  List<SupportPageView> views(UUID sessionId) {
    requireAdmin();
    return tx.execute(s -> jdbc.sql("""
            select v.path, min(v.viewed_at), count(*) from support_views v where v.session_id = ?
            group by v.path order by min(v.viewed_at)""")
        .param(sessionId).query((rs, n) -> new SupportPageView(rs.getString(1), rs.getObject(2, OffsetDateTime.class), rs.getLong(3))).list());
  }

  /** Approves a staff member's request for some areas and up to 72 hours. */
  void approve(UUID id, @Nullable List<String> areas, @Nullable Integer hours, @Nullable List<String> repairs) {
    var me = requireAdmin();
    Set<String> chosen = areas(areas);
    Set<String> fixes = repairs(repairs, chosen);
    int h = hours(hours);
    tx.executeWithoutResult(s -> {
      int n = jdbc.sql("""
              update support_grants set status = 'active', areas = string_to_array(:areas, ','), hours = :hours, granted_by = :me, decided_at = now(),
                     expires_at = now() + make_interval(hours => :hours), repairs = string_to_array(:repairs, ',')
              where id = :id and status = 'requested' and kind = 'grant'""")
          .params(Map.of("areas", String.join(",", chosen), "hours", h, "me", me.membershipId(), "id", id, "repairs", String.join(",", fixes))).update();
      if (n == 0) throw ApiException.notFound("There's no request waiting for an answer with that id.");
      audit.record("support.approved", "support_grant", id, Map.of("areas", List.copyOf(chosen), "hours", h, "repairs", List.copyOf(fixes)));
    });
  }

  void decline(UUID id) {
    var me = requireAdmin();
    tx.executeWithoutResult(s -> {
      int n = jdbc.sql("update support_grants set status = 'declined', granted_by = ?, decided_at = now() where id = ? and status = 'requested'")
          .params(me.membershipId(), id).update();
      if (n == 0) throw ApiException.notFound("There's no request waiting for an answer with that id.");
      audit.record("support.declined", "support_grant", id, Map.of());
    });
  }

  /** The workspace offers access without being asked, say while reporting a problem. Any support staff member can use it. */
  SupportGrantView offer(@Nullable List<String> areas, @Nullable Integer hours, @Nullable String reason, @Nullable List<String> repairs) {
    var me = requireAdmin();
    String why = reason == null ? "" : reason.strip();
    if (why.length() < 5 || why.length() > 500) throw ApiException.badRequest("no_reason", "Say what support should look at, in 5 to 500 characters.");
    Set<String> chosen = areas(areas);
    Set<String> fixes = repairs(repairs, chosen);
    int h = hours(hours);
    UUID id = UUID.randomUUID();
    tx.executeWithoutResult(s -> {
      jdbc.sql("""
              insert into support_grants (id, tenant_id, reason, status, areas, hours, offered, granted_by, decided_at, expires_at, repairs)
              values (:id, :tenant, :reason, 'active', string_to_array(:areas, ','), :hours, true, :me, now(), now() + make_interval(hours => :hours),
                      string_to_array(:repairs, ','))""")
          .params(Map.of("id", id, "tenant", TenantContext.require(), "reason", why, "areas", String.join(",", chosen), "hours", h,
              "me", me.membershipId(), "repairs", String.join(",", fixes)))
          .update();
      audit.record("support.offered", "support_grant", id, Map.of("areas", List.copyOf(chosen), "hours", h, "repairs", List.copyOf(fixes)));
    });
    return list().grants().stream().filter(g -> g.id().equals(id)).findFirst().orElseThrow();
  }

  /** Revokes active access. A session using it fails on its next request. */
  void revoke(UUID id) {
    var me = requireAdmin();
    List<UUID> open = tx.execute(s -> {
      int n = jdbc.sql("""
              update support_grants set status = 'revoked', revoked_at = now(), revoked_by = ?
              where id = ? and status = 'active' and expires_at > now()""")
          .params(me.membershipId(), id).update();
      if (n == 0) throw ApiException.notFound("There's no active support access with that id.");
      audit.record("support.revoked", "support_grant", id, Map.of());
      return jdbc.sql("select id from support_sessions where grant_id = ? and ended_at is null").param(id).query(UUID.class).list();
    });
    sessions.end(TenantContext.require(), open, "revoked");
  }

  private static Set<String> areas(@Nullable List<String> areas) {
    var chosen = new TreeSet<String>(areas == null ? List.of() : areas);
    if (chosen.isEmpty()) throw ApiException.badRequest("no_areas", "Choose what support can open.");
    if (!Set.of(SupportContext.WORK, SupportContext.SETTINGS).containsAll(chosen)) {
      throw ApiException.badRequest("bad_areas", "Support can open work (projects, tasks and shared wiki pages) and settings, nothing else.");
    }
    return chosen;
  }

  /** Repairs are optional; each needs the area it works in to be open too. */
  private static Set<String> repairs(@Nullable List<String> repairs, Set<String> areas) {
    var chosen = new TreeSet<String>(repairs == null ? List.of() : repairs);
    if (!SupportContext.REPAIRS.containsAll(chosen)) throw ApiException.badRequest("bad_repairs", "Choose from restore, workflow, sharing and integrations.");
    for (String r : chosen) {
      if (!areas.contains(SupportRoutes.areaOf(r))) {
        throw ApiException.badRequest("repair_needs_area", "integrations".equals(r)
            ? "Running an integration's sync again needs settings to be open too." : "Repairs to projects, tasks and pages need work to be open too.");
      }
    }
    return chosen;
  }

  private static int hours(@Nullable Integer hours) {
    if (hours == null || hours < 1 || hours > MAX_HOURS) throw ApiException.badRequest("bad_hours", "Choose 1 to 72 hours.");
    return hours;
  }
}
