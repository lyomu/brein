package com.companybrain.agents;

import com.companybrain.shared.Nullable;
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
@RequestMapping("/api/v1/agents")
class AgentController {
  private final Agents agents;
  private final AgentRunner runner;
  private final AgentApprovals approvals;

  AgentController(Agents agents, AgentRunner runner, AgentApprovals approvals) {
    this.agents = agents;
    this.runner = runner;
    this.approvals = approvals;
  }

  record RunAgentRequest(@Nullable String input) {}

  record DecideProposal(boolean approve, @Nullable String comment) {}

  @GetMapping
  List<Agents.AgentView> list() {
    return agents.list();
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Agents.AgentView create(@RequestBody Agents.AgentSettings body) {
    return agents.create(body);
  }

  @GetMapping("/{id}")
  Agents.AgentView get(@PathVariable UUID id) {
    return agents.get(id);
  }

  @PatchMapping("/{id}")
  Agents.AgentView update(@PathVariable UUID id, @RequestBody Agents.AgentSettings body) {
    return agents.update(id, body);
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    agents.delete(id);
  }

  @GetMapping("/{id}/stats")
  Agents.AgentStats stats(@PathVariable UUID id) {
    return agents.stats(id);
  }

  @PostMapping("/{id}/run")
  AgentRunner.AgentRunView run(@PathVariable UUID id, @RequestBody RunAgentRequest body) {
    return runner.runManual(id, body.input());
  }

  @GetMapping("/{id}/runs")
  List<AgentRunner.AgentRunView> runs(@PathVariable UUID id) {
    return runner.runs(id);
  }

  @GetMapping("/runs/{runId}")
  AgentRunner.AgentRunView oneRun(@PathVariable UUID runId) {
    return runner.run(runId);
  }

  @GetMapping("/approvals")
  List<AgentApprovals.ApprovalView> proposals(@RequestParam(defaultValue = "false") boolean pending) {
    return approvals.list(pending);
  }

  @PostMapping("/approvals/{id}/decision")
  AgentApprovals.ApprovalView decide(@PathVariable UUID id, @RequestBody DecideProposal body) {
    return approvals.decide(id, body.approve(), body.comment());
  }
}
