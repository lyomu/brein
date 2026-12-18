package com.companybrain.ai;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Claude, through Anthropic's Messages API ({@code POST /v1/messages}), over plain HTTP so it can be
 * tested against a stand-in server and adds no dependency. Thinking and other Claude-only blocks
 * come back as {@link AiMessage.ProviderBlock}s and are sent back unchanged, as the API requires
 * in tool-use conversations.
 */
final class AnthropicProvider implements AiProvider {
  static final String ID = "anthropic";
  static final String DEFAULT_URL = "https://api.anthropic.com";
  static final String API_VERSION = "2026-10-21";
  static final String FALLBACK_BETA = "server-side-fallback-2026-07-01";

  private static final JsonMapper JSON = JsonMapper.builder().build();

  private final URI endpoint;
  private final String apiKey;
  private final Set<String> refusalFallbackModels;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

  /**
   * @param refusalFallbackModels models for which a safety refusal is retried by Anthropic on a
   *     fallback model inside the same call ({@code fallbacks: "default"})
   */
  AnthropicProvider(String baseUrl, String apiKey, Set<String> refusalFallbackModels) {
    this.endpoint = URI.create(baseUrl.replaceAll("/+$", "") + "/v1/messages");
    this.apiKey = apiKey.strip();
    this.refusalFallbackModels = Set.copyOf(refusalFallbackModels);
  }

  @Override
  public String id() {
    return ID;
  }

  @Override
  public AiResponse complete(String model, AiRequest request) {
    var response = send(model, request, false, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    if (response.statusCode() / 100 != 2) throw failure(response.statusCode(), response.body());
    try {
      return read(model, JSON.readTree(response.body()));
    } catch (JacksonException e) {
      throw new AiProviderException(0, "Anthropic returned an unreadable answer", false, e);
    }
  }

  @Override
  public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
    var response = send(model, request, true, HttpResponse.BodyHandlers.ofLines());
    try (Stream<String> lines = response.body()) {
      if (response.statusCode() / 100 != 2) {
        throw failure(response.statusCode(), lines.collect(Collectors.joining("\n")));
      }
      var reader = new StreamReader(model, onText);
      lines.forEach(reader::line);
      return reader.finish();
    } catch (java.io.UncheckedIOException e) {
      throw new AiProviderException(0, "Anthropic stream was cut off: " + e.getMessage(), true, e);
    }
  }

  // --- Request ---

