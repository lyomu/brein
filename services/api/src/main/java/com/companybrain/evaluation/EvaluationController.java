package com.companybrain.evaluation;

import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/ai/evals")
class EvaluationController {
  private final AiEvaluation evaluation;

  EvaluationController(AiEvaluation evaluation) {
    this.evaluation = evaluation;
  }

  record RunEvalRequest(@Nullable List<String> caseIds) {}

  @GetMapping
  AiEvaluation.EvalOverview overview() {
    return evaluation.overview();
  }

  @GetMapping("/{id}")
  AiEvaluation.EvalRun get(@PathVariable UUID id) {
    return evaluation.get(id);
  }

  @PostMapping("/run")
  AiEvaluation.EvalRun run(@RequestBody RunEvalRequest body) {
    return evaluation.run(body.caseIds());
  }
}
