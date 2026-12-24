package com.companybrain.identity;

import io.swagger.v3.oas.annotations.media.Schema;
import com.companybrain.shared.Nullable;
import com.companybrain.access.Permissions;
import com.companybrain.access.PermissionService;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.organisation.OrgStructure;
import com.companybrain.shared.CurrentUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Members, invitations and the audit trail of the current workspace. */
@RestController
class PeopleController {
  record InviteRequest(@NotBlank String email, @Nullable @Schema(allowableValues = {"member", "guest"}) String kind,
      @Nullable String role, @Nullable OrgStructure.JobDetails job) {}

  record AcceptRequest(@Nullable String name, @NotBlank String password) {}

  record AcceptResult(boolean mfaRequired) {}

  record ChangeRole(@NotBlank @Schema(allowableValues = {"owner", "admin", "manager", "member"}) String role) {}

  private final Memberships memberships;
  private final Invitations invitations;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final SessionAuth sessions;
  private final MemberAdministration admin;

  PeopleController(Memberships memberships, Invitations invitations, PermissionService permissions, AuditLog audit,
      SessionAuth sessions, MemberAdministration admin) {
    this.admin = admin;
    this.memberships = memberships;
    this.invitations = invitations;
    this.permissions = permissions;
    this.audit = audit;
    this.sessions = sessions;
  }

  @GetMapping("/api/v1/members")
  List<Memberships.Member> members() {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.MEMBERS_VIEW, Scope.TENANT);
    return memberships.list();
  }

  @PutMapping("/api/v1/members/{membershipId}/role")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void changeRole(@PathVariable UUID membershipId, @Valid @RequestBody ChangeRole body) {
    admin.changeRole(membershipId, body.role());
  }

  @PostMapping("/api/v1/members/{membershipId}/deactivate")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deactivate(@PathVariable UUID membershipId) {
    admin.deactivate(membershipId);
  }

  @PostMapping("/api/v1/members/{membershipId}/reactivate")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void reactivate(@PathVariable UUID membershipId) {
    admin.reactivate(membershipId);
  }

  @GetMapping("/api/v1/invitations")
  List<Invitations.Invitation> pending() {
    return invitations.pending();
  }

  @PostMapping("/api/v1/invitations")
  @ResponseStatus(HttpStatus.CREATED)
  Invitations.Created invite(@RequestBody InviteRequest req) {
    return invitations.invite(req.email(), req.kind(), req.role(), req.job());
  }

  /** Sends the invitation again with a new link; the old link stops working. */
  @PostMapping("/api/v1/invitations/{id}/resend")
  Invitations.Created resend(@PathVariable UUID id) {
    return invitations.resend(id);
  }

  @DeleteMapping("/api/v1/invitations/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void revoke(@PathVariable UUID id) {
    invitations.revoke(id);
  }

  @GetMapping("/api/v1/invitations/{token}/preview")
  Invitations.Preview preview(@PathVariable String token, HttpServletRequest http) {
    AuthController.requireHost(http, com.companybrain.tenancy.RequestHost.Kind.TENANT);
    return invitations.preview(token);
  }

  /** Accepts and signs the person in to this workspace. */
  @PostMapping("/api/v1/invitations/{token}/accept")
  AcceptResult accept(@PathVariable String token, @RequestBody AcceptRequest req, HttpServletRequest http,
      HttpServletResponse res) {
    AuthController.requireHost(http, com.companybrain.tenancy.RequestHost.Kind.TENANT);
    var a = invitations.accept(token, req.name(), req.password());
    var principal = com.companybrain.shared.SessionUser.tenantUser(a.userId(),
        com.companybrain.shared.TenantContext.require(), a.membershipId(), a.name(), a.email());
    if (a.mfaEnabled()) {
      sessions.signIn(http, res, principal, com.companybrain.shared.Authorities.MFA_PENDING);
      return new AcceptResult(true);
    }
    sessions.signIn(http, res, principal, com.companybrain.shared.Authorities.TENANT_USER);
    return new AcceptResult(false);
  }

  @GetMapping("/api/v1/audit")
  List<AuditLog.Entry> audit(@RequestParam(defaultValue = "100") int limit, @RequestParam(required = false) String action,
      @RequestParam(required = false) String actor, @RequestParam(required = false) java.time.OffsetDateTime before) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.AUDIT_READ, Scope.TENANT);
    return audit.find(limit, action, actor, before);
  }
}
