package com.companybrain.identity;

import com.companybrain.access.Principal;
import com.companybrain.access.RoleAdministration;
import com.companybrain.access.Scope;
import com.companybrain.organisation.OrgStructure;
import com.companybrain.shared.ApiException;
import com.companybrain.tenancy.SignupSettings;
import com.companybrain.tenancy.TenantProvisioning;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Creates a workspace with its first owner: from the sign-up form with a password, or through Google or Microsoft
 * (ADR 0053). Creating it accepts the terms shown beside the form.
 */
@Component
class Signups {
  record Created(UUID userId, UUID tenantId, String slug) {}

  private final TenantProvisioning provisioning;
  private final SignupSettings settings;
  private final Memberships memberships;
  private final RoleAdministration roles;
  private final OrgStructure org;
  private final Terms terms;

  Signups(TenantProvisioning provisioning, SignupSettings settings, Memberships memberships, RoleAdministration roles, OrgStructure org,
      Terms terms) {
    this.provisioning = provisioning;
    this.settings = settings;
    this.memberships = memberships;
    this.roles = roles;
    this.org = org;
    this.terms = terms;
  }

  void requireOpen() {
    if (!settings.current().signupOpen()) {
      throw new ApiException(HttpStatus.FORBIDDEN, "signup_closed", "Sign-up is closed for now. Ask us for a workspace and we'll set one up for you.");
    }
  }

  /**
   * Makes the workspace and its owner's membership. {@code owner} runs inside the same transaction and returns the
   * account: an existing one, or one it creates.
   */
  Created create(String organisationName, String subdomain, Supplier<UUID> owner) {
    requireOpen();
    UUID[] userId = new UUID[1];
    var created = provisioning.provision(organisationName, subdomain, settings.current().defaultPlan(), p -> {
      userId[0] = owner.get();
      UUID membershipId = memberships.create(p.tenantId(), userId[0], "member");
      roles.assign(p.tenantId(), Principal.membership(membershipId), "owner", Scope.TENANT);
      org.createEmployeeProfile(p.tenantId(), membershipId, null);
      terms.acceptCurrent(p.tenantId(), membershipId);
    });
    return new Created(userId[0], created.tenantId(), created.slug());
  }
}
