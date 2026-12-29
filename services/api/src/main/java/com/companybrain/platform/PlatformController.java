package com.companybrain.platform;

import com.companybrain.identity.Invitations;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.tenancy.TenantProvisioning;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Workspaces: list, create, suspend and reactivate. */
@RestController
@RequestMapping("/api/v1/platform")
class PlatformController {
  record TenantRow(UUID id, String slug, String name, String plan,
      @Schema(allowableValues = {"active", "suspended"}) String status, long members, OffsetDateTime createdAt,
      String url) {}

  record CreateTenant(@NotBlank String name, @NotBlank String subdomain, @NotBlank String ownerEmail,
      @Nullable String plan) {}

  record CreatedTenant(TenantRow tenant, String ownerInviteLink, boolean mailed) {}

  /** Why a staff member is doing this. Kept in the audit log. */
  record StaffReason(@NotBlank String reason) {}

  private final TenantDirectory tenants;
  private final TenantProvisioning provisioning;
  private final Invitations invitations;
  private final PlatformOps ops;
  private final PlatformDb db;
  private final StaffAudit audit;
  private final CbProperties props;
  private final com.companybrain.tenancy.SignupSettings signupSettings;

  PlatformController(TenantDirectory tenants, TenantProvisioning provisioning, Invitations invitations, PlatformOps ops, PlatformDb db, StaffAudit audit,
      CbProperties props, com.companybrain.tenancy.SignupSettings signupSettings) {
    this.signupSettings = signupSettings;
    this.tenants = tenants;
    this.provisioning = provisioning;
    this.invitations = invitations;
    this.ops = ops;
    this.db = db;
    this.audit = audit;
    this.props = props;
  }

  @GetMapping("/tenants")
  @StaffOnly(StaffPermission.VIEW)
  List<TenantRow> list() {
    Map<UUID, Long> counts = db.jdbc().sql("select tenant_id, members from cb_tenant_member_counts()")
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getLong(2))).list().stream()
        .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    return tenants.all().stream().map(t -> row(t, counts.getOrDefault(t.id(), 0L))).toList();
  }

  /** Creates a tenant and invites its first owner by email. */
  @PostMapping("/tenants")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  @ResponseStatus(HttpStatus.CREATED)
  CreatedTenant create(@RequestBody CreateTenant req) {
    Invitations.Created[] invite = new Invitations.Created[1];
    var p = provisioning.provision(req.name(), req.subdomain(), req.plan() == null ? signupSettings.current().defaultPlan() : req.plan(),
        created -> invite[0] = invitations.inviteOwner(req.ownerEmail()));
    var t = tenants.findById(p.tenantId()).orElseThrow();
    audit.record("workspace.created", new StaffAudit.Workspace(t.id(), t.slug(), t.name()), req.ownerEmail(), null, null, Map.of("plan", t.plan()));
    return new CreatedTenant(row(t, 0), invite[0].link(), invite[0].mailed());
  }

  @PostMapping("/tenants/{id}/suspend")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  TenantRow suspend(@PathVariable UUID id, @RequestBody StaffReason body) {
    ops.setActive(id, false, body.reason());
    return row(tenants.findById(id).orElseThrow(), -1);
  }

  @PostMapping("/tenants/{id}/reactivate")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  TenantRow reactivate(@PathVariable UUID id, @RequestBody StaffReason body) {
    ops.setActive(id, true, body.reason());
    return row(tenants.findById(id).orElseThrow(), -1);
  }

  private TenantRow row(TenantDirectory.Tenant t, long members) {
    return new TenantRow(t.id(), t.slug(), t.name(), t.plan(), t.status(), members, t.createdAt(), props.workspaceUrl(t.slug()));
  }
}
