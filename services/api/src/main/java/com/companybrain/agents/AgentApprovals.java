package com.companybrain.agents;

import com.companybrain.orchestrator.AiProposals;
import com.companybrain.orchestrator.AiTool;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * An agent's proposed changes (ADR 0029), now kept as AI proposals (ADR 0054): the person the run
 * acted for approves first, then the owner of the record it touches if that's someone else. People
 * who manage agents see every agent proposal and may withdraw one, but no longer approve one for
 * someone else. This keeps the agents screens' own view of a proposal.
 */
@Service
public class AgentApprovals {
  static final int MAX_PER_RUN = 5;

  /** A proposed change. */
  public record ApprovalView(UUID id, UUID agentId, String agentName, UUID runId, String tool, Map<String, Object> input, String summary,
      @Schema(allowableValues = {"pending", "approved", "rejected", "failed", "expired"}) String status, @Nullable String decidedByName,
      @Nullable OffsetDateTime decidedAt, @Nullable String comment, @Nullable String outcome, OffsetDateTime createdAt, OffsetDateTime expiresAt,
      boolean canDecide) {}

  private final JdbcClient jdbc;
  private final AiProposals proposals;
  private final JsonMapper json;

  AgentApprovals(JdbcClient jdbc, AiProposals proposals, JsonMapper json) {
    this.jdbc = jdbc;
    this.proposals = proposals;
    this.json = json;
  }

  /**
   * Called while a run is in progress, as the person it acts for. Stores the proposal, after checking
   * that person could make the change by hand. Returns what the model is told.
   */
  String propose(UUID agentId, String agentName, UUID runId, UUID actingId, UUID ownerId, AiTool tool, Map<String, Object> input) {
    int already = jdbc.sql("select count(*) from ai_proposals where run_id = ?").param(runId).query(Integer.class).single();
    if (already >= MAX_PER_RUN) return "Too many proposals in one run. Nothing more was proposed.";
    boolean same = jdbc.sql("""
            select count(*) from ai_proposals p join ai_proposal_steps s on s.proposal_id = p.id
            where p.run_id = ? and s.tool = ? and s.input = cast(? as jsonb)""").params(runId, tool.name(), json.writeValueAsString(input))
        .query(Integer.class).single() > 0;
    if (same) return "That was already proposed in this run.";
    var made = proposals.propose("agent", agentId, agentName, runId, null, List.of(new AiProposals.StepDraft(tool.name(), input)));
    return "Proposed for approval: " + made.summary() + ". It has not happened. A person has to approve it first.";
  }

  /** Agent proposals the signed-in person may see: ones from runs that acted for them, ones waiting for them, or all for managers. */
  public List<ApprovalView> list(boolean pendingOnly) {
    return proposals.list("agents", 100).stream().filter(p -> p.agentId() != null)
        .map(AgentApprovals::toView).filter(v -> !pendingOnly || v.status().equals("pending")).toList();
  }

  /** Approves or rejects the current version. The last approval runs it once, as the person the run acted for. */
  public ApprovalView decide(UUID id, boolean approve, @Nullable String comment) {
    var p = proposals.view(id).filter(v -> v.agentId() != null).orElseThrow(() -> ApiException.notFound("That proposal doesn't exist."));
    return toView(proposals.decide(id, approve, comment, p.version()));
  }

  private static ApprovalView toView(AiProposals.ProposalView p) {
    var step = p.steps().isEmpty() ? null : p.steps().getFirst();
    Map<String, Object> input = new java.util.LinkedHashMap<>();
    if (step != null) step.fields().forEach(f -> input.put(f.key(), f.value()));
    String status = switch (p.status()) {
      case "waiting" -> "pending";
      case "done", "running", "unknown" -> "approved";
      case "withdrawn" -> "rejected";
      default -> p.status();
    };
    var decided = p.approvals().stream().filter(a -> a.decision() != null).reduce((a, b) -> b).orElse(null);
    return new ApprovalView(p.id(), p.agentId(), p.agentName() == null ? "" : p.agentName(), p.runId(), step == null ? "" : step.tool(), input,
        p.summary(), status, decided == null ? null : decided.name(), decided == null ? null : decided.decidedAt(), decided == null ? null : decided.comment(),
        p.outcome(), p.createdAt(), p.expiresAt(), p.canDecide());
  }
}
