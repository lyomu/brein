package com.companybrain.insights;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/insights/briefings")
class BriefingsController {
  private final Briefings briefings;

  BriefingsController(Briefings briefings) {
    this.briefings = briefings;
  }

  record CreateBriefing(@Nullable @Schema(allowableValues = {"daily", "weekly"}) String period,
      @Nullable @Schema(allowableValues = {"company", "team", "project"}) String scopeKind, @Nullable UUID scopeId) {}

  record ShareBriefing(@Nullable List<UUID> memberIds, @Nullable UUID channelId) {}

  record BriefingScheduleRequest(@Schema(allowableValues = {"daily", "weekly"}) String period,
      @Nullable @Schema(allowableValues = {"company", "team", "project"}) String scopeKind, @Nullable UUID scopeId,
      @Nullable Integer weekday, @Nullable Integer atHour, @Nullable String timezone, @Nullable List<UUID> recipients, @Nullable UUID channelId,
      @Nullable Boolean paused) {
    Briefings.ScheduleFields fields() {
      return new Briefings.ScheduleFields(period == null ? "weekly" : period, scopeKind == null ? "company" : scopeKind, scopeId, weekday,
          atHour == null ? 8 : atHour, timezone == null || timezone.isBlank() ? "UTC" : timezone, recipients == null ? List.of() : recipients, channelId);
    }
  }

  @PostMapping
  Briefings.BriefingView create(@RequestBody CreateBriefing body) {
    return briefings.create(body.period() == null ? "weekly" : body.period(), body.scopeKind() == null ? "company" : body.scopeKind(), body.scopeId());
  }

  @GetMapping
  List<Briefings.BriefingView> mine() {
    return briefings.mine();
  }

  @GetMapping("/shared")
  List<Briefings.BriefingView> sharedBriefings() {
    return briefings.sharedWithMe();
  }

  @GetMapping("/{id}")
  Briefings.BriefingView get(@PathVariable UUID id) {
    return briefings.get(id);
  }

  @PostMapping("/{id}/share")
  Briefings.BriefingView share(@PathVariable UUID id, @RequestBody ShareBriefing body) {
    return briefings.share(id, body.memberIds() == null ? List.of() : body.memberIds(), body.channelId());
  }

  @DeleteMapping("/{id}/share/{memberId}")
  Briefings.BriefingView unshare(@PathVariable UUID id, @PathVariable UUID memberId) {
    return briefings.unshare(id, memberId);
  }

  @GetMapping("/schedules")
  List<Briefings.BriefingSchedule> schedules() {
    return briefings.schedules();
  }

  @PostMapping("/schedules")
  List<Briefings.BriefingSchedule> createSchedule(@RequestBody BriefingScheduleRequest body) {
    return briefings.createSchedule(body.fields());
  }

  @PutMapping("/schedules/{id}")
  List<Briefings.BriefingSchedule> updateSchedule(@PathVariable UUID id, @RequestBody BriefingScheduleRequest body) {
    return briefings.updateSchedule(id, body.fields(), Boolean.TRUE.equals(body.paused()));
  }

  @DeleteMapping("/schedules/{id}")
  List<Briefings.BriefingSchedule> deleteSchedule(@PathVariable UUID id) {
    return briefings.deleteSchedule(id);
  }
}
