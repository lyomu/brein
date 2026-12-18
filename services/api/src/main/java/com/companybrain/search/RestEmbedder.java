package com.companybrain.search;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.lang.Nullable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * An embedder for any service that speaks the OpenAI-style {@code POST /embeddings} request:
 * Voyage AI, OpenAI, and self-hosted servers such as Text Embeddings Inference, Ollama and vLLM. A
 * different provider is another instance with a different URL, not new code.
 */
final class RestEmbedder implements TextEmbedder {
  /** Most texts in one request; the services all accept at least this many. */
  static final int BATCH = 64;

  /** Longest text sent, in characters; longer text is cut so one big page can't fail a batch. */
  static final int MAX_CHARS = 12_000;

  private static final JsonMapper JSON = JsonMapper.builder().build();

  private final String id;
  private final URI endpoint;
  private final String apiKey;
  private final String remoteModel;
  private final boolean sendsInputType;
  private final String queryPrefix;
  private final String documentPrefix;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

  /**
   * @param id stored with every vector, so changing provider or model re-embeds everything
   * @param sendsInputType whether to tell the service if a text is a question or a document (Voyage
   *     embeds each differently for better matches)
   */
  RestEmbedder(String id, String baseUrl, @Nullable String apiKey, String remoteModel, boolean sendsInputType,
      @Nullable String queryPrefix, @Nullable String documentPrefix) {
    this.id = id;
    this.endpoint = URI.create(baseUrl.replaceAll("/+$", "") + "/embeddings");
    this.apiKey = apiKey == null ? "" : apiKey.strip();
    this.remoteModel = remoteModel;
    this.sendsInputType = sendsInputType;
    this.queryPrefix = queryPrefix == null ? "" : queryPrefix;
    this.documentPrefix = documentPrefix == null ? "" : documentPrefix;
  }

  @Override
  public String model() {
    return id;
  }

  @Override
  public List<float[]> embed(List<String> texts) {
    return embedAll(texts, "document", documentPrefix);
  }

  @Override
  public float[] embedQuery(String text) {
    return embedAll(List.of(text), "query", queryPrefix).getFirst();
  }

  private List<float[]> embedAll(List<String> texts, String inputType, String prefix) {
    var out = new ArrayList<float[]>(texts.size());
    for (int from = 0; from < texts.size(); from += BATCH) {
      var batch = texts.subList(from, Math.min(from + BATCH, texts.size())).stream().map(t -> cut(prefix + t)).toList();
      out.addAll(request(batch, inputType));
    }
    return out;
  }

  private static String cut(String text) {
    return text.length() <= MAX_CHARS ? text : text.substring(0, MAX_CHARS);
  }

  private List<float[]> request(List<String> batch, String inputType) {
    var body = new java.util.LinkedHashMap<String, Object>();
    body.put("model", remoteModel);
    body.put("input", batch);
    if (sendsInputType) body.put("input_type", inputType);
    try {
      var builder = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(60))
          .header("Content-Type", "application/json").header("Accept", "application/json");
      if (!apiKey.isEmpty()) builder.header("Authorization", "Bearer " + apiKey);
      var response = http.send(
          builder.POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body), StandardCharsets.UTF_8)).build(),
          HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
      if (response.statusCode() / 100 != 2) {
        // The body can echo the request, so only the status and the service's own message go to the log.
        throw new IllegalStateException("Embedding service " + endpoint.getHost() + " answered " + response.statusCode()
            + message(response.body()));
      }
      return vectors(JSON.readTree(response.body()), batch.size());
    } catch (IOException e) {
      throw new IllegalStateException("Embedding service " + endpoint.getHost() + " could not be reached: " + e.getMessage(), e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("Embedding request was interrupted", e);
    }
  }

  /** Reads {@code data[].embedding}, put back in request order by {@code index} when given. */
  private static List<float[]> vectors(JsonNode root, int expected) {
    JsonNode data = root.path("data");
    if (!data.isArray() || data.size() != expected) {
      throw new IllegalStateException("Embedding service returned " + (data.isArray() ? data.size() : 0) + " vectors for " + expected + " texts");
    }
    var ordered = new float[expected][];
    for (int i = 0; i < expected; i++) {
      JsonNode item = data.get(i);
      int at = item.has("index") ? item.get("index").asInt(i) : i;
      JsonNode values = item.path("embedding");
      if (at < 0 || at >= expected || ordered[at] != null || !values.isArray() || values.isEmpty()) {
        throw new IllegalStateException("Embedding service returned an unreadable vector");
      }
      var vector = new float[values.size()];
      for (int j = 0; j < vector.length; j++) vector[j] = (float) values.get(j).asDouble();
      ordered[at] = vector;
    }
    return List.of(ordered);
  }

  private static String message(String body) {
    try {
      JsonNode root = JSON.readTree(body);
      JsonNode text = root.path("detail").isTextual() ? root.path("detail") : root.path("error").path("message");
      return text.isTextual() ? ": " + text.asString() : "";
    } catch (RuntimeException e) {
      return "";
    }
  }
}
