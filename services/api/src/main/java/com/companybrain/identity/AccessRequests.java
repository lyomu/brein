package com.companybrain.identity;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.access.PermissionService;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * "I need this role for a while." A member asks for a role for 1 to 90 days with a reason; someone who can manage roles
 * answers. Nobody answers their own request, and an approver can only give what they hold themselves (ADR 0033).
 */
@Service
@Transactional
public class AccessRequests {
  private final JdbcClient jdbc;
  private final CustomRoles roles;
  private final PermissionService permissions;
  private final Notifications notifications;
  private final AuditLog audit;

  AccessRequests(JdbcClient jdbc, CustomRoles roles, PermissionService permissions, Notifications notifications, AuditLog audit) {
    this.jdbc = jdbc;
    this.roles = roles;
    this.permissions = permissions;
    this.notifications = notifications;
    this.audit = audit;
  }

  public record RequestView(UUID id, UUID requesterId, String requesterName, String roleKey, String roleName, int days, String reason,
      @Schema(allowableValues = {"pending", "approved", "denied", "cancelled"}) String status, @Nullable String decidedByName, @Nullable String decisionNote,
      OffsetDateTime createdAt, boolean mine, boolean canDecide) {}

  private static final String SELECT = """
      select q.id, q.requester_id, coalesce(ru.name, 'Someone'), q.role_key, coalesce(r.name, q.role_key), q.days, q.reason, q.status,
             du.name, q.decision_note, q.created_at
      from access_requests q join memberships rm on rm.id = q.requester_id join users ru on ru.id = rm.user_id
      left join roles r on r.key = q.role_key
      left join memberships dm on dm.id = q.decided_by left join users du on du.id = dm.user_id""";

  private RequestView map(java.sql.ResultSet rs, UUID me, boolean manager) throws java.sql.SQLException {
    UUID requester = rs.getObject(2, UUID.class);
    String status = rs.getString(8);
    return new RequestView(rs.getObject(1, UUID.class), requester, rs.getString(3), rs.getString(4), rs.getString(5), rs.getInt(6), rs.getString(7), status,
        rs.getString(9), rs.getString(10), rs.getObject(11, OffsetDateTime.class), requester.equals(me), manager && status.equals("pending") && !requester.equals(me));
  }

  public RequestView create(String roleKey, int days, String reason) {
    var me = CurrentUser.require();
    if (!"member".equals(jdbc.sql("select kind from memberships where id = ?").param(me.membershipId()).query(String.class).single())) {
      throw ApiException.forbidden("Guests can't ask for workspace roles.");
    }
    if (days < 1 || days > 90) throw ApiException.badRequest("bad_days", "Ask for 1 to 90 days.");
    String why = reason == null ? "" : reason.strip();
    if (why.isEmpty() || why.length() > 1000) throw ApiException.badRequest("no_reason", "Say why you need it, in up to 1000 characters.");
    var wanted = roles.permissionsOf(roleKey);
    if (roleKey.equals("owner")) throw ApiException.badRequest("not_requestable", "The owner role can't be requested. Ask an owner to change your role.");
    if (permissions.tenantPermissions(com.companybrain.access.Principal.membership(me.membershipId())).containsAll(wanted)) {
      throw ApiException.badRequest("already_enough", "You already have everything that role allows.");
    }
    UUID id = UUID.randomUUID();
    try {
      jdbc.sql("insert into access_requests (id, tenant_id, requester_id, role_key, days, reason) values (?, ?, ?, ?, ?, ?)")
          .params(id, TenantContext.require(), me.membershipId(), roleKey, days, why).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("already_pending", "You already have a request waiting for that role.");
    }
    audit.record("access.requested", "access_request", id, Map.of("role", roleKey, "days", days));
    var approvers = permissions.membersWithTenantPermission(Permissions.ROLES_MANAGE).stream().filter(a -> !a.equals(me.membershipId())).toList();
    notifications.notify(approvers, NotificationType.ACCESS_REQUESTED, me.name() + " asked for the " + roleKey + " role",
        why, "/admin/roles", me.membershipId());
    return one(id);
  }

  private RequestView one(UUID id) {
    UUID me = CurrentUser.require().membershipId();
    boolean manager = roles.mine().contains(Permissions.ROLES_MANAGE);
    return jdbc.sql(SELECT + " where q.id = ?").param(id).query((rs, n) -> map(rs, me, manager)).optional()
        .orElseThrow(() -> ApiException.notFound("Request not found."));
  }

  /** Mine, or everyone's when the person can manage roles. */
  @Transactional(readOnly = true)
  public List<RequestView> list() {
    UUID me = CurrentUser.require().membershipId();
    boolean manager = roles.mine().contains(Permissions.ROLES_MANAGE);
    String where = manager ? "" : " where q.requester_id = :me";
    var q = jdbc.sql(SELECT + where + " order by (q.status = 'pending') desc, q.created_at desc limit 100");
    return (manager ? q : q.param("me", me)).query((rs, n) -> map(rs, me, manager)).list();
  }

  public RequestView decide(UUID id, boolean approve, @Nullable String note) {
    var me = CurrentUser.require();
    roles.requireManage();
    var row = jdbc.sql("select requester_id, role_key, days, status from access_requests where id = ? for update").param(id)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3), rs.getString(4)}).optional()
        .orElseThrow(() -> ApiException.notFound("Request not found."));
    if (!"pending".equals(row[3])) throw ApiException.conflict("already_decided", "This request was already answered.");
    UUID requester = (UUID) row[0];
    String roleKey = (String) row[1];
    if (requester.equals(me.membershipId())) throw ApiException.forbidden("You can't answer your own request.");
    if (approve) {
      if (!roles.mine().containsAll(roles.permissionsOf(roleKey))) throw ApiException.forbidden("You can't give a role that has more power than you do.");
      roles.grantUntil(requester, roleKey, OffsetDateTime.now().plusDays((int) row[2]), me.membershipId());
    }
    jdbc.sql("update access_requests set status = ?, decided_by = ?, decided_at = now(), decision_note = ? where id = ?")
        .params(approve ? "approved" : "denied", me.membershipId(), note == null ? null : note.strip(), id).update();
    audit.record(approve ? "access.approved" : "access.denied", "access_request", id, Map.of("role", roleKey));
    notifications.notify(requester, NotificationType.ACCESS_DECIDED, approve ? "Your request for " + roleKey + " was approved" : "Your request for " + roleKey + " was turned down",
        approve ? "It lasts " + row[2] + " days." : (note == null || note.isBlank() ? null : note.strip()), "/account/profile", me.membershipId());
    return one(id);
  }

  public RequestView cancel(UUID id) {
    UUID me = CurrentUser.require().membershipId();
    int n = jdbc.sql("update access_requests set status = 'cancelled' where id = ? and requester_id = ? and status = 'pending'").params(id, me).update();
    if (n == 0) throw ApiException.notFound("Request not found.");
    return one(id);
  }
}
