package com.companybrain.work;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Task tools and engineering planning (ADR 0022). */
@RestController
class EngineeringController {
  private final TaskExtras extras;
  private final Engineering engineering;
  private final CodeLinks code;

  EngineeringController(TaskExtras extras, Engineering engineering, CodeLinks code) {
    this.extras = extras;
    this.engineering = engineering;
    this.code = code;
  }

  record TextRequest(@NotBlank String text) {}

  record ItemPatch(@Nullable Boolean done, @Nullable String text) {}

  record FieldRequest(@NotBlank String name, @NotBlank String type, @Nullable List<String> options) {}

  record ValueRequest(@Nullable String value) {}

  record RepeatRequest(@NotBlank String freq, int interval) {}

  record BulkRequest(@NotNull List<UUID> taskIds, @Nullable String status, @Nullable UUID assigneeId, @Nullable Integer priority,
      @Nullable String addLabel, @Nullable UUID sprintId, @Nullable Boolean delete) {}

  record ClassifyRequest(@Nullable String kind, @Nullable String severity, @Nullable UUID epicId, @Nullable Boolean clearEpic) {}

  record SprintRequest(@NotBlank String name, @Nullable String goal, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {}

  record StatusRequest(@NotBlank String status) {}

  record AssignRequest(@Nullable UUID id) {}

  record ReleaseRequest(@NotBlank String name, @Nullable LocalDate releasedOn) {}

  record ConnectRequest(@NotBlank String provider, @NotBlank String repo) {}

  record LinkRequest(@NotBlank String url, @Nullable String title) {}

  @GetMapping("/api/v1/work/tasks/{id}/checklist")
  List<TaskExtras.ChecklistItem> checklist(@PathVariable UUID id) {
    return extras.checklist(id);
  }

  @PostMapping("/api/v1/work/tasks/{id}/checklist")
  @ResponseStatus(HttpStatus.CREATED)
  List<TaskExtras.ChecklistItem> addItem(@PathVariable UUID id, @Valid @RequestBody TextRequest req) {
    return extras.addItem(id, req.text());
  }

  @PatchMapping("/api/v1/work/checklist/{itemId}")
  List<TaskExtras.ChecklistItem> setItem(@PathVariable UUID itemId, @Valid @RequestBody ItemPatch req) {
    return extras.setItem(itemId, req.done(), req.text());
  }

  @DeleteMapping("/api/v1/work/checklist/{itemId}")
  List<TaskExtras.ChecklistItem> deleteItem(@PathVariable UUID itemId) {
    return extras.deleteItem(itemId);
  }

  @GetMapping("/api/v1/work/projects/{id}/fields")
  List<TaskExtras.Field> fields(@PathVariable UUID id) {
    return extras.fields(id);
  }

  @PostMapping("/api/v1/work/projects/{id}/fields")
  @ResponseStatus(HttpStatus.CREATED)
  List<TaskExtras.Field> addField(@PathVariable UUID id, @Valid @RequestBody FieldRequest req) {
    return extras.addField(id, req.name(), req.type(), req.options());
  }

  @GetMapping("/api/v1/work/tasks/{id}/fields")
  List<TaskExtras.FieldValue> values(@PathVariable UUID id) {
    return extras.values(id);
  }

  @PutMapping("/api/v1/work/tasks/{id}/fields/{fieldId}")
  List<TaskExtras.FieldValue> setValue(@PathVariable UUID id, @PathVariable UUID fieldId, @Valid @RequestBody ValueRequest req) {
    return extras.setValue(id, fieldId, req.value());
  }

  @GetMapping("/api/v1/work/tasks/{id}/repeat")
  TaskExtras.Repeat repeat(@PathVariable UUID id) {
    return extras.repeat(id);
  }

  @PutMapping("/api/v1/work/tasks/{id}/repeat")
  TaskExtras.Repeat setRepeat(@PathVariable UUID id, @Valid @RequestBody RepeatRequest req) {
    return extras.setRepeat(id, req.freq(), req.interval());
  }

  @PostMapping("/api/v1/work/tasks/bulk")
  TaskExtras.BulkResult bulk(@Valid @RequestBody BulkRequest req) {
    return extras.bulk(req.taskIds(), req.status(), req.assigneeId(), req.priority(), req.addLabel(), req.sprintId(), Boolean.TRUE.equals(req.delete()));
  }

  // ---- Engineering ----

  @GetMapping("/api/v1/work/projects/{id}/backlog")
  Engineering.Backlog backlog(@PathVariable UUID id) {
    return engineering.backlog(id);
  }

  @PatchMapping("/api/v1/work/tasks/{id}/classify")
  Engineering.Backlog classify(@PathVariable UUID id, @Valid @RequestBody ClassifyRequest req) {
    return engineering.classify(id, req.kind(), req.severity(), req.epicId(), Boolean.TRUE.equals(req.clearEpic()));
  }

  @PostMapping("/api/v1/work/projects/{id}/sprints")
  @ResponseStatus(HttpStatus.CREATED)
  Engineering.Backlog createSprint(@PathVariable UUID id, @Valid @RequestBody SprintRequest req) {
    return engineering.createSprint(id, req.name(), req.goal(), req.startsOn(), req.endsOn());
  }

  @PatchMapping("/api/v1/work/sprints/{id}")
  Engineering.Backlog sprintStatus(@PathVariable UUID id, @Valid @RequestBody StatusRequest req) {
    return engineering.setSprintStatus(id, req.status());
  }

  @PutMapping("/api/v1/work/tasks/{id}/sprint")
  Engineering.Backlog assignSprint(@PathVariable UUID id, @RequestBody AssignRequest req) {
    return engineering.assignSprint(id, req.id());
  }

  @PostMapping("/api/v1/work/projects/{id}/releases")
  @ResponseStatus(HttpStatus.CREATED)
  Engineering.Backlog createRelease(@PathVariable UUID id, @Valid @RequestBody ReleaseRequest req) {
    return engineering.createRelease(id, req.name(), req.releasedOn());
  }

  @PostMapping("/api/v1/work/releases/{id}/release")
  Engineering.Backlog release(@PathVariable UUID id) {
    return engineering.markReleased(id);
  }

  @PutMapping("/api/v1/work/tasks/{id}/release")
  Engineering.Backlog assignRelease(@PathVariable UUID id, @RequestBody AssignRequest req) {
    return engineering.assignRelease(id, req.id());
  }

  // ---- Code links ----

  @GetMapping("/api/v1/work/projects/{id}/repos")
  List<CodeLinks.Repo> repos(@PathVariable UUID id) {
    return code.repos(id);
  }

  @PostMapping("/api/v1/work/projects/{id}/repos")
  @ResponseStatus(HttpStatus.CREATED)
  CodeLinks.Repo connect(@PathVariable UUID id, @Valid @RequestBody ConnectRequest req) {
    return code.connect(id, req.provider(), req.repo());
  }

  @DeleteMapping("/api/v1/work/repos/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void disconnect(@PathVariable UUID id) {
    code.disconnect(id);
  }

  @GetMapping("/api/v1/work/tasks/{id}/code")
  List<CodeLinks.Link> links(@PathVariable UUID id) {
    return code.forTask(id);
  }

  @PostMapping("/api/v1/work/tasks/{id}/code")
  List<CodeLinks.Link> addLink(@PathVariable UUID id, @Valid @RequestBody LinkRequest req) {
    return code.addManual(id, req.url(), req.title());
  }

  /** Called by GitHub or GitLab. No session: the signature or token is checked against the connected repository's secret. */
  @PostMapping("/api/v1/webhooks/git/{repoId}")
  java.util.Map<String, Object> webhook(@PathVariable UUID repoId, @RequestBody byte[] body,
      @Nullable @RequestHeader(value = "X-GitHub-Event", required = false) String githubEvent,
      @Nullable @RequestHeader(value = "X-Gitlab-Event", required = false) String gitlabEvent,
      @Nullable @RequestHeader(value = "X-Hub-Signature-256", required = false) String signature,
      @Nullable @RequestHeader(value = "X-Gitlab-Token", required = false) String token) {
    int n = code.handleWebhook(repoId, githubEvent != null ? githubEvent : gitlabEvent == null ? "" : gitlabEvent, signature, token, body);
    return java.util.Map.of("linked", n);
  }
}
