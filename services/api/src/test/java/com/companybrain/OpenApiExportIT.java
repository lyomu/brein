package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes the API's OpenAPI document to packages/api-client/openapi.json, from which the web
 * app's typed client is generated (pnpm --filter @company-brain/api-client generate).
 */
class OpenApiExportIT extends IntegrationTest {
  @Test
  void exportsTheContract() throws Exception {
    var res = HttpClient.newHttpClient().send(
        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/v3/api-docs")).build(),
        HttpResponse.BodyHandlers.ofString());
    assertThat(res.statusCode()).isEqualTo(200);
    var json = JsonMapper.builder().build();
    var tree = json.readTree(res.body());
    assertThat(tree.path("paths").has("/api/v1/auth/me")).isTrue();
    // Strict enough to generate a useful client: required by default, nullable only where marked.
    var member = tree.path("components").path("schemas").path("Member");
    assertThat(member.path("required").toString()).contains("\"name\"", "\"kind\"").doesNotContain("\"jobTitle\"");
    assertThat(member.path("properties").path("jobTitle").path("type").toString()).contains("null");
    assertThat(member.path("properties").path("kind").path("enum").toString()).contains("member", "guest");
    assertThat(member.path("properties").path("jobTitle").has("x-cb-nullable")).isFalse();
    Path out = Path.of("..", "..", "packages", "api-client", "openapi.json").toAbsolutePath().normalize();
    if (Files.isDirectory(out.getParent())) {
      // Identical on every run and machine: no test-server URL, keys sorted, LF line endings.
      ((tools.jackson.databind.node.ObjectNode) tree).remove("servers");
      Object sorted = json.treeToValue(tree, Object.class);
      String pretty = json.writer().with(tools.jackson.databind.SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS)
          .withDefaultPrettyPrinter().writeValueAsString(sorted).replace("\r\n", "\n");
      Files.writeString(out, pretty + "\n");
    }
  }
}
