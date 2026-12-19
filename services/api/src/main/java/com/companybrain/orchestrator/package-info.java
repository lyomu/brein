/**
 * The AI orchestrator, tool registry and skills registry (ADR 0028). A skill is a named, reviewed
 * way of asking a model to do one job with a fixed set of read-only tools. The orchestrator runs it:
 * the model picks tools, each tool runs as the signed-in person, and the answer is checked before
 * it is returned.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Orchestrator")
package com.companybrain.orchestrator;
