package com.companybrain.platform;

import com.companybrain.shared.DeploymentOnly;
import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Platform console, stage 3: plans, flags, kill switches, overrides, billing and AI cost (ADR 0041). */
@RestController
@RequestMapping("/api/v1/platform")
class CommercialController {
  private final Catalogue catalogue;
  private final WorkspaceCommercial workspace;
  private final BillingOverview billing;

  CommercialController(Catalogue catalogue, WorkspaceCommercial workspace, BillingOverview billing) {
    this.catalogue = catalogue;
    this.workspace = workspace;
    this.billing = billing;
  }

  record EndBody(@Nullable String reason) {}

  // ---- Plans ----------------------------------------------------------------------------------------

  @GetMapping("/plans")
  @StaffOnly(StaffPermission.VIEW)
  List<Catalogue.PlanRow> plans() {
    return catalogue.plans();
  }

  @PostMapping("/plans")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  @ResponseStatus(HttpStatus.CREATED)
  Catalogue.PlanRow createPlan(@RequestBody Catalogue.PlanBody body) {
    return catalogue.createPlan(body);
  }

  @PutMapping("/plans/{key}")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  Catalogue.PlanRow updatePlan(@PathVariable String key, @RequestBody Catalogue.PlanBody body) {
    return catalogue.updatePlan(key, body);
  }

  // ---- Flags and kill switches ----------------------------------------------------------------------

  @GetMapping("/flags")
  @StaffOnly(StaffPermission.VIEW)
  List<Catalogue.FlagRow> flags() {
    return catalogue.flags();
  }

  @PutMapping("/flags/{key}")
  @StaffOnly(StaffPermission.FLAGS_MANAGE)
  Catalogue.FlagRow putFlag(@PathVariable String key, @RequestBody Catalogue.FlagBody body) {
    return catalogue.putFlag(key, body);
  }

  /** Hands the feature back to the plans. A POST, so the reason can travel in the body. */
  @PostMapping("/flags/{key}/remove")
  @StaffOnly(StaffPermission.FLAGS_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeFlag(@PathVariable String key, @RequestBody EndBody body) {
    catalogue.deleteFlag(key, body.reason());
  }

  @GetMapping("/kill-switches")
  @StaffOnly(StaffPermission.VIEW)
  List<Catalogue.KillSwitch> killSwitches() {
    return catalogue.killSwitches();
  }

  @PostMapping("/kill-switches")
  @StaffOnly(value = StaffPermission.FLAGS_MANAGE, freshCode = true)
  @ResponseStatus(HttpStatus.CREATED)
  Catalogue.KillSwitch kill(@RequestBody Catalogue.KillBody body) {
    return catalogue.kill(body);
  }

  @PostMapping("/kill-switches/remove")
  @StaffOnly(StaffPermission.FLAGS_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unkill(@RequestBody Catalogue.KillBody body) {
    catalogue.unkill(body);
  }

  // ---- One workspace --------------------------------------------------------------------------------

  @GetMapping("/workspaces/{id}/entitlements")
  @StaffOnly(StaffPermission.VIEW)
  WorkspaceCommercial.EntitlementsView entitlements(@PathVariable UUID id) {
    return workspace.entitlements(id);
  }

  @PostMapping("/workspaces/{id}/overrides/feature")
  @StaffOnly(StaffPermission.FLAGS_MANAGE)
  @ResponseStatus(HttpStatus.CREATED)
  WorkspaceCommercial.OverrideRow overrideFeature(@PathVariable UUID id, @RequestBody WorkspaceCommercial.FeatureOverrideBody body) {
    return workspace.overrideFeature(id, body);
  }

  @PostMapping("/workspaces/{id}/overrides/feature/{overrideId}/end")
  @StaffOnly(StaffPermission.FLAGS_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void endFeatureOverride(@PathVariable UUID id, @PathVariable UUID overrideId, @RequestBody EndBody body) {
    workspace.endOverride(id, overrideId, true, body.reason());
  }

  @PostMapping("/workspaces/{id}/overrides/limit")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  @ResponseStatus(HttpStatus.CREATED)
  WorkspaceCommercial.OverrideRow overrideLimit(@PathVariable UUID id, @RequestBody WorkspaceCommercial.LimitOverrideBody body) {
    return workspace.overrideLimit(id, body);
  }

  @PostMapping("/workspaces/{id}/overrides/limit/{overrideId}/end")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void endLimitOverride(@PathVariable UUID id, @PathVariable UUID overrideId, @RequestBody EndBody body) {
    workspace.endOverride(id, overrideId, false, body.reason());
  }

  @GetMapping("/workspaces/{id}/billing")
  @DeploymentOnly(DeploymentOnly.Deployment.CLOUD)
  @StaffOnly(StaffPermission.VIEW)
  WorkspaceCommercial.WorkspaceBillingView workspaceBilling(@PathVariable UUID id) {
    return workspace.billing(id);
  }

  @PostMapping("/workspaces/{id}/credits")
  @DeploymentOnly(DeploymentOnly.Deployment.CLOUD)
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  @ResponseStatus(HttpStatus.CREATED)
  WorkspaceCommercial.WorkspaceCredit credit(@PathVariable UUID id, @RequestBody WorkspaceCommercial.CreditBody body) {
    return workspace.credit(id, body);
  }

  @PostMapping("/workspaces/{id}/payment/extend")
  @DeploymentOnly(DeploymentOnly.Deployment.CLOUD)
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  WorkspaceCommercial.PaymentProgress extendPayment(@PathVariable UUID id, @RequestBody WorkspaceCommercial.ExtendBody body) {
    return workspace.extend(id, body);
  }

  // ---- Across workspaces ----------------------------------------------------------------------------

  @GetMapping("/billing")
  @DeploymentOnly(DeploymentOnly.Deployment.CLOUD)
  @StaffOnly(StaffPermission.VIEW)
  BillingOverview.BillingSummary billing() {
    return billing.summary();
  }

  @GetMapping("/ai-cost")
  @StaffOnly(StaffPermission.VIEW)
  BillingOverview.AiCost aiCost(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @Nullable LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @Nullable LocalDate to,
      @RequestParam(required = false) @Nullable UUID workspace) {
    return billing.aiCost(from, to, workspace);
  }

  @GetMapping("/ai-cost.csv")
  @StaffOnly(StaffPermission.VIEW)
  ResponseEntity<String> aiCostCsv(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @Nullable LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @Nullable LocalDate to,
      @RequestParam(required = false) @Nullable UUID workspace) {
    return ResponseEntity.ok().header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=utf-8")
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"ai-cost.csv\"").body(billing.aiCostCsv(from, to, workspace));
  }
}
