package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import com.companybrain.supportaccess.PermissionCheck;
import com.companybrain.supportaccess.SupportTokens;
import io.swagger.v3.oas.annotations.media.Schema;
import java.sql.Array;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

/**
 * Support access from the console's side (ADR 0041 decisions 29-35): ask a workspace for access, start a read-only session on access it
 * gave, see what each session opened, and check whether someone could open a link. Grants, sessions and paths only: never page content.
 */
@Service
class PlatformSupport {
  record StaffSupportGrant(UUID id, @Schema(allowableValues = {"requested", "active", "declined", "revoked", "expired"}) String status,
      List<String> areas, @Nullable Integer hours, String reason, @Nullable UUID staffId, @Nullable String requestedBy, boolean offered,
      @Nullable String decidedBy, OffsetDateTime createdAt, @Nullable OffsetDateTime decidedAt, @Nullable OffsetDateTime expiresAt,
      @Nullable OffsetDateTime revokedAt, boolean usable, @Schema(allowableValues = {"grant", "break_glass"}) String kind, List<String> repairs) {}

  record StaffSupportSession(UUID id, UUID grantId, String staffName, List<String> areas, OffsetDateTime startedAt, @Nullable OffsetDateTime enteredAt,
      OffsetDateTime endsAt, @Nullable OffsetDateTime endedAt, @Nullable @Schema(allowableValues = {"left", "revoked", "expired"}) String endReason,
      long views, @Schema(allowableValues = {"grant", "break_glass"}) String kind, List<String> repairs, long changes) {}

  record StaffSupportChange(UUID id, @Schema(allowableValues = {"restore", "workflow", "sharing", "integrations"}) String repair, String action,
      String targetType, @Nullable UUID targetId, String label, Map<String, Object> before, Map<String, Object> after, OffsetDateTime madeAt) {}

  record BreakGlassRequest(@Nullable List<String> areas, @Nullable String reason) {}

  record StaffSupportOverview(List<StaffSupportGrant> grants, List<StaffSupportSession> sessions) {}

  record StaffSupportPage(String path, OffsetDateTime firstAt, long times) {}

  record SupportAccessRequest(@Nullable String reason) {}

  record SupportSessionStart(@Nullable UUID grantId, @Nullable String reason) {}

  record SupportSessionLink(UUID sessionId, String url, OffsetDateTime endsAt, List<String> areas) {}

  record PermissionQuestion(@Nullable String email, @Nullable String link, @Nullable String reason) {}

  record PermissionAnswer(boolean allowed, String rule, @Nullable String resourceType, @Nullable String level) {}

  private final PlatformDb db;
  private final StaffAudit audit;
  private final PlatformOps ops;
  private final SupportTokens tokens;
  private final PermissionCheck permissionCheck;
  private final Mailer mailer;
  private final CbProperties props;

  PlatformSupport(PlatformDb db, StaffAudit audit, PlatformOps ops, SupportTokens tokens, PermissionCheck permissionCheck, Mailer mailer,
      CbProperties props) {
    this.db = db;
    this.audit = audit;
    this.ops = ops;
    this.tokens = tokens;
    this.permissionCheck = permissionCheck;
    this.mailer = mailer;
    this.props = props;
  }

