package com.companybrain.supportaccess;

import com.companybrain.shared.DeploymentOnly;
import com.companybrain.shared.Nullable;
import com.companybrain.work.WorkRepairs;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Repairs in a support session (ADR 0050). The security chain lets a session reach only the repairs its workspace allowed. */
@RestController
@DeploymentOnly(DeploymentOnly.Deployment.CLOUD) // support access is ours, on our cloud (ADR 0043)
@RequestMapping("/api/v1/support/repairs")
class SupportRepairsController {
  private final SupportRepairs repairs;

  SupportRepairsController(SupportRepairs repairs) {
    this.repairs = repairs;
  }

  @GetMapping
  SupportRepairs.SupportRepairsView mine() {
    return repairs.mine();
  }

  @GetMapping("/trash")
  SupportRepairs.SupportTrash trash() {
    return repairs.trash();
  }

  @GetMapping("/shared")
  SupportRepairs.SupportShared shared() {
    return repairs.shared();
  }

  @GetMapping("/people")
  List<WorkRepairs.RepairPerson> people() {
    return repairs.people();
  }

  @PostMapping("/projects/{id}/restore")
  SupportRepairs.SupportChange restoreProject(@PathVariable UUID id) {
    return repairs.restoreProject(id);
  }

  @PostMapping("/wiki-pages/{id}/restore")
  SupportRepairs.SupportChange restorePage(@PathVariable UUID id) {
    return repairs.restorePage(id);
  }

  @PostMapping("/tasks/{id}/status")
  SupportRepairs.SupportChange taskStatus(@PathVariable UUID id, @RequestBody(required = false) @Nullable SupportRepairs.SupportTaskStatus body) {
    return repairs.taskStatus(id, body);
  }

  @PostMapping("/reassign")
  SupportRepairs.SupportChange reassign(@RequestBody(required = false) @Nullable SupportRepairs.SupportReassign body) {
    return repairs.reassign(body);
  }

  @PostMapping("/projects/{id}/workspace-access")
  SupportRepairs.SupportChange projectAccess(@PathVariable UUID id, @RequestBody(required = false) @Nullable SupportRepairs.SupportAccessLevel body) {
    return repairs.projectAccess(id, body);
  }

  @PostMapping("/wiki-pages/{id}/workspace-access")
  SupportRepairs.SupportChange pageAccess(@PathVariable UUID id, @RequestBody(required = false) @Nullable SupportRepairs.SupportAccessLevel body) {
    return repairs.pageAccess(id, body);
  }

  @PostMapping("/integrations/{id}/sync")
  SupportRepairs.SupportChange syncIntegration(@PathVariable UUID id) {
    return repairs.syncIntegration(id);
  }
}
