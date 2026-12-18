package com.companybrain.ai;

import java.util.function.Consumer;

/**
 * One model provider (Anthropic, an OpenAI-compatible server, ...). Adding a provider means a new
 * implementation and its settings; features never see which one answered.
 */
public interface AiProvider {
  /** Stable id used in settings and metering ("anthropic"). */
  String id();

  /** Sends the request and waits for the whole answer. */
  AiResponse complete(String model, AiRequest request);

  /**
   * Sends the request and hands each piece of answer text to {@code onText} as it arrives, then
   * returns the whole answer.
   */
  AiResponse stream(String model, AiRequest request, Consumer<String> onText);
}