  StaffSupportOverview overview(UUID workspace) {
    ops.require(workspace);
    UUID me = CurrentUser.require().id();
    var grants = db.jdbc().sql("""
            select id, status, areas, hours, reason, staff_id, requested_by, offered, decided_by, created_at, decided_at, expires_at, revoked_at,
                   kind, repairs
            from cb_support_grants(?)""").param(workspace)
        .query((rs, n) -> {
          String status = rs.getString(2);
          UUID staff = rs.getObject(6, UUID.class);
          return new StaffSupportGrant(rs.getObject(1, UUID.class), status, areas(rs.getArray(3)), (Integer) rs.getObject(4), rs.getString(5), staff,
              rs.getString(7), rs.getBoolean(8), rs.getString(9), rs.getObject(10, OffsetDateTime.class), rs.getObject(11, OffsetDateTime.class),
              rs.getObject(12, OffsetDateTime.class), rs.getObject(13, OffsetDateTime.class), "active".equals(status) && (staff == null || staff.equals(me)),
              rs.getString(14), areas(rs.getArray(15)));
        }).list();
    var sessions = db.jdbc().sql("""
            select id, grant_id, staff_name, areas, started_at, entered_at, ends_at, ended_at, end_reason, views, kind, repairs, changes
            from cb_support_sessions(?)""")
        .param(workspace)
        .query((rs, n) -> new StaffSupportSession(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), areas(rs.getArray(4)),
            rs.getObject(5, OffsetDateTime.class), rs.getObject(6, OffsetDateTime.class), rs.getObject(7, OffsetDateTime.class),
            rs.getObject(8, OffsetDateTime.class), rs.getString(9), rs.getLong(10), rs.getString(11), areas(rs.getArray(12)), rs.getLong(13)))
        .list();
    return new StaffSupportOverview(grants, sessions);
  }

  List<StaffSupportPage> views(UUID workspace, UUID session) {
    ops.require(workspace);
    return db.jdbc().sql("select path, first_at, times from cb_support_views(?, ?)").params(workspace, session)
        .query((rs, n) -> new StaffSupportPage(rs.getString(1), rs.getObject(2, OffsetDateTime.class), rs.getLong(3))).list();
  }

  /** What a session changed, with the values before and after. */
  List<StaffSupportChange> changes(UUID workspace, UUID session) {
    ops.require(workspace);
    return db.jdbc().sql("select id, repair, action, target_type, target_id, label, before::text, after::text, made_at from cb_support_changes(?, ?)")
        .params(workspace, session)
        .query((rs, n) -> new StaffSupportChange(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class),
            rs.getString(6), json(rs.getString(7)), json(rs.getString(8)), rs.getObject(9, OffsetDateTime.class))).list();
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> json(String s) {
    return tools.jackson.databind.json.JsonMapper.builder().build().readValue(s, Map.class);
  }

  /**
   * Makes the one-hour, read-only access a break-glass approval stands for (ADR 0050), for the Owner who asked. Called by Approvals in
   * its transaction, once a different Owner has approved. The workspace's own audit log has it at once; its admins are emailed when it ends.
   */
  void breakGlass(UUID workspace, UUID staff, String staffName, String reason, List<String> areas, UUID approval) {
    var target = ops.require(workspace);
    UUID id = UUID.randomUUID();
    try {
      db.jdbc().sql("select cb_support_break_glass(?, ?, ?, ?, ?, cast(? as text[]), ?)")
          .params(workspace, id, staff, staffName, reason, "{" + String.join(",", areas) + "}", approval).query((rs, n) -> 1).list();
    } catch (DataAccessException e) {
      if (raised(e, "workspace_inactive")) throw ApiException.conflict("workspace_inactive", "This workspace isn't active.");
      throw e;
    }
    audit.record("support.break_glass", target.forAudit(), id.toString(), reason, null, Map.of("grant", id.toString(), "areas", areas, "for", staffName));
  }

  /** Checks a break-glass request before it goes to Approvals. Read-only areas only; no repairs. */
  static List<String> breakGlassAreas(@Nullable List<String> areas) {
    var chosen = areas == null ? List.<String>of() : areas.stream().distinct().sorted().toList();
    if (chosen.isEmpty()) throw ApiException.badRequest("no_areas", "Choose what to open.");
    if (!List.of("settings", "work").containsAll(chosen)) throw ApiException.badRequest("bad_areas", "Break-glass opens work and settings, nothing else.");
    return chosen;
  }

  /** Asks the workspace for access. Its owners and admins are emailed and answer in Administration > Support access. */
  void request(UUID workspace, @Nullable SupportAccessRequest body) {
    String reason = StaffAudit.reason(body == null ? null : body.reason());
    var target = ops.require(workspace);
    var me = audit.me();
    UUID id = UUID.randomUUID();
    db.inTx(() -> {
      try {
        db.jdbc().sql("select cb_support_request(?, ?, ?, ?, ?)").params(workspace, id, me.id(), me.name(), reason).query((rs, n) -> 1).list();
      } catch (DataAccessException e) {
        if (raised(e, "already_requested")) throw ApiException.conflict("already_requested", "You've already asked this workspace. Wait for its answer.");
        throw e;
      }
      audit.record("support.requested", target.forAudit(), id.toString(), reason, null, Map.of("grant", id.toString()));
      // The workspace sees the reason too: it is what they are being asked to agree to.
      audit.tellWorkspace(target.id(), "support.requested", Map.of("grant", id.toString(), "reason", reason));
    });
    var admins = db.jdbc().sql("select email from cb_workspace_admins(?, null)").param(workspace).query(String.class).list();
    for (String email : admins) {
      mailer.send(email, "Company Brain support is asking to look at your workspace",
          me.name() + " from Company Brain support is asking for read-only access to " + target.name() + ":\n\n" + reason + "\n\n"
              + "Nothing changes unless an owner or admin approves. You choose what support can open and for how long, up to 72 hours, "
              + "and you can revoke it at any time. Answer in Administration > Support access:\n" + props.workspaceUrl(target.slug()) + "/admin/support"
              + "\n\nCompany Brain");
    }
  }

  /** Starts a read-only session on access the workspace gave, and returns the one-time link that opens it on the workspace's address. */
  SupportSessionLink start(UUID workspace, @Nullable SupportSessionStart body) {
    String reason = StaffAudit.reason(body == null ? null : body.reason());
    if (body.grantId() == null) throw ApiException.badRequest("no_grant", "Choose the access the workspace gave.");
    var target = ops.require(workspace);
    if (!target.active()) throw ApiException.conflict("workspace_inactive", "This workspace isn't active, so support can't go in.");
    var me = audit.me();
    UUID session = UUID.randomUUID();
    record Started(OffsetDateTime endsAt, List<String> areas) {}
    Started started = db.inTx(() -> {
      Started s;
      try {
        s = db.jdbc().sql("select ends_at, areas from cb_support_start(?, ?, ?, ?, ?)").params(workspace, body.grantId(), session, me.id(), me.name())
            .query((rs, n) -> new Started(rs.getObject(1, OffsetDateTime.class), areas(rs.getArray(2)))).single();
      } catch (DataAccessException e) {
        if (raised(e, "no_active_grant")) throw ApiException.forbidden("That access isn't active, or was given to someone else.");
        throw e;
      }
      audit.record("support.session_started", target.forAudit(), session.toString(), reason, null,
          Map.of("grant", body.grantId().toString(), "areas", s.areas(), "endsAt", s.endsAt().toString()));
      return s;
    });
    String url = props.appUrl() + "/s/" + target.slug() + "/support/enter?token=" + tokens.issue(session, workspace);
    return new SupportSessionLink(session, url, started.endsAt(), started.areas());
  }

  /** Whether someone could open a link, and why. Needs access the workspace gave this staff member. */
  PermissionAnswer check(UUID workspace, @Nullable PermissionQuestion body) {
    String reason = StaffAudit.reason(body == null ? null : body.reason());
    var target = ops.require(workspace);
    var me = audit.me();
    var answer = permissionCheck.check(workspace, me.id(), body.email(), body.link());
    db.inTx(() -> {
      audit.record("support.permission_checked", target.forAudit(), body.link(), reason, null,
          Map.of("email", body.email(), "allowed", answer.allowed()));
      audit.tellWorkspace(target.id(), "support.permission_checked", Map.of("email", body.email(), "link", body.link(), "allowed", answer.allowed()));
    });
    return new PermissionAnswer(answer.allowed(), answer.rule(), answer.resourceType(), answer.level());
  }

  private static boolean raised(DataAccessException e, String code) {
    var cause = e.getMostSpecificCause();
    return cause.getMessage() != null && cause.getMessage().contains(code);
  }

  private static List<String> areas(Array array) throws SQLException {
    return array == null ? List.of() : Arrays.stream((String[]) array.getArray()).sorted().toList();
  }
}
