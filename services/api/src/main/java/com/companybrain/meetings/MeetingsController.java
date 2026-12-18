package com.companybrain.meetings;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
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

@RestController
@RequestMapping("/api/v1/meetings")
class MeetingsController {
  private final Meetings meetings;
  private final Decisions decisions;

  MeetingsController(Meetings meetings, Decisions decisions) {
    this.meetings = meetings;
    this.decisions = decisions;
  }

  record CreateMeeting(@NotNull UUID eventId) {}

  record AgendaRequest(@NotBlank String title, @Nullable Integer minutes, @Nullable UUID ownerId) {}

  record AgendaPatch(@Nullable String title, @Nullable Boolean done) {}

  record ActionRequest(@NotBlank String title, @Nullable UUID assigneeId, @Nullable LocalDate dueDate) {}

  record MakeTask(@NotNull UUID projectId) {}

  record CreateDecision(@NotBlank String title, @Nullable String rationale, @Nullable String status, @Nullable LocalDate decidedOn,
      @Nullable UUID meetingId, @Nullable UUID supersedes, @Nullable List<UUID> taskIds) {}

  record UpdateDecision(@Nullable String title, @Nullable String rationale, @Nullable String status) {}

  record TaskLink(@NotNull UUID taskId) {}

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Meetings.MeetingDetail create(@Valid @RequestBody CreateMeeting req) {
    return meetings.create(req.eventId());
  }

  @GetMapping("/by-event/{eventId}")
  Meetings.MeetingDetail forEvent(@PathVariable UUID eventId) {
    return meetings.forEvent(eventId);
  }

  @GetMapping
  List<Meetings.MeetingRef> recent(@RequestParam Instant from, @RequestParam Instant to) {
    return meetings.recent(from, to);
  }

  @PostMapping("/{id}/agenda")
  @ResponseStatus(HttpStatus.CREATED)
  Meetings.MeetingDetail addAgenda(@PathVariable UUID id, @Valid @RequestBody AgendaRequest req) {
    return meetings.addAgenda(id, req.title(), req.minutes(), req.ownerId());
  }

  @PatchMapping("/agenda/{itemId}")
  Meetings.MeetingDetail updateAgenda(@PathVariable UUID itemId, @Valid @RequestBody AgendaPatch req) {
    return meetings.updateAgenda(itemId, req.title(), req.done());
  }

  @DeleteMapping("/agenda/{itemId}")
  Meetings.MeetingDetail deleteAgenda(@PathVariable UUID itemId) {
    return meetings.deleteAgenda(itemId);
  }

  @PostMapping("/{id}/notes")
  Meetings.MeetingDetail startNotes(@PathVariable UUID id) {
    return meetings.startNotes(id);
  }

  @PostMapping("/{id}/actions")
  @ResponseStatus(HttpStatus.CREATED)
  Meetings.MeetingDetail addAction(@PathVariable UUID id, @Valid @RequestBody ActionRequest req) {
    return meetings.addAction(id, req.title(), req.assigneeId(), req.dueDate());
  }

  @DeleteMapping("/actions/{actionId}")
  Meetings.MeetingDetail deleteAction(@PathVariable UUID actionId) {
    return meetings.deleteAction(actionId);
  }

  @PostMapping("/actions/{actionId}/task")
  Meetings.MeetingDetail makeTask(@PathVariable UUID actionId, @Valid @RequestBody MakeTask req) {
    return meetings.makeTask(actionId, req.projectId());
  }

  // ---- Decision register ----

  @GetMapping("/decisions")
  List<Decisions.Decision> decisions(@Nullable @RequestParam(required = false) String q, @Nullable @RequestParam(required = false) UUID meetingId) {
    return decisions.list(q, meetingId);
  }

  @PostMapping("/decisions")
  @ResponseStatus(HttpStatus.CREATED)
  Decisions.Decision createDecision(@Valid @RequestBody CreateDecision req) {
    return decisions.create(req.title(), req.rationale(), req.status(), req.decidedOn(), req.meetingId(), req.supersedes(), req.taskIds());
  }

  @GetMapping("/decisions/{id}")
  Decisions.Decision decision(@PathVariable UUID id) {
    return decisions.get(id);
  }

  @PatchMapping("/decisions/{id}")
  Decisions.Decision updateDecision(@PathVariable UUID id, @Valid @RequestBody UpdateDecision req) {
    return decisions.update(id, req.title(), req.rationale(), req.status());
  }

  @PostMapping("/decisions/{id}/tasks")
  Decisions.Decision addTask(@PathVariable UUID id, @Valid @RequestBody TaskLink req) {
    return decisions.addTask(id, req.taskId());
  }

  @DeleteMapping("/decisions/{id}/tasks/{taskId}")
  Decisions.Decision removeTask(@PathVariable UUID id, @PathVariable UUID taskId) {
    return decisions.removeTask(id, taskId);
  }
}
