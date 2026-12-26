package com.companybrain.work;

import com.companybrain.calendar.Events;
import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/work/focus-plan")
class FocusPlanController {
  private final FocusPlan plans;

  FocusPlanController(FocusPlan plans) {
    this.plans = plans;
  }

  /** Working hours default to 09:00–17:00 in the person's time zone. */
  record FocusProposeRequest(@NotNull Instant from, @NotNull Instant to, @Nullable String timeZone, @Nullable Integer dayStartHour, @Nullable Integer dayEndHour) {}

  record FocusAcceptRequest(@NotNull List<FocusPlan.FocusPick> blocks) {}

  /** Proposes focus blocks for the caller's open tasks. Nothing is written. */
  @PostMapping
  FocusPlan.FocusProposal propose(@Valid @RequestBody FocusProposeRequest req) {
    return plans.propose(req.from(), req.to(), req.timeZone(), req.dayStartHour() == null ? 9 : req.dayStartHour(),
        req.dayEndHour() == null ? 17 : req.dayEndHour());
  }

  @PostMapping("/accept")
  @ResponseStatus(HttpStatus.CREATED)
  List<Events.EventDetail> accept(@Valid @RequestBody FocusAcceptRequest req) {
    return plans.accept(req.blocks() == null ? List.of() : req.blocks());
  }
}