  private <T> HttpResponse<T> send(String model, AiRequest request, boolean stream, HttpResponse.BodyHandler<T> handler) {
    var builder = HttpRequest.newBuilder(endpoint)
        .timeout(stream ? Duration.ofMinutes(2) : Duration.ofMinutes(10))
        .header("Content-Type", "application/json")
        .header("x-api-key", apiKey)
        .header("anthropic-version", API_VERSION);
    if (refusalFallbackModels.contains(model)) builder.header("anthropic-beta", FALLBACK_BETA);
    try {
      String body = JSON.writeValueAsString(body(model, request, stream));
      return http.send(builder.POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)).build(), handler);
    } catch (IOException e) {
      throw new AiProviderException(0, "Anthropic could not be reached: " + e.getMessage(), true, e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new AiProviderException(0, "Anthropic request was interrupted", false, e);
    }
  }

  ObjectNode body(String model, AiRequest request, boolean stream) {
    ObjectNode body = JSON.createObjectNode();
    body.put("model", model);
    body.put("max_tokens", request.maxTokens());
    if (request.system() != null && !request.system().isBlank()) body.put("system", request.system());
    ArrayNode messages = body.putArray("messages");
    for (var message : request.messages()) {
      ArrayNode content = JSON.createArrayNode();
      for (var block : message.content()) {
        JsonNode node = block(block);
        if (node != null) content.add(node);
      }
      if (content.isEmpty()) continue;
      ObjectNode m = messages.addObject();
      m.put("role", message.role() == AiMessage.Role.USER ? "user" : "assistant");
      m.set("content", content);
    }
    if (!request.tools().isEmpty()) {
      ArrayNode tools = body.putArray("tools");
      for (var tool : request.tools()) {
        ObjectNode t = tools.addObject();
        t.put("name", tool.name());
        t.put("description", tool.description());
        t.set("input_schema", JSON.valueToTree(tool.inputSchema()));
      }
    }
    if (refusalFallbackModels.contains(model)) body.put("fallbacks", "default");
    if (stream) body.put("stream", true);
    return body;
  }

  private static JsonNode block(AiMessage.Block block) {
    return switch (block) {
      case AiMessage.Text t -> JSON.createObjectNode().put("type", "text").put("text", t.text());
      case AiMessage.ToolCall c -> {
        ObjectNode n = JSON.createObjectNode().put("type", "tool_use").put("id", c.id()).put("name", c.name());
        n.set("input", JSON.valueToTree(c.input()));
        yield n;
      }
      case AiMessage.ToolResult r -> JSON.createObjectNode().put("type", "tool_result")
          .put("tool_use_id", r.toolCallId()).put("content", r.content()).put("is_error", r.isError());
      // Another provider's private blocks mean nothing to Claude.
      case AiMessage.ProviderBlock p -> ID.equals(p.provider()) ? JSON.readTree(p.json()) : null;
    };
  }

  // --- Response ---

  private static AiResponse read(String requestedModel, JsonNode root) {
    var blocks = new ArrayList<AiMessage.Block>();
    for (JsonNode block : root.path("content")) blocks.add(toBlock(block));
    String model = root.path("model").isString() ? root.path("model").asString() : requestedModel;
    return new AiResponse(ID, model, new AiMessage(AiMessage.Role.ASSISTANT, blocks),
        root.path("stop_reason").asString(""), usage(root.path("usage"), AiResponse.Usage.NONE));
  }

  private static AiMessage.Block toBlock(JsonNode block) {
    return switch (block.path("type").asString("")) {
      case "text" -> new AiMessage.Text(block.path("text").asString(""));
      case "tool_use" -> new AiMessage.ToolCall(block.path("id").asString(), block.path("name").asString(), toMap(block.path("input")));
      default -> new AiMessage.ProviderBlock(ID, block.toString());
    };
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> toMap(JsonNode node) {
    return node.isObject() ? JSON.treeToValue(node, Map.class) : Map.of();
  }

  /** Input counts every token read, cached or not, so totals match what was sent. */
  private static AiResponse.Usage usage(JsonNode usage, AiResponse.Usage fallback) {
    if (usage.isMissingNode() || usage.isNull()) return fallback;
    long input = usage.path("input_tokens").asLong(0) + usage.path("cache_creation_input_tokens").asLong(0)
        + usage.path("cache_read_input_tokens").asLong(0);
    long output = usage.path("output_tokens").asLong(0);
    return new AiResponse.Usage(input > 0 ? input : fallback.inputTokens(), output > 0 ? output : fallback.outputTokens());
  }

  private static AiProviderException failure(int status, String body) {
    // The body can echo the request, so only the status and Anthropic's own message are kept.
    String message = "";
    try {
      JsonNode text = JSON.readTree(body).path("error").path("message");
      if (text.isString()) message = ": " + text.asString();
    } catch (RuntimeException ignored) {
      // Not JSON: keep the status only.
    }
    return new AiProviderException(status, "Anthropic answered " + status + message, AiProviderException.retryableStatus(status));
  }

  /** Rebuilds the answer from the server-sent events of a streamed reply. */
  private static final class StreamReader {
    private final Consumer<String> onText;
    private final TreeMap<Integer, Partial> blocks = new TreeMap<>();
    private String model;
    private String stopReason = "";
    private AiResponse.Usage usage = AiResponse.Usage.NONE;
    private boolean finished;

    StreamReader(String model, Consumer<String> onText) {
      this.model = model;
      this.onText = onText;
    }

    void line(String line) {
      if (!line.startsWith("data:")) return; // event names, comments and blank separators
      JsonNode event = JSON.readTree(line.substring(5).strip());
      switch (event.path("type").asString("")) {
        case "message_start" -> {
          JsonNode message = event.path("message");
          if (message.path("model").isString()) model = message.path("model").asString();
          usage = usage(message.path("usage"), usage);
        }
        case "content_block_start" -> blocks.put(event.path("index").asInt(), new Partial((ObjectNode) event.path("content_block")));
        case "content_block_delta" -> {
          Partial block = blocks.get(event.path("index").asInt());
          if (block == null) return;
          JsonNode delta = event.path("delta");
          switch (delta.path("type").asString("")) {
            case "text_delta" -> {
              String text = delta.path("text").asString("");
              block.text.append(text);
              if (!text.isEmpty()) onText.accept(text);
            }
            case "input_json_delta" -> block.json.append(delta.path("partial_json").asString(""));
            case "thinking_delta" -> block.thinking.append(delta.path("thinking").asString(""));
            case "signature_delta" -> block.signature = delta.path("signature").asString("");
            default -> { /* a delta kind added later: the start block is kept as sent */ }
          }
        }
        case "message_delta" -> {
          stopReason = event.path("delta").path("stop_reason").asString(stopReason);
          usage = usage(event.path("usage"), usage);
        }
        case "message_stop" -> finished = true;
        case "error" -> {
          JsonNode error = event.path("error");
          String type = error.path("type").asString("");
          boolean retryable = Set.of("overloaded_error", "api_error", "rate_limit_error").contains(type);
          throw new AiProviderException(type.equals("overloaded_error") ? 529 : 0,
              "Anthropic stream failed: " + error.path("message").asString(type), retryable);
        }
        default -> { /* ping and later event kinds */ }
      }
    }

    AiResponse finish() {
      if (!finished) throw new AiProviderException(0, "Anthropic stream ended before the answer was complete", true);
      var content = new ArrayList<AiMessage.Block>();
      for (Partial block : blocks.values()) content.add(block.build());
      return new AiResponse(ID, model, new AiMessage(AiMessage.Role.ASSISTANT, content), stopReason, usage);
    }
  }

  /** One content block being streamed. */
  private static final class Partial {
    final ObjectNode start;
    final StringBuilder text = new StringBuilder();
    final StringBuilder json = new StringBuilder();
    final StringBuilder thinking = new StringBuilder();
    String signature;

    Partial(ObjectNode start) {
      this.start = start;
    }

    AiMessage.Block build() {
      String type = start.path("type").asString("");
      switch (type) {
        case "text" -> {
          return new AiMessage.Text(start.path("text").asString("") + text);
        }
        case "tool_use" -> {
          JsonNode input = json.isEmpty() ? start.path("input") : parse(json.toString());
          return new AiMessage.ToolCall(start.path("id").asString(), start.path("name").asString(), toMap(input));
        }
        case "thinking" -> {
          ObjectNode block = start.deepCopy();
          block.put("thinking", start.path("thinking").asString("") + thinking);
          if (signature != null) block.put("signature", signature);
          return new AiMessage.ProviderBlock(ID, block.toString());
        }
        default -> {
          return new AiMessage.ProviderBlock(ID, start.toString());
        }
      }
    }

    private static JsonNode parse(String json) {
      try {
        return JSON.readTree(json);
      } catch (JacksonException e) {
        throw new AiProviderException(0, "Anthropic sent tool arguments that are not valid JSON", false, e);
      }
    }
  }
}
