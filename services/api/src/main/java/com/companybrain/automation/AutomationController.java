package com.companybrain.automation;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
class AutomationController {
  private final Automation automation;

  AutomationController(Automation automation) {
    this.automation = automation;
  }

  record CreateRule(@NotBlank String name, @NotBlank String trigger, @Nullable List<Map<String, Object>> conditions,
      @NotNull List<Map<String, Object>> actions, @Nullable Boolean enabled) {}

  record UpdateRule(@Nullable String name, @Nullable Boolean enabled, @Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions) {}

  record ApprovalDecision(boolean approve, @Nullable String comment) {}

  @GetMapping("/api/v1/automation/rules")
  List<Automation.Rule> rules() {
    return automation.rules();
  }

  @PostMapping("/api/v1/automation/rules")
  @ResponseStatus(HttpStatus.CREATED)
  Automation.Rule create(@Valid @RequestBody CreateRule req) {
    return automation.create(req.name(), req.trigger(), req.conditions(), req.actions(), !Boolean.FALSE.equals(req.enabled()));
  }

  @PatchMapping("/api/v1/automation/rules/{id}")
  Automation.Rule update(@PathVariable UUID id, @Valid @RequestBody UpdateRule req) {
    return automation.update(id, req.name(), req.enabled(), req.conditions(), req.actions());
  }

  @DeleteMapping("/api/v1/automation/rules/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    automation.delete(id);
  }

  @GetMapping("/api/v1/automation/runs")
  List<Automation.Run> runs(@Nullable @RequestParam(required = false) UUID ruleId) {
    return automation.runs(ruleId);
  }

  @GetMapping("/api/v1/automation/approvals")
  List<Automation.Approval> approvals() {
    return automation.myApprovals();
  }

  @PostMapping("/api/v1/automation/approvals/{id}")
  Automation.Approval decide(@PathVariable UUID id, @Valid @RequestBody ApprovalDecision req) {
    return automation.decide(id, req.approve(), req.comment());
  }

  /** Called by an outside system; the token in the address is the proof. No session. */
  @PostMapping("/api/v1/webhooks/automation/{ruleId}/{token}")
  Map<String, Object> incoming(@PathVariable UUID ruleId, @PathVariable String token, @RequestBody(required = false) Map<String, Object> body) {
    return Map.of("ran", automation.fireWebhook(ruleId, token, body == null ? Map.of() : body));
  }
}
