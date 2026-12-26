package com.companybrain.work;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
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
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Estimates, time, timeline, workload and goals (ADR 0021). */
@RestController
@RequestMapping("/api/v1/work")
class PlanningController {
  private final Effort effort;
  private final Goals goals;
  private final GoalActivity goalActivity;

  PlanningController(Effort effort, Goals goals, GoalActivity goalActivity) {
    this.effort = effort;
    this.goals = goals;
    this.goalActivity = goalActivity;
  }

  record CheckInRequest(@NotNull @Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health, @Nullable String body) {}

  record ScheduleRequest(@Nullable LocalDate startDate, @Nullable Boolean clearStart, @Nullable Integer estimateMinutes, @Nullable Boolean clearEstimate) {}

  record LogTimeRequest(int minutes, @Nullable LocalDate workedOn, @Nullable String note) {}

  record CreateGoal(@NotNull @Schema(allowableValues = {"company", "department", "team", "individual"}) String level, @NotBlank String title,
      @Nullable String description, @Nullable UUID parentId, @Nullable UUID departmentId, @Nullable UUID teamId,
      @Nullable LocalDate periodStart, @Nullable LocalDate periodEnd, @Nullable UUID ownerId) {}

  record UpdateGoal(@Nullable String title, @Nullable String description, @Nullable Integer manualProgress, @Nullable Boolean clearManual,
      @Nullable Boolean archived, @Nullable UUID parentId, @Nullable Boolean clearParent,
      @Nullable @Schema(allowableValues = {"company", "department", "team", "individual"}) String level, @Nullable UUID departmentId, @Nullable UUID teamId,
      @Nullable UUID ownerId, @Nullable LocalDate periodStart, @Nullable LocalDate periodEnd, @Nullable Boolean clearPeriodStart,
      @Nullable Boolean clearPeriodEnd) {}

  record KeyResultRequest(@NotBlank String title, @Nullable @Schema(allowableValues = {"percent", "metric"}) String kind, @Nullable Double startValue,
      @Nullable Double targetValue, @Nullable Double currentValue, @Nullable String unit) {}

  record UpdateKeyResult(@Nullable String title, @Nullable Integer manualProgress, @Nullable Boolean clearManual,
      @Nullable @Schema(allowableValues = {"percent", "metric"}) String kind, @Nullable Double startValue, @Nullable Double targetValue,
      @Nullable Double currentValue, @Nullable Boolean clearCurrent, @Nullable String unit) {}

  record KeyResultLinkRequest(@NotNull @Schema(allowableValues = {"project", "task", "milestone"}) String type, @NotNull UUID id) {}

  @GetMapping("/tasks/{id}/effort")
  Effort.TaskEffort getEffort(@PathVariable UUID id) {
    return effort.effort(id);
  }

  @PatchMapping("/tasks/{id}/schedule")
  Effort.TaskEffort schedule(@PathVariable UUID id, @Valid @RequestBody ScheduleRequest req) {
    return effort.schedule(id, req.startDate(), Boolean.TRUE.equals(req.clearStart()), req.estimateMinutes(), Boolean.TRUE.equals(req.clearEstimate()));
  }

  @PostMapping("/tasks/{id}/time")
  @ResponseStatus(HttpStatus.CREATED)
  Effort.TaskEffort logTime(@PathVariable UUID id, @Valid @RequestBody LogTimeRequest req) {
    return effort.logTime(id, req.minutes(), req.workedOn(), req.note());
  }

  @DeleteMapping("/time/{entryId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteTime(@PathVariable UUID entryId) {
    effort.deleteTime(entryId);
  }

  @GetMapping("/projects/{id}/timeline")
  Effort.Timeline timeline(@PathVariable UUID id) {
    return effort.timeline(id);
  }

  @GetMapping("/workload")
  List<Effort.WeekLoad> workload(@Nullable @RequestParam(required = false) LocalDate from, @RequestParam(defaultValue = "4") int weeks) {
    return effort.workload(from == null ? LocalDate.now() : from, weeks);
  }

  // ---- Goals ----

  @GetMapping("/goals")
  List<Goals.GoalSummary> goals(@RequestParam(defaultValue = "false") boolean includeArchived) {
    return goals.list(includeArchived);
  }

  @PostMapping("/goals")
  @ResponseStatus(HttpStatus.CREATED)
  Goals.GoalDetail createGoal(@Valid @RequestBody CreateGoal req) {
    return goals.create(req.level(), req.title(), req.description(), req.parentId(), req.departmentId(), req.teamId(), req.periodStart(), req.periodEnd(), req.ownerId());
  }

  @GetMapping("/goals/{id}")
  Goals.GoalDetail goal(@PathVariable UUID id) {
    return goals.get(id);
  }

  @PatchMapping("/goals/{id}")
  Goals.GoalDetail updateGoal(@PathVariable UUID id, @Valid @RequestBody UpdateGoal req) {
    return goals.update(id, req.title(), req.description(), req.manualProgress(), Boolean.TRUE.equals(req.clearManual()), req.archived(),
        req.parentId(), Boolean.TRUE.equals(req.clearParent()),
        new Goals.Shape(req.level(), req.departmentId(), req.teamId(), req.ownerId(), req.periodStart(), Boolean.TRUE.equals(req.clearPeriodStart()),
            req.periodEnd(), Boolean.TRUE.equals(req.clearPeriodEnd())));
  }

  @DeleteMapping("/goals/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteGoal(@PathVariable UUID id) {
    goals.delete(id);
  }

  @GetMapping("/goals/{id}/activity")
  List<GoalActivity.GoalActivityEntry> goalActivity(@PathVariable UUID id, @RequestParam(defaultValue = "100") int limit) {
    return goalActivity.activity(id, limit);
  }

  @PostMapping("/goals/{id}/updates")
  @ResponseStatus(HttpStatus.CREATED)
  GoalActivity.GoalActivityEntry checkIn(@PathVariable UUID id, @Valid @RequestBody CheckInRequest req) {
    return goalActivity.checkIn(id, req.health(), req.body());
  }

  @PostMapping("/goals/{id}/key-results")
  @ResponseStatus(HttpStatus.CREATED)
  Goals.GoalDetail addKeyResult(@PathVariable UUID id, @Valid @RequestBody KeyResultRequest req) {
    return goals.addKeyResult(id, req.title(), new Goals.Measure(req.kind(), req.startValue(), req.targetValue(), req.currentValue(), req.unit(), false));
  }

  @PatchMapping("/key-results/{id}")
  Goals.GoalDetail updateKeyResult(@PathVariable UUID id, @Valid @RequestBody UpdateKeyResult req) {
    return goals.updateKeyResult(id, req.title(), req.manualProgress(), Boolean.TRUE.equals(req.clearManual()),
        new Goals.Measure(req.kind(), req.startValue(), req.targetValue(), req.currentValue(), req.unit(), Boolean.TRUE.equals(req.clearCurrent())));
  }

  @DeleteMapping("/key-results/{id}")
  Goals.GoalDetail deleteKeyResult(@PathVariable UUID id) {
    return goals.deleteKeyResult(id);
  }

  @PostMapping("/key-results/{id}/links")
  Goals.GoalDetail link(@PathVariable UUID id, @Valid @RequestBody KeyResultLinkRequest req) {
    return goals.link(id, req.type(), req.id());
  }

  @DeleteMapping("/key-results/{id}/links/{type}/{linkId}")
  Goals.GoalDetail unlink(@PathVariable UUID id, @PathVariable String type, @PathVariable UUID linkId) {
    return goals.unlink(id, type, linkId);
  }
}
