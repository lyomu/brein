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
import org.springframework.web.bind.annotation.PutMapping;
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

  /** Give either conditions and actions (the shape from before graphs) or a graph. With {@code draft} the graph is saved and the workflow stays off until published. */
  record CreateRule(@NotBlank String name, @NotBlank String trigger, @Nullable List<Map<String, Object>> conditions,
      @Nullable List<Map<String, Object>> actions, @Nullable Boolean enabled, @Nullable Graph graph, @Nullable Schedules.Schedule schedule, @Nullable Boolean draft) {}

  record UpdateRule(@Nullable String name, @Nullable Boolean enabled, @Nullable List<Map<String, Object>> conditions, @Nullable List<Map<String, Object>> actions,
      @Nullable String trigger, @Nullable Schedules.Schedule schedule) {}

  record AutomationDraft(@NotNull Graph graph) {}

  record RunNow(@Nullable Map<String, Object> payload) {}

  record ApprovalDecision(boolean approve, @Nullable String comment) {}

  @GetMapping("/api/v1/automation/rules")
  List<Automation.Rule> rules() {
    return automation.rules();
  }

  @PostMapping("/api/v1/automation/rules")
  @ResponseStatus(HttpStatus.CREATED)
  Automation.Rule create(@Valid @RequestBody CreateRule req) {
    return automation.create(req.name(), req.trigger(), req.conditions(), req.actions(), !Boolean.FALSE.equals(req.enabled()), req.graph(), req.schedule(),
        Boolean.TRUE.equals(req.draft()));
  }

  @GetMapping("/api/v1/automation/catalog")
  Automation.Catalog catalog() {
    return automation.catalog();
  }

  @GetMapping("/api/v1/automation/rules/{id}")
  Automation.Rule rule(@PathVariable UUID id) {
    return automation.get(id);
  }

  @GetMapping("/api/v1/automation/rules/{id}/versions")
  List<Automation.Version> versions(@PathVariable UUID id) {
    return automation.versions(id);
  }

  @GetMapping("/api/v1/automation/rules/{id}/graph")
  Automation.GraphView graph(@PathVariable UUID id, @Nullable @RequestParam(required = false) Integer version) {
    return automation.graph(id, version);
  }

  @PutMapping("/api/v1/automation/rules/{id}/draft")
  Automation.GraphView saveDraft(@PathVariable UUID id, @Valid @RequestBody AutomationDraft req) {
    return automation.saveDraft(id, req.graph());
  }

  @DeleteMapping("/api/v1/automation/rules/{id}/draft")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void discardDraft(@PathVariable UUID id) {
    automation.discardDraft(id);
  }

  @PostMapping("/api/v1/automation/rules/{id}/publish")
  Automation.Rule publish(@PathVariable UUID id) {
    return automation.publish(id);
  }

  @PostMapping("/api/v1/automation/rules/{id}/versions/{version}/restore")
  Automation.GraphView restore(@PathVariable UUID id, @PathVariable int version) {
    return automation.restore(id, version);
  }

  @PostMapping("/api/v1/automation/rules/{id}/run")
  Automation.Run runNow(@PathVariable UUID id, @RequestBody(required = false) RunNow req) {
    return automation.runNow(id, req == null ? null : req.payload());
  }

  @PostMapping("/api/v1/automation/runs/{id}/cancel")
  Automation.Run cancel(@PathVariable UUID id) {
    return automation.cancel(id);
  }

  @PatchMapping("/api/v1/automation/rules/{id}")
  Automation.Rule update(@PathVariable UUID id, @Valid @RequestBody UpdateRule req) {
    return automation.update(id, req.name(), req.enabled(), req.conditions(), req.actions(), req.trigger(), req.schedule());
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
