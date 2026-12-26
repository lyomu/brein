package com.companybrain.integrations;

import com.companybrain.shared.Nullable;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.stream.Collectors;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Calls to outside services: short timeouts, JSON in and out, and an error that never carries a response body or a token. */
final class Http {
  static final JsonMapper JSON = JsonMapper.builder().build();
  private static final HttpClient CLIENT = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();

  /** A failed call. The message is safe to show and to store. */
  static final class Failure extends RuntimeException {
    final int status;

    Failure(int status, String message) {
      super(message);
      this.status = status;
    }
  }

  private Http() {}

  static String enc(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8);
  }

  static String form(Map<String, String> fields) {
    return fields.entrySet().stream().map(e -> enc(e.getKey()) + "=" + enc(e.getValue())).collect(Collectors.joining("&"));
  }

  static JsonNode get(String url, @Nullable String bearer, Map<String, String> headers) {
    return send("GET", url, bearer, headers, null, null);
  }

  static JsonNode postJson(String url, @Nullable String bearer, Object body) {
    return send("POST", url, bearer, Map.of(), "application/json", json(body));
  }

  static JsonNode patchJson(String url, @Nullable String bearer, Object body) {
    return send("PATCH", url, bearer, Map.of(), "application/json", json(body));
  }

  static JsonNode postForm(String url, Map<String, String> fields) {
    return postForm(url, fields, Map.of());
  }

  static JsonNode postForm(String url, Map<String, String> fields, Map<String, String> headers) {
    return send("POST", url, null, headers, "application/x-www-form-urlencoded", form(fields));
  }

  /** A POST with no body at all (some APIs, such as Dropbox, reject an empty JSON object for "no arguments"). */
  static JsonNode postEmpty(String url, @Nullable String bearer) {
    return send("POST", url, bearer, Map.of(), null, null);
  }

  static void delete(String url, @Nullable String bearer) {
    send("DELETE", url, bearer, Map.of(), null, null);
  }

  /** A DELETE that carries a JSON body (GitHub's grant revocation). */
  static void deleteJson(String url, Map<String, String> headers, Object body) {
    send("DELETE", url, null, headers, "application/json", json(body));
  }

  private static String json(Object body) {
    return JSON.writeValueAsString(body);
  }

  private static JsonNode send(String method, String url, @Nullable String bearer, Map<String, String> headers, @Nullable String type, @Nullable String body) {
    try {
      var b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10)).header("Accept", "application/json");
      if (bearer != null) b.header("Authorization", "Bearer " + bearer);
      headers.forEach(b::header);
      if (type != null) b.header("Content-Type", type);
      b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
      var res = CLIENT.send(b.build(), HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) throw new Failure(res.statusCode(), "The service answered " + res.statusCode() + ".");
      String text = res.body();
      return text == null || text.isBlank() ? JSON.createObjectNode() : JSON.readTree(text);
    } catch (IOException e) {
      throw new Failure(0, "The service could not be reached.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new Failure(0, "The call was interrupted.");
    } catch (IllegalArgumentException e) {
      throw new Failure(0, "The service address is not valid.");
    } catch (tools.jackson.core.JacksonException e) {
      throw new Failure(0, "The service sent something unreadable.");
    }
  }
}
