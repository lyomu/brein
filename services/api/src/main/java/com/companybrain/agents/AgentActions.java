package com.companybrain.agents;

import com.companybrain.automation.ActionHandler;
import com.companybrain.shared.ApiException;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * The workflow builder's "run_agent" action: queue a run of an agent when a rule fires. The run acts
 * for the agent's owner, not for whoever caused the event, and the event's data goes in as data
 * between tags, never as instructions.
 */
@Component
class AgentActions implements ActionHandler {
  private final AgentRunner runner;

  AgentActions(@org.springframework.context.annotation.Lazy AgentRunner runner) {
    this.runner = runner;
  }

  @Override
  public String type() {
    return "run_agent";
  }

  @Override
  public String run(Map<String, Object> config, Map<String, Object> payload) {
    UUID agent;
    try {
      agent = UUID.fromString(String.valueOf(config.get("agentId")));
    } catch (IllegalArgumentException e) {
      return "Refused: choose an agent";
    }
    String task = config.get("input") instanceof String s && !s.isBlank() ? s : "Something happened that you were set up to handle. Look into it.";
    String data;
    try {
      data = Agents.JSON.writeValueAsString(payload);
    } catch (RuntimeException e) {
      data = "{}";
    }
    try {
      runner.enqueue(agent, "workflow", task + "\n<event>\n" + data.replace("</event>", "") + "\n</event>");
      return "Queued a run of the agent";
    } catch (ApiException e) {
      return "Refused: " + e.getMessage();
    }
  }
}
