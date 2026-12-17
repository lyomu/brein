package com.companybrain.search;

import java.util.List;

/**
 * Turns text into vectors for meaning-based search. The AI gateway (ADR 0010) provides one when a
 * model is configured; with none, search uses full-text matching only.
 */
public interface TextEmbedder {
  /** Stable id of the model, stored with each vector so a model change re-embeds everything. */
  String model();

  /** One vector per text, in order. All vectors from one model have the same length. */
  List<float[]> embed(List<String> texts);
}
