package com.companybrain.ai;

import java.util.List;
import java.util.Map;

/**
 * One turn of a conversation with a model, in a shape every provider adapter can translate. A
 * turn holds blocks: text, a tool call the model made, the result of running that tool, or a block
 * only its own provider understands (such as Claude's thinking), which is passed back unchanged.
 */
public record AiMessage(Role role, List<Block> content) {
  public enum Role { USER, ASSISTANT }

  public AiMessage {
    content = List.copyOf(content);
  }

  public static AiMessage user(String text) {
    return new AiMessage(Role.USER, List.of(new Text(text)));
  }

  public static AiMessage assistant(String text) {
    return new AiMessage(Role.ASSISTANT, List.of(new Text(text)));
  }

  public sealed interface Block permits Text, ToolCall, ToolResult, ProviderBlock {}

  public record Text(String text) implements Block {}

  /** The model asks to run a tool. {@code input} is the parsed JSON arguments. */
  public record ToolCall(String id, String name, Map<String, Object> input) implements Block {
    public ToolCall {
      input = input == null ? Map.of() : Map.copyOf(input);
    }
  }

  /** What running a tool produced, sent back in a user turn. */
  public record ToolResult(String toolCallId, String content, boolean isError) implements Block {}

  /**
   * A block only {@code provider} understands, kept as its raw JSON so it can be sent back
   * unchanged on the next turn. Other providers drop it.
   */
  public record ProviderBlock(String provider, String json) implements Block {}
}
