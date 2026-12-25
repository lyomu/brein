package com.companybrain.work;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Handing a task to an AI agent. The agents module provides it, so work does not depend on agents.
 * The agent's run acts for the person who handed it the task, never for anyone else, and every change
 * it wants waits for a person to approve.
 */
public interface TaskAgents {
  /** An agent the signed-in person may give tasks to. */
  record AssignableAgent(UUID id, String name, String role) {}

  /** How the work a task started is going. */
  record AgentWork(UUID runId, UUID agentId, String agentName,
      @Schema(allowableValues = {"queued", "running", "ok", "invalid", "failed", "stopped"}) String status,
      String result, @Nullable String problem, int proposalsWaiting, String actingName, OffsetDateTime createdAt,
      @Nullable OffsetDateTime finishedAt) {}

  /** Active agents the signed-in person can see. Empty when agents are turned off. */
  List<AssignableAgent> assignable();

  /** The agent's name, or a bad-request error when the signed-in person may not give it work. */
  String requireAssignable(UUID agentId);

  /** Queues a run that acts for the signed-in person. Joins the caller's transaction. Returns the run. */
  UUID start(UUID agentId, String input);

  /** The runs, newest first, as far as the signed-in person may see them. */
  List<AgentWork> work(List<UUID> runIds);
}
