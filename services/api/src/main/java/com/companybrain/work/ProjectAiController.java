package com.companybrain.work;

import com.companybrain.ai.AiGateway;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The AI project manager's endpoints. Read-only: they return a draft or a proposed plan. The model is
 * called with no database transaction open; the person's access to the project is checked first.
 */
@RestController
@RequestMapping("/api/v1/work/projects/{id}/ai")
class ProjectAiController {
  private final ProjectAi ai;
  private final AiGateway gateway;

  ProjectAiController(ProjectAi ai, AiGateway gateway) {
    this.ai = ai;
    this.gateway = gateway;
  }

  record DraftRequest(@NotBlank @Schema(allowableValues = {"summary", "status", "standup"}) String kind) {}

  record DraftResult(String text) {}

  record PlanRequest(@NotBlank String brief) {}

  @PostMapping("/draft")
  DraftResult draft(@PathVariable UUID id, @RequestBody DraftRequest req) {
    var request = ai.prepareDraft(id, req.kind());
    String text = ask(request).strip();
    if (text.isEmpty()) throw new ApiException(HttpStatus.BAD_GATEWAY, "ai_declined", "The model gave no result. Try again.");
    return new DraftResult(text);
  }

  @PostMapping("/plan")
  ProjectAi.Plan plan(@PathVariable UUID id, @RequestBody PlanRequest req) {
    var request = ai.preparePlan(id, req.brief());
    return ai.parsePlan(ask(request));
  }

  private String ask(com.companybrain.ai.AiRequest request) {
    if (!gateway.availability().available()) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai_not_configured", "AI is not set up for this workspace yet. Ask an admin to connect a model.");
    }
    var answer = gateway.complete(AiGateway.Caller.current(), request);
    if (answer.refused()) {
      throw new ApiException(HttpStatus.BAD_GATEWAY, "ai_declined", "The model declined this request.");
    }
    return answer.text();
  }
}
