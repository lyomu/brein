package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import java.util.List;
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

/** Platform console, stage 4: failed events, health, pauses, incidents, banners, abuse reports and platform settings (ADR 0041). */
@RestController
@RequestMapping("/api/v1/platform")
class PlatformOperationsController {
  private final FailedEvents events;
  private final WorkspaceHealth health;
  private final PauseControl pauses;
  private final Incidents incidents;
  private final Banners banners;
  private final AbuseReports abuse;
  private final PlatformSettings settings;

  PlatformOperationsController(FailedEvents events, WorkspaceHealth health, PauseControl pauses, Incidents incidents, Banners banners, AbuseReports abuse,
      PlatformSettings settings) {
    this.events = events;
    this.health = health;
    this.pauses = pauses;
    this.incidents = incidents;
    this.banners = banners;
    this.abuse = abuse;
    this.settings = settings;
  }

  // ---- Failed events ----

  @GetMapping("/events/dead")
  @StaffOnly(StaffPermission.VIEW)
  List<FailedEvents.DeadEventRow> deadEvents(@RequestParam(required = false) @Nullable UUID workspace, @RequestParam(defaultValue = "100") int limit) {
    return events.list(workspace, limit);
  }

  @PostMapping("/events/retry")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  FailedEvents.EventsRetried retryEvents(@RequestBody(required = false) @Nullable FailedEvents.EventRetry body) {
    return events.retry(body);
  }

  // ---- Mail and integration health ----

  @GetMapping("/workspaces/{id}/mail-health")
  @StaffOnly(StaffPermission.VIEW)
  WorkspaceHealth.MailHealthFigures mailHealth(@PathVariable UUID id) {
    return health.mail(id);
  }

  @GetMapping("/integrations/failing")
  @StaffOnly(StaffPermission.VIEW)
  List<WorkspaceHealth.FailingIntegration> failingIntegrations(@RequestParam(required = false) @Nullable UUID workspace) {
    return health.integrations(workspace);
  }

  // ---- Pauses ----

  @GetMapping("/pauses")
  @StaffOnly(StaffPermission.VIEW)
  List<PauseControl.PauseView> pauses(@RequestParam(required = false) @Nullable UUID workspace) {
    return pauses.list(workspace);
  }

  /** Every workspace at once, so it also needs a fresh code. */
  @PostMapping("/pauses")
  @StaffOnly(value = StaffPermission.WORKSPACE_MANAGE, freshCode = true)
  PauseControl.PauseView pauseEveryone(@RequestBody(required = false) @Nullable PauseControl.PauseStart body) {
    return pauses.start(null, body);
  }

  @PostMapping("/workspaces/{id}/pauses")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  PauseControl.PauseView pauseWorkspace(@PathVariable UUID id, @RequestBody(required = false) @Nullable PauseControl.PauseStart body) {
    return pauses.start(id, body);
  }

  @ResponseStatus(HttpStatus.NO_CONTENT)
  @PostMapping("/pauses/{id}/end")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  void endPause(@PathVariable UUID id, @RequestBody(required = false) @Nullable PauseControl.PauseEnd body) {
    pauses.end(id, body);
  }

  // ---- Incidents ----

  @GetMapping("/incidents")
  @StaffOnly(StaffPermission.VIEW)
  List<Incidents.IncidentRow> incidents() {
    return incidents.list();
  }

  @GetMapping("/incidents/{id}")
  @StaffOnly(StaffPermission.VIEW)
  Incidents.IncidentView incident(@PathVariable UUID id) {
    return incidents.get(id);
  }

  @PostMapping("/incidents")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  Incidents.IncidentView declareIncident(@RequestBody(required = false) @Nullable Incidents.IncidentOpen body) {
    return incidents.open(body);
  }

  @PostMapping("/incidents/{id}/updates")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  Incidents.IncidentView postIncidentUpdate(@PathVariable UUID id, @RequestBody(required = false) @Nullable Incidents.IncidentPost body) {
    return incidents.post(id, body);
  }

  @PutMapping("/incidents/{id}")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  Incidents.IncidentView changeIncident(@PathVariable UUID id, @RequestBody(required = false) @Nullable Incidents.IncidentChange body) {
    return incidents.change(id, body);
  }

  // ---- Banners ----

  @GetMapping("/banners")
  @StaffOnly(StaffPermission.VIEW)
  List<Banners.BannerView> banners() {
    return banners.list();
  }

  @PostMapping("/banners")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  Banners.BannerView createBanner(@RequestBody(required = false) @Nullable Banners.BannerNew body) {
    return banners.create(body);
  }

  @ResponseStatus(HttpStatus.NO_CONTENT)
  @PostMapping("/banners/{id}/end")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  void endBanner(@PathVariable UUID id, @RequestBody(required = false) @Nullable Banners.BannerEnd body) {
    banners.end(id, body);
  }

  // ---- Abuse reports ----

  @GetMapping("/abuse-reports")
  @StaffOnly(StaffPermission.VIEW)
  List<AbuseReports.AbuseReportView> abuseReports(@RequestParam(required = false) @Nullable String status) {
    return abuse.list(status);
  }

  @GetMapping("/abuse-reports/{id}")
  @StaffOnly(StaffPermission.VIEW)
  AbuseReports.AbuseReportView abuseReport(@PathVariable UUID id) {
    return abuse.get(id);
  }

  @PostMapping("/abuse-reports/{id}/close")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  AbuseReports.AbuseReportView closeAbuseReport(@PathVariable UUID id, @RequestBody(required = false) @Nullable AbuseReports.AbuseClose body) {
    return abuse.close(id, body);
  }

  // ---- Platform settings, terms and trials ----

  @GetMapping("/settings")
  @StaffOnly(StaffPermission.VIEW)
  PlatformSettings.PlatformSettingsView settings() {
    return settings.get();
  }

  @PutMapping("/settings")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  PlatformSettings.PlatformSettingsView changeSettings(@RequestBody(required = false) @Nullable PlatformSettings.SettingsChange body) {
    return settings.change(body);
  }

  @GetMapping("/terms")
  @StaffOnly(StaffPermission.VIEW)
  List<PlatformSettings.TermsVersionView> terms() {
    return settings.terms();
  }

  @PostMapping("/terms")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  PlatformSettings.TermsVersionView publishTerms(@RequestBody(required = false) @Nullable PlatformSettings.TermsPublish body) {
    return settings.publish(body);
  }

  @ResponseStatus(HttpStatus.NO_CONTENT)
  @PutMapping("/workspaces/{id}/trial")
  @StaffOnly(StaffPermission.BILLING_MANAGE)
  void changeTrial(@PathVariable UUID id, @RequestBody(required = false) @Nullable PlatformSettings.TrialChange body) {
    settings.trial(id, body);
  }
}
