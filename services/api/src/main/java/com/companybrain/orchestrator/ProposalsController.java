package com.companybrain.orchestrator;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** AI proposals and their approval cards (ADR 0054). Anyone who may not see one gets "not found". */
@RestController
@RequestMapping("/api/v1/ai/proposals")
class ProposalsController {
  private final AiProposals proposals;

  ProposalsController(AiProposals proposals) {
    this.proposals = proposals;
  }

  /** @param version the version the person looked at; a changed proposal is refused, so they look again */
  record EditBody(int version, @NotNull @Size(max = AiProposals.MAX_STEPS) List<AiProposals.StepEdit> steps) {}

  /** {@code confirmOutside}: the approver checked the recipients and full text of a message to people outside the company. */
  record DecisionBody(boolean approve, @Nullable @Size(max = 500) String comment, @NotNull Integer version, @Nullable Boolean confirmOutside) {}

  /** @param list mine, reviews (waiting for you as an owner), agents, or open (everything waiting for you) */
  @GetMapping
  List<AiProposals.ProposalView> list(@RequestParam(defaultValue = "open") String list) {
    return proposals.list(list, 100);
  }

  @GetMapping("/{id}")
  AiProposals.ProposalView get(@PathVariable UUID id) {
    return proposals.view(id).orElseThrow(() -> ApiException.notFound("That proposal doesn't exist."));
  }

  @PutMapping("/{id}")
  AiProposals.ProposalView edit(@PathVariable UUID id, @Valid @RequestBody EditBody body) {
    return proposals.edit(id, body.version(), body.steps());
  }

  @PostMapping("/{id}/decision")
  AiProposals.ProposalView decide(@PathVariable UUID id, @Valid @RequestBody DecisionBody body) {
    return proposals.decide(id, body.approve(), body.comment(), body.version(), Boolean.TRUE.equals(body.confirmOutside()));
  }

  @PostMapping("/{id}/withdraw")
  AiProposals.ProposalView withdraw(@PathVariable UUID id) {
    return proposals.withdraw(id);
  }

  /** After a stop mid-run: finishes the steps that are safe to run again. */
  @PostMapping("/{id}/finish")
  AiProposals.ProposalView finish(@PathVariable UUID id) {
    return proposals.finish(id);
  }
}
