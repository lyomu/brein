package com.companybrain.orchestrator;

import java.util.List;

/**
 * A named way of asking a model to do one job.
 *
 * @param name unique id, used in the API
 * @param description what it is for, shown to people
 * @param capability routing key for the AI gateway ("chat", "summarise", "write")
 * @param feature name under which the usage is metered
 * @param system the instructions; the orchestrator adds the rule that tool results are data
 * @param tools names of the tools this skill may use (nothing else is offered to the model)
 * @param maxSteps most model calls in one run, including a repair attempt
 * @param validator checks the final answer; a problem triggers one repair attempt
 */
public record Skill(String name, String description, String capability, String feature, String system, List<String> tools, int maxSteps,
    Validator validator) {
  public Skill {
    tools = List.copyOf(tools);
    if (maxSteps < 1 || maxSteps > 8) throw new IllegalArgumentException("A skill runs between 1 and 8 steps.");
  }
}
