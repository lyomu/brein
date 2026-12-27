package com.companybrain.platform;

import com.companybrain.shared.DeploymentOnly;
import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Platform console, stage 5: support access (ADR 0041 decisions 29-35). */
@RestController
@DeploymentOnly(DeploymentOnly.Deployment.CLOUD) // support access is ours, on our cloud (ADR 0043)
@RequestMapping("/api/v1/platform/workspaces/{id}/support")
class PlatformSupportController {
  private final PlatformSupport support;
  private final Approvals approvals;

  PlatformSupportController(PlatformSupport support, Approvals approvals) {
    this.support = support;
    this.approvals = approvals;
  }

  @GetMapping
  @StaffOnly(StaffPermission.VIEW)
  PlatformSupport.StaffSupportOverview overview(@PathVariable UUID id) {
    return support.overview(id);
  }

  @GetMapping("/sessions/{sessionId}/views")
  @StaffOnly(StaffPermission.VIEW)
  List<PlatformSupport.StaffSupportPage> views(@PathVariable UUID id, @PathVariable UUID sessionId) {
    return support.views(id, sessionId);
  }

  @PostMapping("/requests")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void request(@PathVariable UUID id, @RequestBody(required = false) @Nullable PlatformSupport.SupportAccessRequest body) {
    support.request(id, body);
  }

  /** Going into a workspace, even read-only, needs a fresh authenticator code. */
  @PostMapping("/sessions")
  @StaffOnly(value = StaffPermission.WORKSPACE_MANAGE, freshCode = true)
  PlatformSupport.SupportSessionLink start(@PathVariable UUID id, @RequestBody(required = false) @Nullable PlatformSupport.SupportSessionStart body) {
    return support.start(id, body);
  }

  @GetMapping("/sessions/{sessionId}/changes")
  @StaffOnly(StaffPermission.VIEW)
  List<PlatformSupport.StaffSupportChange> changes(@PathVariable UUID id, @PathVariable UUID sessionId) {
    return support.changes(id, sessionId);
  }

  /** Break-glass goes to Approvals: another Owner approves it, then the Owner who asked starts the session like any other. */
  @PostMapping("/break-glass")
  @StaffOnly(value = StaffPermission.BREAK_GLASS, freshCode = true)
  Approvals.StaffApproval breakGlass(@PathVariable UUID id, @RequestBody(required = false) @Nullable PlatformSupport.BreakGlassRequest body) {
    return approvals.requestBreakGlass(id, body == null ? null : body.areas(), body == null ? null : body.reason());
  }

  @PostMapping("/permission-check")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  PlatformSupport.PermissionAnswer permissionCheck(@PathVariable UUID id, @RequestBody(required = false) @Nullable PlatformSupport.PermissionQuestion body) {
    return support.check(id, body);
  }
}
