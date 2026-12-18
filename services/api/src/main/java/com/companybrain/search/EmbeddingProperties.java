package com.companybrain.search;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.lang.Nullable;

/**
 * Which service turns text into vectors for meaning-based search (ADR 0014). With no provider,
 * search is full-text only.
 *
 * @param provider {@code voyage}, {@code self-hosted}, or empty for none
 * @param voyage Voyage AI's hosted API
 * @param selfHosted any server with an OpenAI-style {@code /embeddings} route: Hugging Face Text
 *     Embeddings Inference, Ollama, vLLM, or OpenAI itself
 */
@ConfigurationProperties("cb.embeddings")
public record EmbeddingProperties(@Nullable String provider, Endpoint voyage, Endpoint selfHosted) {

  /**
   * @param baseUrl the API root, without {@code /embeddings}
   * @param apiKey sent as a bearer token; empty for servers that need none
   * @param model the model name the service knows it by
   * @param queryPrefix put before a search question (some models, such as E5, need "query: ")
   * @param documentPrefix put before indexed text (such as "passage: ")
   */
  public record Endpoint(
      @Nullable String baseUrl,
      @Nullable String apiKey,
      @Nullable String model,
      @Nullable String queryPrefix,
      @Nullable String documentPrefix) {}
}
