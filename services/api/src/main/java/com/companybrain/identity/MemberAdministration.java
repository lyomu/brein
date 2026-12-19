package com.companybrain.identity;

import com.companybrain.search.SearchIndex;
import com.companybrain.notifications.Notifications;
import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.RoleAdministration;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Changing someone's workspace role, and deactivating or reactivating them. Needs members.manage.
 * Nobody can do these to themselves, only owners can make or unmake owners, and a workspace
 * always keeps at least one active owner. Deactivating someone ends their sessions at once.
 */
@Service
@Transactional
public class MemberAdministration {
  private final Notifications notifications;
  private final Memberships memberships;
  private final PermissionService permissions;
  private final RoleAdministration roles;
  private final AuditLog audit;
  private final Outbox outbox;
  private final SearchIndex search;

  MemberAdministration(Memberships memberships, PermissionService permissions, RoleAdministration roles, AuditLog audit,
      Outbox outbox, Notifications notifications, SearchIndex search) {
    this.notifications = notifications;
    this.memberships = memberships;
    this.permissions = permissions;
    this.roles = roles;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
  }

  public void changeRole(UUID membershipId, String roleKey) {
    var target = checkCanAdminister(membershipId, "change your own role");
    if (!"member".equals(target.kind())) {
      throw ApiException.badRequest("guest", "Guests can't hold workspace roles. Invite them as a member instead.");
    }
    if (!roles.roleExists(roleKey)) throw ApiException.badRequest("unknown_role", "That role doesn't exist.");
    var current = permissions.tenantRoles(membershipId);
    boolean ownerInvolved = "owner".equals(roleKey) || current.contains("owner");
    if (ownerInvolved) requireOwner("Only an owner can make someone an owner or change an owner's role.");
    if (current.size() == 1 && current.contains(roleKey)) return;
    roles.replaceTenantRole(TenantContext.require(), membershipId, roleKey);
    if (current.contains("owner") && roles.activeOwners() == 0) {
      throw ApiException.conflict("last_owner", "A workspace needs at least one owner. Make someone else an owner first.");
    }
    audit.record("member.role_changed", "membership", membershipId, Map.of("from", String.join(",", current), "to", roleKey));
    outbox.publish("member.role_changed", Map.of("membershipId", membershipId, "role", roleKey));
    String label = Permissions.BY_KEY.containsKey(roleKey) ? Permissions.BY_KEY.get(roleKey).name() : roles.roleName(roleKey);
    notifications.notify(membershipId, com.companybrain.notifications.NotificationType.ROLE_CHANGED,
        "You're now " + (label.equals("Admin") ? "an " : "a ") + label,
        "Your role in this workspace changed. What you can see and do changes with it.", "/account/profile",
        CurrentUser.require().membershipId());
  }

  public void deactivate(UUID membershipId) {
    var target = checkCanAdminister(membershipId, "deactivate yourself");
    if ("deactivated".equals(target.status())) return;
    boolean owner = permissions.tenantRoles(membershipId).contains("owner");
    if (owner) requireOwner("Only an owner can deactivate another owner.");
    memberships.setStatus(membershipId, "deactivated");
    if (owner && roles.activeOwners() == 0) {
      throw ApiException.conflict("last_owner", "A workspace needs at least one active owner.");
    }
    audit.record("member.deactivated", "membership", membershipId, Map.of());
    outbox.publish("member.deactivated", Map.of("membershipId", membershipId));
    search.refreshPerson(membershipId);
  }

  public void reactivate(UUID membershipId) {
    var target = checkCanAdminister(membershipId, "reactivate yourself");
    if ("active".equals(target.status())) return;
    memberships.setStatus(membershipId, "active");
    audit.record("member.reactivated", "membership", membershipId, Map.of());
    outbox.publish("member.reactivated", Map.of("membershipId", membershipId));
    search.refreshPerson(membershipId);
  }

  private Memberships.Membership checkCanAdminister(UUID membershipId, String selfAction) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.MEMBERS_MANAGE, Scope.TENANT);
    if (membershipId.equals(me.membershipId())) throw ApiException.badRequest("self", "You can't " + selfAction + ".");
    return memberships.findById(membershipId).orElseThrow(() -> ApiException.notFound("That person isn't a member here."));
  }

  private void requireOwner(String message) {
    if (!permissions.tenantRoles(CurrentUser.require().membershipId()).contains("owner")) throw ApiException.forbidden(message);
  }
}
