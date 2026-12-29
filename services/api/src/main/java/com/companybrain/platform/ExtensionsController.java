package com.companybrain.platform;

import com.companybrain.shared.DeploymentOnly;
import com.companybrain.shared.DeploymentOnly.Deployment;
import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Platform console, stage 6: revenue, licences and installs, releases, this install's check-in, custom domains (ADR 0043). */
@RestController
@RequestMapping("/api/v1/platform")
class ExtensionsController {
  private final Revenue revenue;
  private final Installs installs;
  private final InstallCheckIn checkIn;
  private final CustomDomains domains;

  ExtensionsController(Revenue revenue, Installs installs, InstallCheckIn checkIn, CustomDomains domains) {
    this.revenue = revenue;
    this.installs = installs;
    this.checkIn = checkIn;
    this.domains = domains;
  }

  record ReasonBody(@Nullable String reason) {}

  @GetMapping("/revenue")
  @StaffOnly(StaffPermission.VIEW)
  @DeploymentOnly(Deployment.CLOUD)
  Revenue.RevenueView revenue(@RequestParam(defaultValue = "12") int months) {
    return revenue.view(months);
  }

  // ---- Licences, installs and releases (our side) ---------------------------------------------------

  @GetMapping("/licences")
  @StaffOnly(StaffPermission.VIEW)
  @DeploymentOnly(Deployment.CLOUD)
  List<Installs.LicenceRow> licences() {
    return installs.licences();
  }

  @PostMapping("/licences")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  @DeploymentOnly(Deployment.CLOUD)
  @ResponseStatus(HttpStatus.CREATED)
  Installs.LicenceRecorded recordLicence(@RequestBody Installs.LicenceBody body) {
    return installs.record(body);
  }

  @PostMapping("/licences/{id}/retire")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  @DeploymentOnly(Deployment.CLOUD)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void retireLicence(@PathVariable UUID id, @RequestBody ReasonBody body) {
    installs.retire(id, body.reason());
  }

  @GetMapping("/installs")
  @StaffOnly(StaffPermission.VIEW)
  @DeploymentOnly(Deployment.CLOUD)
  List<Installs.InstallRow> installs() {
    return installs.installs();
  }

  @GetMapping("/releases")
  @StaffOnly(StaffPermission.VIEW)
  @DeploymentOnly(Deployment.CLOUD)
  List<Installs.ReleaseRow> releases() {
    return installs.releases();
  }

  @PostMapping("/releases")
  @StaffOnly(StaffPermission.STAFF_MANAGE)
  @DeploymentOnly(Deployment.CLOUD)
  @ResponseStatus(HttpStatus.CREATED)
  Installs.ReleaseRow publishRelease(@RequestBody Installs.ReleaseBody body) {
    return installs.publish(body);
  }

  // ---- This install (self-hosted side) --------------------------------------------------------------

  @GetMapping("/install")
  @StaffOnly(StaffPermission.VIEW)
  @DeploymentOnly(Deployment.SELF_HOSTED)
  InstallCheckIn.InstallStatus install() {
    return checkIn.status();
  }

  @PostMapping("/install/check-in")
  @StaffOnly(StaffPermission.STAFF_MANAGE)
  @DeploymentOnly(Deployment.SELF_HOSTED)
  InstallCheckIn.InstallStatus checkInNow() {
    return checkIn.send();
  }

  // ---- Custom domains -------------------------------------------------------------------------------

  @GetMapping("/workspaces/{id}/domains")
  @StaffOnly(StaffPermission.VIEW)
  List<CustomDomains.DomainRow> domains(@PathVariable UUID id) {
    return domains.list(id);
  }

  @PostMapping("/workspaces/{id}/domains")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  @ResponseStatus(HttpStatus.CREATED)
  CustomDomains.DomainRow addDomain(@PathVariable UUID id, @RequestBody CustomDomains.DomainBody body) {
    return domains.add(id, body);
  }

  @PostMapping("/workspaces/{id}/domains/{domainId}/check")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  CustomDomains.DomainRow checkDomain(@PathVariable UUID id, @PathVariable UUID domainId) {
    return domains.check(id, domainId);
  }

  @PostMapping("/workspaces/{id}/domains/{domainId}/remove")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeDomain(@PathVariable UUID id, @PathVariable UUID domainId, @RequestBody ReasonBody body) {
    domains.remove(id, domainId, body.reason());
  }
}
