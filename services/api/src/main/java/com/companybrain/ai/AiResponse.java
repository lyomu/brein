package com.companybrain.ai;

import java.util.List;

/**
 * What a model answered.
 *
 * @param provider the provider that answered ("anthropic")
 * @param model the model that answered
 * @param message the whole assistant turn, to append to the conversation for a follow-up
 * @param stopReason why the model stopped, in the provider's words ("end_turn", "tool_use",
 *     "max_tokens", "refusal")
 * @param usage tokens read and written
 */
public record AiResponse(String provider, String model, AiMessage message, String stopReason, Usage usage) {

  /** All text blocks of the answer, joined. */
  public String text() {
    var out = new StringBuilder();
    for (var block : message.content()) {
      if (block instanceof AiMessage.Text t) out.append(t.text());
    }
    return out.toString();
  }

  /** Tools the model asked to run, in order. */
  public List<AiMessage.ToolCall> toolCalls() {
    return message.content().stream()
        .filter(AiMessage.ToolCall.class::isInstance).map(AiMessage.ToolCall.class::cast).toList();
  }

  /** Whether the model declined to answer (a safety refusal). */
  public boolean refused() {
    return "refusal".equals(stopReason);
  }

  public record Usage(long inputTokens, long outputTokens) {
    public static final Usage NONE = new Usage(0, 0);
  }
}
