package com.companybrain.search;

import java.util.List;

/**
 * Turns text into vectors for meaning-based search. {@link EmbeddingConfig} provides one when a
 * provider is configured (ADR 0014); with none, search uses full-text matching only.
 */
public interface TextEmbedder {
  /** Stable id of the model, stored with each vector so a model change re-embeds everything. */
  String model();

  /** One vector per text, in order. All vectors from one model have the same length. */
  List<float[]> embed(List<String> texts);

  /** One vector for a search question. Providers that embed questions and documents differently override this. */
  default float[] embedQuery(String text) {
    return embed(List.of(text)).getFirst();
  }
}
