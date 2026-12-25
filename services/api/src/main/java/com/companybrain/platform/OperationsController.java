package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Platform console, stage 4: failed events, mail and integration health, and pauses (ADR 0041). */
@RestController
@RequestMapping("/api/v1/platform")
class OperationsController {
  private final FailedEvents events;
  private final WorkspaceHealth health;
  private final PauseControl pauses;

  OperationsController(FailedEvents events, WorkspaceHealth health, PauseControl pauses) {
    this.events = events;
    this.health = health;
    this.pauses = pauses;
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

  @PostMapping("/pauses/{id}/end")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  void endPause(@PathVariable UUID id, @RequestBody(required = false) @Nullable PauseControl.PauseEnd body) {
    pauses.end(id, body);
  }
}
