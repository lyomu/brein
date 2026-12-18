package com.companybrain.ai;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.lang.Nullable;

/**
 * What a feature asks of the gateway.
 *
 * @param capability what kind of work this is ("chat", "summarise", "write"); settings route each
 *     capability to a provider and model
 * @param feature which product feature is asking ("assistant", "wiki.proofread"), for metering
 * @param system instructions for the model, or null
 * @param messages the conversation so far, ending with a user turn
 * @param tools tools the model may call; empty for none
 * @param maxTokens the most the model may write; 0 means the configured default
 * @param agentId the AI agent acting for the signed-in person, if any, for metering
 */
public record AiRequest(
    String capability,
    String feature,
    @Nullable String system,
    List<AiMessage> messages,
    List<Tool> tools,
    int maxTokens,
    @Nullable UUID agentId) {

  public AiRequest {
    messages = List.copyOf(messages);
    tools = tools == null ? List.of() : List.copyOf(tools);
  }

  /** A single question with optional instructions and no tools. */
  public static AiRequest of(String capability, String feature, @Nullable String system, String question) {
    return new AiRequest(capability, feature, system, List.of(AiMessage.user(question)), List.of(), 0, null);
  }

  /**
   * A tool the model may call.
   *
   * @param inputSchema a JSON Schema object for the tool's arguments
   */
  public record Tool(String name, String description, Map<String, Object> inputSchema) {}
}
