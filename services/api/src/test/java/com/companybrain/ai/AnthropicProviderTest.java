package com.companybrain.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class AnthropicProviderTest {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  record Seen(Map<String, String> headers, JsonNode body) {}

  private HttpServer server;
  private final List<Seen> seen = new CopyOnWriteArrayList<>();

  /** Starts a stand-in Messages API; {@code reply} gets the request body and returns [status, content type, body]. */
  private String serve(Function<JsonNode, Object[]> reply) throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/v1/messages", exchange -> {
      JsonNode body = JSON.readTree(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
      var headers = new java.util.HashMap<String, String>();
      for (String name : List.of("x-api-key", "anthropic-version", "anthropic-beta")) {
        String value = exchange.getRequestHeaders().getFirst(name);
        if (value != null) headers.put(name, value);
      }
      seen.add(new Seen(headers, body));
      Object[] answer = reply.apply(body);
      byte[] bytes = ((String) answer[2]).getBytes(StandardCharsets.UTF_8);
      exchange.getResponseHeaders().add("Content-Type", (String) answer[1]);
      exchange.sendResponseHeaders((int) answer[0], bytes.length);
      exchange.getResponseBody().write(bytes);
      exchange.close();
    });
    server.start();
    return "http://127.0.0.1:" + server.getAddress().getPort();
  }

  @AfterEach
  void stop() {
    if (server != null) server.stop(0);
  }

  private static Object[] json(int status, String body) {
    return new Object[] {status, "application/json", body};
  }

  private static AiRequest ask(String question) {
    return new AiRequest("chat", "test", "Be brief.", List.of(AiMessage.user(question)), List.of(), 1000, null);
  }

  @Test
  void sendsAMessagesRequestAndReadsTextAndUsage() throws IOException {
    String url = serve(body -> json(200, """
        {"id":"msg_1","model":"claude-sonnet-5-5","stop_reason":"end_turn",
         "content":[{"type":"thinking","thinking":"","signature":"sig"},{"type":"text","text":"Paris."}],
         "usage":{"input_tokens":12,"cache_read_input_tokens":3,"output_tokens":4}}"""));
    var provider = new AnthropicProvider(url, " key-1 ", Set.of());

    var answer = provider.complete("claude-sonnet-5-5", ask("Capital of France?"));

    assertThat(answer.text()).isEqualTo("Paris.");
    assertThat(answer.stopReason()).isEqualTo("end_turn");
    assertThat(answer.usage()).isEqualTo(new AiResponse.Usage(15, 4));
    // The thinking block is kept, unchanged, to send back on the next turn.
    assertThat(answer.message().content().getFirst()).isInstanceOf(AiMessage.ProviderBlock.class);

    var request = seen.getFirst();
    assertThat(request.headers()).containsEntry("x-api-key", "key-1").containsEntry("anthropic-version", "2026-10-21")
        .doesNotContainKey("anthropic-beta");
    assertThat(request.body().path("model").asString()).isEqualTo("claude-sonnet-5-5");
    assertThat(request.body().path("max_tokens").asInt()).isEqualTo(1000);
    assertThat(request.body().path("system").asString()).isEqualTo("Be brief.");
    assertThat(request.body().path("messages").get(0).path("content").get(0).path("text").asString()).isEqualTo("Capital of France?");
    assertThat(request.body().has("stream")).isFalse();
    assertThat(request.body().has("temperature")).isFalse();
  }

  @Test
  void sendsToolsAndReadsToolCallsAndSendsBackResultsAndProviderBlocks() throws IOException {
    String url = serve(body -> json(200, """
        {"model":"claude-sonnet-5-5","stop_reason":"tool_use",
         "content":[{"type":"tool_use","id":"tu_1","name":"search","input":{"query":"leave policy","limit":3}}],
         "usage":{"input_tokens":20,"output_tokens":8}}"""));
    var provider = new AnthropicProvider(url, "k", Set.of());
    var tool = new AiRequest.Tool("search", "Search the workspace", Map.of("type", "object", "properties", Map.of()));
    var history = List.of(
        AiMessage.user("What is our leave policy?"),
        new AiMessage(AiMessage.Role.ASSISTANT, List.of(
            new AiMessage.ProviderBlock("anthropic", "{\"type\":\"thinking\",\"thinking\":\"\",\"signature\":\"s1\"}"),
            new AiMessage.ProviderBlock("other-vendor", "{\"x\":1}"),
            new AiMessage.ToolCall("tu_0", "search", Map.of("query", "leave")))),
        new AiMessage(AiMessage.Role.USER, List.of(new AiMessage.ToolResult("tu_0", "No results", false))));

    var answer = provider.complete("claude-sonnet-5-5", new AiRequest("chat", "test", null, history, List.of(tool), 500, null));

    assertThat(answer.toolCalls()).singleElement().satisfies(call -> {
      assertThat(call.id()).isEqualTo("tu_1");
      assertThat(call.input()).containsEntry("query", "leave policy").containsEntry("limit", 3);
    });
    JsonNode sent = seen.getFirst().body();
    assertThat(sent.has("system")).isFalse();
    assertThat(sent.path("tools").get(0).path("input_schema").path("type").asString()).isEqualTo("object");
    JsonNode assistant = sent.path("messages").get(1).path("content");
    assertThat(assistant.size()).as("the other vendor's block is dropped").isEqualTo(2);
    assertThat(assistant.get(0).path("signature").asString()).isEqualTo("s1");
    assertThat(assistant.get(1).path("type").asString()).isEqualTo("tool_use");
    JsonNode result = sent.path("messages").get(2).path("content").get(0);
    assertThat(result.path("type").asString()).isEqualTo("tool_result");
    assertThat(result.path("tool_use_id").asString()).isEqualTo("tu_0");
  }

  @Test
  void asksForRefusalFallbackOnlyForTheModelsNamed() throws IOException {
    String url = serve(body -> json(200, "{\"content\":[],\"stop_reason\":\"end_turn\",\"usage\":{}}"));
    var provider = new AnthropicProvider(url, "k", Set.of("claude-sonnet-5-5"));

    provider.complete("claude-sonnet-5-5", ask("hi"));
    provider.complete("claude-haiku-5-5", ask("hi"));

    assertThat(seen.get(0).headers()).containsEntry("anthropic-beta", "server-side-fallback-2026-07-01");
    assertThat(seen.get(0).body().path("fallbacks").asString()).isEqualTo("default");
    assertThat(seen.get(1).headers()).doesNotContainKey("anthropic-beta");
    assertThat(seen.get(1).body().has("fallbacks")).isFalse();
  }

  @Test
  void streamsTextAsItArrivesAndRebuildsTheWholeAnswer() throws IOException {
    String events = String.join("\n",
        "event: message_start",
        "data: {\"type\":\"message_start\",\"message\":{\"model\":\"claude-sonnet-5-5\",\"usage\":{\"input_tokens\":30,\"output_tokens\":1}}}",
        "",
        "event: content_block_start",
        "data: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"thinking\",\"thinking\":\"\"}}",
        "",
        "data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"signature_delta\",\"signature\":\"sig\"}}",
        "",
        "event: ping",
        "data: {\"type\":\"ping\"}",
        "",
        "data: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}",
        "",
        "data: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"text_delta\",\"text\":\"Hello\"}}",
        "",
        "data: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"text_delta\",\"text\":\", world\"}}",
        "",
        "data: {\"type\":\"content_block_start\",\"index\":2,\"content_block\":{\"type\":\"tool_use\",\"id\":\"tu_9\",\"name\":\"search\",\"input\":{}}}",
        "",
        "data: {\"type\":\"content_block_delta\",\"index\":2,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"{\\\"query\\\":\"}}",
        "",
        "data: {\"type\":\"content_block_delta\",\"index\":2,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"\\\"holidays\\\"}\"}}",
        "",
        "data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"tool_use\"},\"usage\":{\"output_tokens\":17}}",
        "",
        "data: {\"type\":\"message_stop\"}",
        "");
    String url = serve(body -> new Object[] {200, "text/event-stream", events});
    var provider = new AnthropicProvider(url, "k", Set.of());
    var pieces = new ArrayList<String>();

    var answer = provider.stream("claude-sonnet-5-5", ask("Say hello"), pieces::add);

    assertThat(pieces).containsExactly("Hello", ", world");
    assertThat(answer.text()).isEqualTo("Hello, world");
    assertThat(answer.stopReason()).isEqualTo("tool_use");
    assertThat(answer.usage()).isEqualTo(new AiResponse.Usage(30, 17));
    assertThat(answer.toolCalls()).singleElement().satisfies(c -> assertThat(c.input()).containsEntry("query", "holidays"));
    var thinking = (AiMessage.ProviderBlock) answer.message().content().getFirst();
    assertThat(JSON.readTree(thinking.json()).path("signature").asString()).isEqualTo("sig");
    assertThat(seen.getFirst().body().path("stream").asBoolean()).isTrue();
  }

  @Test
  void anErrorEventMidStreamFailsAsRetryable() throws IOException {
    String events = String.join("\n",
        "data: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":5}}}",
        "",
        "event: error",
        "data: {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}",
        "");
    String url = serve(body -> new Object[] {200, "text/event-stream", events});
    var provider = new AnthropicProvider(url, "k", Set.of());

    assertThatThrownBy(() -> provider.stream("claude-sonnet-5-5", ask("hi"), t -> {}))
        .isInstanceOfSatisfying(AiProviderException.class, e -> {
          assertThat(e.retryable()).isTrue();
          assertThat(e.getMessage()).contains("Overloaded");
        });
  }

  @Test
  void aStreamThatStopsEarlyIsAFailure() throws IOException {
    String events = "data: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\n\n";
    String url = serve(body -> new Object[] {200, "text/event-stream", events});
    var provider = new AnthropicProvider(url, "k", Set.of());

    assertThatThrownBy(() -> provider.stream("claude-sonnet-5-5", ask("hi"), t -> {}))
        .isInstanceOf(AiProviderException.class).hasMessageContaining("ended before");
  }

  @Test
  void errorsCarryTheStatusAndAnthropicsMessageButNotTheRequestOrKey() throws IOException {
    String url = serve(body -> json(429, "{\"type\":\"error\",\"error\":{\"type\":\"rate_limit_error\",\"message\":\"Slow down\"}}"));
    var provider = new AnthropicProvider(url, "secret-key", Set.of());

    assertThatThrownBy(() -> provider.complete("claude-sonnet-5-5", ask("private question")))
        .isInstanceOfSatisfying(AiProviderException.class, e -> {
          assertThat(e.status()).isEqualTo(429);
          assertThat(e.retryable()).isTrue();
          assertThat(e.getMessage()).contains("429").contains("Slow down")
              .doesNotContain("secret-key").doesNotContain("private question");
        });
  }

  @Test
  void aBadRequestIsNotRetryable() throws IOException {
    String url = serve(body -> json(400, "{\"error\":{\"message\":\"max_tokens: too large\"}}"));
    var provider = new AnthropicProvider(url, "k", Set.of());

    assertThatThrownBy(() -> provider.complete("claude-sonnet-5-5", ask("hi")))
        .isInstanceOfSatisfying(AiProviderException.class, e -> assertThat(e.retryable()).isFalse());
  }

  @Test
  void anUnreachableServiceIsRetryable() {
    var provider = new AnthropicProvider("http://127.0.0.1:1", "k", Set.of());

    assertThatThrownBy(() -> provider.complete("claude-sonnet-5-5", ask("hi")))
        .isInstanceOfSatisfying(AiProviderException.class, e -> {
          assertThat(e.status()).isZero();
          assertThat(e.retryable()).isTrue();
        });
  }
}
