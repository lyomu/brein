package com.companybrain.supportaccess;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.DeploymentOnly;
import com.companybrain.shared.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Support access, on the workspace's own address (ADR 0041 decisions 30-32). */
@RestController
@DeploymentOnly(DeploymentOnly.Deployment.CLOUD) // support access is ours, on our cloud (ADR 0043)
@RequestMapping("/api/v1")
class SupportController {
  private final SupportGrants grants;
  private final SupportSessions sessions;
  private final SupportRepairs repairs;

  SupportController(SupportGrants grants, SupportSessions sessions, SupportRepairs repairs) {
    this.grants = grants;
    this.sessions = sessions;
    this.repairs = repairs;
  }

  record SupportApproval(@Nullable List<String> areas, @Nullable Integer hours, @Nullable List<String> repairs) {}

  record SupportOffer(@Nullable List<String> areas, @Nullable Integer hours, @Nullable String reason, @Nullable List<String> repairs) {}

  record SupportEnter(@Nullable String token) {}

  record SupportSessionInfo(UUID id, String staffName, List<String> areas, OffsetDateTime endsAt, List<String> repairs,
      @io.swagger.v3.oas.annotations.media.Schema(allowableValues = {"grant", "break_glass"}) String kind) {}

  // ---- For the workspace's owners and admins ----

  @GetMapping("/support-access")
  SupportGrants.SupportAccess list() {
    return grants.list();
  }

  @GetMapping("/support-access/sessions/{id}/views")
  List<SupportGrants.SupportPageView> views(@PathVariable UUID id) {
    return grants.views(id);
  }

  /** The repairs a session made, with what they were before and after. */
  @GetMapping("/support-access/sessions/{id}/changes")
  List<SupportRepairs.SupportChange> changes(@PathVariable UUID id) {
    grants.requireAdminForChanges();
    return repairs.changes(id);
  }

  @PostMapping("/support-access/{id}/approve")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void approve(@PathVariable UUID id, @RequestBody(required = false) @Nullable SupportApproval body) {
    grants.approve(id, body == null ? null : body.areas(), body == null ? null : body.hours(), body == null ? null : body.repairs());
  }

  @PostMapping("/support-access/{id}/decline")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void decline(@PathVariable UUID id) {
    grants.decline(id);
  }

  @PostMapping("/support-access/{id}/revoke")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void revoke(@PathVariable UUID id) {
    grants.revoke(id);
  }

  @PostMapping("/support-access/offers")
  @ResponseStatus(HttpStatus.CREATED)
  SupportGrants.SupportGrantView offer(@RequestBody(required = false) @Nullable SupportOffer body) {
    return grants.offer(body == null ? null : body.areas(), body == null ? null : body.hours(), body == null ? null : body.reason(),
        body == null ? null : body.repairs());
  }

  // ---- For a support session ----

  /** Uses the console's one-time link and signs this browser in as the support session. */
  @PostMapping("/support/enter")
  SupportSessionInfo enter(@RequestBody(required = false) @Nullable SupportEnter body, HttpServletRequest http, HttpServletResponse res) {
    return info(sessions.enter(body == null ? null : body.token(), http, res));
  }

  @GetMapping("/support/session")
  SupportSessionInfo session() {
    return info(com.companybrain.shared.SupportContext.current()
        .orElseThrow(() -> ApiException.forbidden("This isn't a support session.")));
  }

  private static SupportSessionInfo info(com.companybrain.shared.SupportContext.Session s) {
    return new SupportSessionInfo(s.id(), s.staffName(), List.copyOf(new TreeSet<>(s.areas())), s.endsAt(), List.copyOf(new TreeSet<>(s.repairs())), s.kind());
  }

  @PostMapping("/support/leave")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void leave(HttpServletRequest http) {
    if (com.companybrain.shared.SupportContext.current().isEmpty()) throw ApiException.forbidden("This isn't a support session.");
    sessions.leave(http);
  }
}
