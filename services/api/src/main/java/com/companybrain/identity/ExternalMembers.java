package com.companybrain.identity;

import com.companybrain.tenancy.Seats;
import com.companybrain.access.Principal;
import com.companybrain.access.RoleAdministration;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.organisation.OrgStructure;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Creating, finding and switching on or off people who come from an identity provider (single sign-on or SCIM).
 * They get a password nobody knows, so they can only sign in through the provider (or reset it by email on purpose).
 */
@Service
@Transactional
class ExternalMembers {
  record Found(UUID userId, UUID membershipId, String name, String email, boolean active) {}

  private final Users users;
  private final Memberships memberships;
  private final Passwords passwords;
  private final RoleAdministration roles;
  private final OrgStructure org;
  private final SearchIndex search;
  private final AuditLog audit;
  private final Outbox outbox;
  private final Seats seats;

  ExternalMembers(Users users, Memberships memberships, Passwords passwords, RoleAdministration roles, OrgStructure org, SearchIndex search,
      AuditLog audit, Outbox outbox, Seats seats) {
    this.seats = seats;
    this.users = users;
    this.memberships = memberships;
    this.passwords = passwords;
    this.roles = roles;
    this.org = org;
    this.search = search;
    this.audit = audit;
    this.outbox = outbox;
  }

  Optional<Found> find(String email) {
    var user = users.findByEmail(email);
    if (user.isEmpty()) return Optional.empty();
    return memberships.findByUser(user.get().id()).map(m -> new Found(user.get().id(), m.id(), user.get().name(), user.get().email(), "active".equals(m.status())));
  }

  Optional<Found> findByMembership(UUID membershipId) {
    var m = memberships.findById(membershipId);
    if (m.isEmpty() || !"member".equals(m.get().kind())) return Optional.empty();
    return users.findById(m.get().userId()).map(u -> new Found(u.id(), m.get().id(), u.name(), u.email(), "active".equals(m.get().status())));
  }

  /** Makes sure this person is an active member, creating them if needed. */
  Found provision(String email, String name, String roleKey, String source) {
    String clean = Invitations.normaliseEmail(email).toLowerCase(java.util.Locale.ROOT);
    var existing = find(clean);
    UUID tenant = TenantContext.require();
    if (existing.isPresent()) {
      var f = existing.get();
      if (!f.active()) {
        seats.requireRoom();
        memberships.setStatus(f.membershipId(), "active");
        audit.recordAs("system", null, source, "member.reactivated", "membership", f.membershipId(), Map.of("source", source));
        search.refreshPerson(f.membershipId());
        return new Found(f.userId(), f.membershipId(), f.name(), f.email(), true);
      }
      return f;
    }
    var user = users.findByEmail(clean);
    UUID userId = user.map(Users.User::id).orElseGet(() -> users.create(clean, name == null || name.isBlank() ? clean : name.strip(), passwords.hash(Tokens.random() + "Aa1!")));
    seats.requireRoom();
    if (!roles.roleExists(roleKey)) throw ApiException.badRequest("unknown_role", "The default role no longer exists.");
    UUID membershipId = memberships.create(tenant, userId, "member");
    roles.assign(tenant, Principal.membership(membershipId), roleKey, Scope.TENANT);
    org.createEmployeeProfile(tenant, membershipId, null);
    audit.recordAs("system", null, source, "member.provisioned", "membership", membershipId, Map.of("source", source, "role", roleKey));
    outbox.publish("member.joined", Map.of("membershipId", membershipId, "kind", "member"));
    var u = users.findById(userId).orElseThrow();
    return new Found(userId, membershipId, u.name(), u.email(), true);
  }

  /** Gives a member the roles they don't hold yet (single sign-on group mapping). Never owner, and never takes a role away. */
  void grantRoles(UUID membershipId, java.util.Collection<String> roleKeys, String source) {
    var have = java.util.Set.copyOf(roleKeys(membershipId));
    for (String key : new java.util.LinkedHashSet<>(roleKeys)) {
      if ("owner".equals(key) || have.contains(key) || !roles.roleExists(key)) continue;
      roles.assign(TenantContext.require(), Principal.membership(membershipId), key, Scope.TENANT);
      audit.recordAs("system", null, source, "role.assigned", "membership", membershipId, Map.of("role", key, "source", source));
    }
  }

  /** Switches a member on or off. Switching off ends their sessions at once and refuses to remove the last owner. */
  void setActive(UUID membershipId, boolean active, String source) {
    if (!active && roles.activeOwners() <= 1 && java.util.Set.copyOf(roleKeys(membershipId)).contains("owner")) {
      throw ApiException.conflict("last_owner", "A workspace needs at least one active owner.");
    }
    memberships.setStatus(membershipId, active ? "active" : "deactivated");
    audit.recordAs("system", null, source, active ? "member.reactivated" : "member.deactivated", "membership", membershipId, Map.of("source", source));
    search.refreshPerson(membershipId);
  }

  private java.util.List<String> roleKeys(UUID membershipId) {
    return memberships.list().stream().filter(m -> m.membershipId().equals(membershipId)).findFirst().map(Memberships.Member::roles).orElse(java.util.List.of());
  }

  void rename(UUID userId, String name) {
    if (name != null && !name.isBlank()) users.rename(userId, name.strip());
  }
}
