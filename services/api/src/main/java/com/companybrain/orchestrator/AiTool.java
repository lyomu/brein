package com.companybrain.orchestrator;

import java.util.Map;

/**
 * Something a model may ask the system to do. A tool runs as the signed-in person, through the
 * same services and permission checks as the screens, so it can never reach more than they can.
 * Tools are read-only or draft-only until the approval checkpoints (p4-08) exist; a tool that
 * changes data is {@link Kind#CHANGE} and the orchestrator will not run it without an approval.
 */
public interface AiTool {
  enum Kind { READ, DRAFT, CHANGE }

  String name();

  String description();

  Kind kind();

  /** JSON Schema for the arguments: an object with "properties" and optional "required". */
  Map<String, Object> inputSchema();

  /** Runs the tool for the signed-in person and returns text for the model. Must apply permission checks. */
  String run(Map<String, Object> input);
}
