package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Platform console, stage 2: overview, workspace pages, logins and messages to admins (ADR 0041). */
@RestController
@RequestMapping("/api/v1/platform")
class ConsoleController {
  private final Workspaces workspaces;
  private final WorkspaceChanges changes;
  private final Logins logins;
  private final AdminMessages messages;

  ConsoleController(Workspaces workspaces, WorkspaceChanges changes, Logins logins, AdminMessages messages) {
    this.workspaces = workspaces;
    this.changes = changes;
    this.logins = logins;
    this.messages = messages;
  }

  record NoteBody(@Nullable String body) {}

  record RenameBody(@Nullable String name, @Nullable String reason) {}

  record AddressBody(@Nullable String address, @Nullable String reason) {}

  record OwnerInviteBody(@Nullable String email, @Nullable String reason) {}

  record LoginHelpBody(@Nullable String email, @Nullable UUID workspaceId, @Nullable String reason) {}

  @GetMapping("/overview")
  @StaffOnly(StaffPermission.VIEW)
  Workspaces.PlatformOverview overview() {
    return workspaces.overview();
  }

  /** Pages of 50. Status is active, suspended or deleting; sort is name, created, people, active or ai. */
  @GetMapping("/workspaces")
  @StaffOnly(StaffPermission.VIEW)
  Workspaces.WorkspacePage list(@RequestParam(required = false) @Nullable String q, @RequestParam(required = false) @Nullable String plan,
      @RequestParam(required = false) @Nullable String status, @RequestParam(required = false) @Nullable String sort,
      @RequestParam(defaultValue = "1") int page) {
    return workspaces.list(q, plan, status, sort, page);
  }

  @GetMapping("/workspaces/{id}")
  @StaffOnly(StaffPermission.VIEW)
  Workspaces.WorkspaceDetail detail(@PathVariable UUID id) {
    return workspaces.detail(id);
  }

  @GetMapping("/workspaces/{id}/timeline")
  @StaffOnly(StaffPermission.VIEW)
  List<Workspaces.TimelineEntry> timeline(@PathVariable UUID id, @RequestParam(required = false) @Nullable OffsetDateTime before,
      @RequestParam(defaultValue = "50") int limit) {
    return workspaces.timeline(id, CurrentUser.require().id(), before, limit);
  }

  @GetMapping("/workspaces/{id}/usage")
  @StaffOnly(StaffPermission.VIEW)
  List<Workspaces.WorkspaceUsageDay> usage(@PathVariable UUID id, @RequestParam(defaultValue = "30") int days) {
    return workspaces.usage(id, days);
  }

  @PostMapping("/workspaces/{id}/notes")
  @StaffOnly(StaffPermission.CONTACT)
  @ResponseStatus(HttpStatus.CREATED)
  WorkspaceChanges.WorkspaceNote addNote(@PathVariable UUID id, @RequestBody NoteBody body) {
    return changes.addNote(id, body.body());
  }

  @DeleteMapping("/workspaces/{id}/notes/{noteId}")
  @StaffOnly(StaffPermission.CONTACT)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteNote(@PathVariable UUID id, @PathVariable UUID noteId) {
    changes.deleteNote(id, noteId);
  }

  @PutMapping("/workspaces/{id}/name")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  Workspaces.WorkspaceDetail rename(@PathVariable UUID id, @RequestBody RenameBody body) {
    changes.rename(id, body.name(), body.reason());
    return workspaces.detail(id);
  }

  record SecurityResetBody(@Nullable String reason) {}

  /** Lifts a workspace's IP allow list and two-step requirement, for an owner who locked themselves out. */
  @PostMapping("/workspaces/{id}/security/reset")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  Workspaces.WorkspaceDetail resetSecurity(@PathVariable UUID id, @RequestBody SecurityResetBody body) {
    changes.resetSecurity(id, body.reason());
    return workspaces.detail(id);
  }

  /** The old address keeps sending people on for 90 days. */
  @PutMapping("/workspaces/{id}/address")
  @StaffOnly(value = StaffPermission.WORKSPACE_MANAGE, freshCode = true)
  Workspaces.WorkspaceDetail changeAddress(@PathVariable UUID id, @RequestBody AddressBody body) {
    changes.changeAddress(id, body.address(), body.reason());
    return workspaces.detail(id);
  }

  /** Only while no owner has joined. */
  @PostMapping("/workspaces/{id}/owner-invite")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  WorkspaceChanges.OwnerInviteSent ownerInvite(@PathVariable UUID id, @RequestBody OwnerInviteBody body) {
    return changes.sendOwnerInvite(id, body.email(), body.reason());
  }

  /** An exact email address; never a partial search across people. */
  @GetMapping("/logins")
  @StaffOnly(StaffPermission.VIEW)
  Logins.Login login(@RequestParam(required = false) @Nullable String email) {
    return logins.find(email).orElseThrow(() -> ApiException.notFound("No login with that email address."));
  }

  @PostMapping("/logins/unlock")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unlock(@RequestBody LoginHelpBody body) {
    logins.unlock(body.email(), body.workspaceId(), body.reason());
  }

  @PostMapping("/logins/password-reset")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void passwordReset(@RequestBody LoginHelpBody body) {
    logins.sendPasswordReset(body.email(), body.workspaceId(), body.reason());
  }

  @PostMapping("/logins/end-sessions")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void endSessions(@RequestBody LoginHelpBody body) {
    logins.endSessions(body.email(), body.reason());
  }

  @PostMapping("/messages/preview")
  @StaffOnly(StaffPermission.CONTACT)
  AdminMessages.AdminMessagePreview previewMessage(@RequestBody AdminMessages.AdminMessageRequest body) {
    return messages.preview(body);
  }

  @PostMapping("/messages")
  @StaffOnly(StaffPermission.CONTACT)
  AdminMessages.AdminMessageSent sendMessage(@RequestBody AdminMessages.AdminMessageRequest body) {
    return messages.send(body);
  }
}
