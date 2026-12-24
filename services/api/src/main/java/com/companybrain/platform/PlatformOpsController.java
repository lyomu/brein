package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.FeatureFlags;
import com.companybrain.tenancy.Licence;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Platform console: operate workspaces. */
@RestController
@RequestMapping("/api/v1/platform")
class PlatformOpsController {
  private final PlatformOps ops;
  private final Deletion deletion;
  private final Approvals approvals;
  private final OwnerExports exports;
  private final StaffAudit audit;

  PlatformOpsController(PlatformOps ops, Deletion deletion, Approvals approvals, OwnerExports exports, StaffAudit audit) {
    this.ops = ops;
    this.deletion = deletion;
    this.approvals = approvals;
    this.exports = exports;
    this.audit = audit;
  }

  record FlagsBody(Map<String, Boolean> flags, String reason) {}

  record DeleteBody(String confirm, String reason) {}

  @GetMapping("/operations")
  @StaffOnly(StaffPermission.VIEW)
  List<PlatformOps.Row> overview() {
    return ops.overview();
  }

  @GetMapping("/features")
  @StaffOnly(StaffPermission.VIEW)
  List<FeatureFlags.Flag> features() {
    return ops.flagList();
  }

  @GetMapping("/licence")
  @StaffOnly(StaffPermission.VIEW)
  Licence.LicenceStatus licence() {
    return ops.licence();
  }

  @GetMapping("/health")
  @StaffOnly(StaffPermission.VIEW)
  PlatformOps.Health health() {
    return ops.health();
  }

  /** Newest first. For the next page, pass the time of the last entry as {@code before}. */
  @GetMapping("/audit")
  @StaffOnly(StaffPermission.VIEW)
  List<StaffAudit.StaffAuditEntry> audit(@RequestParam(defaultValue = "50") int limit, @RequestParam(required = false) @Nullable String q,
      @RequestParam(required = false) @Nullable UUID workspace, @RequestParam(required = false) @Nullable OffsetDateTime before) {
    return audit.find(limit, q, workspace, before);
  }

  @GetMapping("/deletions")
  @StaffOnly(StaffPermission.VIEW)
  List<Deletion.DeletionRecord> deletions() {
    return deletion.records();
  }

  @PutMapping("/tenants/{id}/plan")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void plan(@PathVariable UUID id, @RequestBody PlatformOps.PlanChange body) {
    ops.setPlan(id, body);
  }

  @PutMapping("/tenants/{id}/features")
  @StaffOnly(StaffPermission.FLAGS_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void features(@PathVariable UUID id, @RequestBody FlagsBody body) {
    ops.setFlags(id, body.flags() == null ? Map.of() : body.flags(), body.reason());
  }

  /** Locks everyone out now; the workspace can be deleted for good after 30 days. */
  @PostMapping("/tenants/{id}/deletion")
  @StaffOnly(value = StaffPermission.WORKSPACE_DELETE, freshCode = true)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void requestDeletion(@PathVariable UUID id, @RequestBody PlatformController.StaffReason body) {
    deletion.schedule(id, body.reason());
  }

  @PostMapping("/tenants/{id}/deletion/cancel")
  @StaffOnly(StaffPermission.WORKSPACE_DELETE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void cancelDeletion(@PathVariable UUID id, @RequestBody PlatformController.StaffReason body) {
    deletion.cancel(id, body.reason());
  }

  /** Asks for approval to delete the workspace for good. */
  @PostMapping("/tenants/{id}/delete")
  @StaffOnly(value = StaffPermission.WORKSPACE_DELETE, freshCode = true)
  @ResponseStatus(HttpStatus.ACCEPTED)
  Approvals.StaffApproval delete(@PathVariable UUID id, @RequestBody DeleteBody body) {
    return approvals.requestDeletion(id, body.confirm(), body.reason());
  }

  @PostMapping("/tenants/{id}/hold")
  @StaffOnly(value = StaffPermission.WORKSPACE_DELETE, freshCode = true)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void hold(@PathVariable UUID id, @RequestBody PlatformController.StaffReason body) {
    deletion.hold(id, body.reason());
  }

  @PostMapping("/tenants/{id}/hold/lift")
  @StaffOnly(value = StaffPermission.WORKSPACE_DELETE, freshCode = true)
  @ResponseStatus(HttpStatus.ACCEPTED)
  Approvals.StaffApproval liftHold(@PathVariable UUID id, @RequestBody PlatformController.StaffReason body) {
    return approvals.requestLift(id, body.reason());
  }

  /** Emails the workspace's owners a link to download their own export. Staff never see the link or the data. */
  @PostMapping("/tenants/{id}/export-link")
  @StaffOnly(value = StaffPermission.WORKSPACE_MANAGE, freshCode = true)
  OwnerExports.ExportLinkSent exportLink(@PathVariable UUID id, @RequestBody PlatformController.StaffReason body) {
    return exports.send(id, body.reason());
  }
}
