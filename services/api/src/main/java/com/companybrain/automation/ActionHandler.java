package com.companybrain.automation;

import java.util.Map;

/** An action other modules add to the workflow builder, such as creating a task. Runs as the person whose action fired the rule. */
public interface ActionHandler {
  /** The action's name as stored in a rule. */
  String type();

  /** Does the action and returns a line for the run history. Throw nothing for expected refusals: return the reason. */
  String run(Map<String, Object> config, Map<String, Object> payload);
}
