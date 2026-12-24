package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The platform team and the approvals its Owners decide. */
@RestController
@RequestMapping("/api/v1/platform")
class StaffController {
  record StaffList(List<StaffTeam.StaffMember> members, List<StaffTeam.StaffInvitation> invitations) {}

  record StaffInviteRequest(@NotBlank String email, @Schema(allowableValues = {"owner", "support", "billing", "read_only"}) @NotBlank String role, @NotBlank String reason) {}

  record StaffRoleChange(@Schema(allowableValues = {"owner", "support", "billing", "read_only"}) @NotBlank String role, @NotBlank String reason) {}

  /** Done at once, or waiting for approval when it makes or removes an Owner. The link is only there when an invitation could not be emailed. */
  record StaffChangeResult(@Nullable Approvals.StaffApproval approval, @Nullable String link) {}

  private static final StaffChangeResult DONE = new StaffChangeResult(null, null);

  private final StaffTeam team;
  private final Approvals approvals;

  StaffController(StaffTeam team, Approvals approvals) {
    this.team = team;
    this.approvals = approvals;
  }

  @GetMapping("/staff")
  @StaffOnly(StaffPermission.VIEW)
  StaffList list() {
    return new StaffList(team.members(), team.invitations());
  }

  @PostMapping("/staff/invitations")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  StaffChangeResult invite(@RequestBody StaffInviteRequest req) {
    String reason = StaffAudit.reason(req.reason());
    var role = StaffRole.of(req.role());
    if (role == StaffRole.OWNER) return new StaffChangeResult(approvals.requestOwnerInvite(req.email(), reason), null);
    return new StaffChangeResult(null, team.invite(req.email(), role, reason).link());
  }

  @DeleteMapping("/staff/invitations/{id}")
  @StaffOnly(StaffPermission.STAFF_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void revoke(@PathVariable UUID id) {
    team.revokeInvitation(id);
  }

  @PutMapping("/staff/{id}/role")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  StaffChangeResult role(@PathVariable UUID id, @RequestBody StaffRoleChange req) {
    String reason = StaffAudit.reason(req.reason());
    var to = StaffRole.of(req.role());
    if (StaffTeam.touchesOwner(team.require(id), to)) return new StaffChangeResult(approvals.requestRole(id, to, reason), null);
    team.changeRole(id, to, reason);
    return DONE;
  }

  @PostMapping("/staff/{id}/disable")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  StaffChangeResult disable(@PathVariable UUID id, @RequestBody PlatformController.StaffReason req) {
    String reason = StaffAudit.reason(req.reason());
    var s = team.require(id);
    if (s.role() == StaffRole.OWNER && s.active()) return new StaffChangeResult(approvals.requestDisable(id, reason), null);
    team.disable(id, reason);
    return DONE;
  }

  @PostMapping("/staff/{id}/enable")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void enable(@PathVariable UUID id, @RequestBody PlatformController.StaffReason req) {
    team.enable(id, StaffAudit.reason(req.reason()));
  }

  /** For someone who lost their authenticator and recovery codes. They set it up again at the next sign-in. */
  @PostMapping("/staff/{id}/two-step/reset")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void resetTwoStep(@PathVariable UUID id, @RequestBody PlatformController.StaffReason req) {
    team.resetTwoStep(id, StaffAudit.reason(req.reason()));
  }

  @PostMapping("/staff/{id}/sessions/end")
  @StaffOnly(StaffPermission.STAFF_MANAGE)
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void endSessions(@PathVariable UUID id, @RequestBody PlatformController.StaffReason req) {
    team.endSessions(id, StaffAudit.reason(req.reason()));
  }

  @GetMapping("/approvals")
  @StaffOnly(StaffPermission.VIEW)
  List<Approvals.StaffApproval> approvals() {
    return approvals.list();
  }

  @PostMapping("/approvals/{id}/approve")
  @StaffOnly(value = StaffPermission.STAFF_MANAGE, freshCode = true)
  Approvals.StaffApprovalResult approve(@PathVariable UUID id) {
    return approvals.approve(id);
  }

  @PostMapping("/approvals/{id}/cancel")
  @StaffOnly(StaffPermission.STAFF_MANAGE)
  Approvals.StaffApproval cancel(@PathVariable UUID id) {
    return approvals.cancel(id);
  }
}
