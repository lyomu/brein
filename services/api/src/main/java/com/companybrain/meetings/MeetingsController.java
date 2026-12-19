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
import org.springframework.web.bind.annotation.PutMapping;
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
  private final Transcripts transcripts;
  private final com.companybrain.ai.AiGateway gateway;

  private static final int MAX_AUDIO = 50 * 1024 * 1024;
  private final SpeechToText speech;
  private final com.companybrain.tenancy.FeatureFlags flags;

  MeetingsController(Meetings meetings, Decisions decisions, Transcripts transcripts, com.companybrain.ai.AiGateway gateway, SpeechToText speech, com.companybrain.tenancy.FeatureFlags flags) {
    this.flags = flags;
    this.speech = speech;
    this.meetings = meetings;
    this.decisions = decisions;
    this.transcripts = transcripts;
    this.gateway = gateway;
  }

  record ConsentRequest(boolean granted) {}

  record TranscriptRequest(@NotBlank String text) {}

  @GetMapping("/{id}/transcript")
  Transcripts.TranscriptState transcript(@PathVariable UUID id) {
    return transcripts.state(id);
  }

  @PutMapping("/{id}/transcript/consent")
  Transcripts.TranscriptState consent(@PathVariable UUID id, @RequestBody ConsentRequest req) {
    return transcripts.setConsent(id, req.granted());
  }

  @PostMapping("/{id}/transcript")
  @ResponseStatus(HttpStatus.CREATED)
  Transcripts.TranscriptState addTranscript(@PathVariable UUID id, @Valid @RequestBody TranscriptRequest req) {
    return transcripts.record(id, req.text());
  }

  /** Audio is transcribed by the configured speech-to-text service and then thrown away; only the text is kept. */
  @PostMapping(value = "/{id}/transcript/audio", consumes = org.springframework.http.MediaType.APPLICATION_OCTET_STREAM_VALUE)
  Transcripts.TranscriptState addAudio(@PathVariable UUID id, @org.springframework.web.bind.annotation.RequestParam String name,
      @org.springframework.web.bind.annotation.RequestParam(required = false) String type, @org.springframework.web.bind.annotation.RequestBody byte[] audio) {
    flags.require(com.companybrain.tenancy.FeatureFlags.MEETING_AUDIO);
    if (!speech.enabled()) throw com.companybrain.shared.ApiException.conflict("transcription_off", "Audio transcription is not set up for this installation.");
    if (audio == null || audio.length == 0) throw com.companybrain.shared.ApiException.badRequest("empty_file", "The recording is empty.");
    if (audio.length > MAX_AUDIO) throw com.companybrain.shared.ApiException.badRequest("file_too_large", "Recordings are up to 50 MB.");
    transcripts.prepareAudio(id);
    String text = speech.transcribe(name, type == null || type.isBlank() ? "application/octet-stream" : type, audio);
    return transcripts.recordFromAudio(id, text);
  }

  @DeleteMapping("/{id}/transcript")
  Transcripts.TranscriptState deleteTranscript(@PathVariable UUID id) {
    return transcripts.delete(id);
  }

  /** Access and consent are checked before the model is called; the model is called outside any transaction. */
  @PostMapping("/{id}/transcript/summary")
  Transcripts.TranscriptState summarise(@PathVariable UUID id) {
    var request = transcripts.prepareSummary(id);
    if (!gateway.availability().available()) {
      throw new com.companybrain.shared.ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai_not_configured", "AI is not set up for this workspace yet. Ask an admin to connect a model.");
    }
    var answer = gateway.complete(com.companybrain.ai.AiGateway.Caller.current(), request);
    if (answer.refused() || answer.text().isBlank()) {
      throw new com.companybrain.shared.ApiException(HttpStatus.BAD_GATEWAY, "ai_declined", "The model gave no result. Try again.");
    }
    return transcripts.saveSummary(id, answer.text());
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
