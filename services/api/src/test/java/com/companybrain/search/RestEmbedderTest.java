package com.companybrain.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.annotation.UserConfigurations;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class RestEmbedderTest {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  record Seen(String auth, JsonNode body) {}

  private HttpServer server;
  private final List<Seen> seen = new CopyOnWriteArrayList<>();

  /** Starts a stand-in embedding service; {@code reply} gets the request body and returns [status, body]. */
  private String serve(Function<JsonNode, Object[]> reply) throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/v1/embeddings", exchange -> {
      JsonNode body = JSON.readTree(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
      seen.add(new Seen(exchange.getRequestHeaders().getFirst("Authorization"), body));
      Object[] answer = reply.apply(body);
      byte[] bytes = ((String) answer[1]).getBytes(StandardCharsets.UTF_8);
      exchange.getResponseHeaders().add("Content-Type", "application/json");
      exchange.sendResponseHeaders((int) answer[0], bytes.length);
      exchange.getResponseBody().write(bytes);
      exchange.close();
    });
    server.start();
    return "http://127.0.0.1:" + server.getAddress().getPort() + "/v1/";
  }

  @AfterEach
  void stop() {
    if (server != null) server.stop(0);
  }

  /** Answers with one vector per input: [length of the text, 1], shuffled to test ordering by index. */
  private static Object[] vectorsFor(JsonNode body) {
    var items = new ArrayList<String>();
    for (int i = 0; i < body.get("input").size(); i++) {
      items.add("{\"index\":%d,\"embedding\":[%d,1]}".formatted(i, body.get("input").get(i).asString().length()));
    }
    java.util.Collections.reverse(items);
    return new Object[] {200, "{\"data\":[" + String.join(",", items) + "]}"};
  }

  @Test
  void voyageSendsKeyModelAndWhetherTheTextIsAQuestionOrADocument() throws Exception {
    var embedder = new RestEmbedder("voyage:voyage-3.5", serve(RestEmbedderTest::vectorsFor), "secret-key", "voyage-3.5", true, null, null);

    assertThat(embedder.model()).isEqualTo("voyage:voyage-3.5");
    assertThat(embedder.embed(List.of("abc", "hello"))).containsExactly(new float[] {3, 1}, new float[] {5, 1});
    assertThat(embedder.embedQuery("hi")).containsExactly(2, 1);

    assertThat(seen).hasSize(2);
    assertThat(seen.get(0).auth()).isEqualTo("Bearer secret-key");
    assertThat(seen.get(0).body().get("model").asString()).isEqualTo("voyage-3.5");
    assertThat(seen.get(0).body().get("input_type").asString()).isEqualTo("document");
    assertThat(seen.get(1).body().get("input_type").asString()).isEqualTo("query");
  }

  @Test
  void selfHostedNeedsNoKeyAndSendsNoInputType_andAppliesPrefixes() throws Exception {
    var embedder = new RestEmbedder("self-hosted:bge", serve(RestEmbedderTest::vectorsFor), null, "bge", false, "query: ", "passage: ");

    assertThat(embedder.embed(List.of("abc"))).containsExactly(new float[] {12, 1});
    assertThat(embedder.embedQuery("abc")).containsExactly(10, 1);

    assertThat(seen.get(0).auth()).isNull();
    assertThat(seen.get(0).body().has("input_type")).isFalse();
    assertThat(seen.get(0).body().get("input").get(0).asString()).isEqualTo("passage: abc");
    assertThat(seen.get(1).body().get("input").get(0).asString()).isEqualTo("query: abc");
  }

  @Test
  void splitsLargeBatchesAndCutsVeryLongText() throws Exception {
    var embedder = new RestEmbedder("m", serve(RestEmbedderTest::vectorsFor), null, "m", false, null, null);
    var texts = new ArrayList<String>();
    for (int i = 0; i < RestEmbedder.BATCH + 6; i++) texts.add(i == 0 ? "x".repeat(RestEmbedder.MAX_CHARS + 500) : "t");

    var vectors = embedder.embed(texts);

    assertThat(vectors).hasSize(texts.size());
    assertThat(vectors.getFirst()[0]).isEqualTo(RestEmbedder.MAX_CHARS);
    assertThat(seen).hasSize(2);
    assertThat(seen.get(0).body().get("input")).hasSize(RestEmbedder.BATCH);
    assertThat(seen.get(1).body().get("input")).hasSize(6);
  }

  @Test
  void reportsAFailureWithoutEchoingTheRequestOrTheKey() throws Exception {
    var embedder = new RestEmbedder("m", serve(b -> new Object[] {401, "{\"detail\":\"Invalid API key\"}"}), "secret-key", "m", true, null, null);

    assertThatThrownBy(() -> embedder.embed(List.of("private company text")))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("answered 401")
        .hasMessageContaining("Invalid API key")
        .hasMessageNotContaining("secret-key")
        .hasMessageNotContaining("private company text");
  }

  @Test
  void rejectsAnAnswerWithTheWrongNumberOfVectorsOrABrokenVector() throws Exception {
    var wrongCount = new RestEmbedder("m", serve(b -> new Object[] {200, "{\"data\":[]}"}), null, "m", false, null, null);
    assertThatThrownBy(() -> wrongCount.embed(List.of("a"))).hasMessageContaining("0 vectors for 1 texts");
    server.stop(0);

    var broken = new RestEmbedder("m", serve(b -> new Object[] {200, "{\"data\":[{\"index\":0,\"embedding\":\"nope\"}]}"}), null, "m", false, null, null);
    assertThatThrownBy(() -> broken.embed(List.of("a"))).hasMessageContaining("unreadable vector");
  }

  @Test
  void reportsAnUnreachableService() {
    var embedder = new RestEmbedder("m", "http://127.0.0.1:1/v1", null, "m", false, null, null);
    assertThatThrownBy(() -> embedder.embed(List.of("a"))).hasMessageContaining("could not be reached");
  }

  // --- provider selection -------------------------------------------------------------------

  private ApplicationContextRunner runner(String... properties) {
    return new ApplicationContextRunner()
        .withConfiguration(UserConfigurations.of(EmbeddingConfig.class))
        .withBean(EmbeddingPropertiesHolder.class)
        .withPropertyValues(properties);
  }

  @EnableConfigurationProperties(EmbeddingProperties.class)
  static class EmbeddingPropertiesHolder {}

  @Test
  void noProviderMeansNoEmbedder() {
    runner().run(ctx -> assertThat(ctx).doesNotHaveBean(TextEmbedder.class));
    runner("cb.embeddings.provider=none").run(ctx -> assertThat(ctx).doesNotHaveBean(TextEmbedder.class));
  }

  @Test
  void voyageNeedsAKeyAndUsesTheDefaultModel() {
    runner("cb.embeddings.provider=voyage").run(ctx -> assertThat(ctx).hasFailed());
    runner("cb.embeddings.provider=voyage", "cb.embeddings.voyage.api-key=k").run(ctx -> {
      assertThat(ctx).hasNotFailed();
      assertThat(ctx.getBean(TextEmbedder.class).model()).isEqualTo("voyage:voyage-3.5");
    });
  }

  @Test
  void selfHostedNeedsAUrlAndAModel() {
    runner("cb.embeddings.provider=self-hosted").run(ctx -> assertThat(ctx).hasFailed());
    runner("cb.embeddings.provider=self-hosted", "cb.embeddings.self-hosted.base-url=http://tei:80/v1", "cb.embeddings.self-hosted.model=BAAI/bge-m3")
        .run(ctx -> assertThat(ctx.getBean(TextEmbedder.class).model()).isEqualTo("self-hosted:BAAI/bge-m3"));
  }

  @Test
  void anUnknownProviderFailsLoudly() {
    runner("cb.embeddings.provider=banana").run(ctx -> assertThat(ctx).hasFailed());
  }
}
