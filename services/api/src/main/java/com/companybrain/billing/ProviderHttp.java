package com.companybrain.billing;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.stream.Collectors;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The HTTP calls and signature checks the provider adapters share. A provider's error body is never passed on: it could echo keys. */
final class ProviderHttp {
  static final JsonMapper JSON = JsonMapper.builder().build();
  private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  private ProviderHttp() {}

  /** A JSON call with a bearer key. {@code body} null sends nothing. */
  static JsonNode json(String method, String url, String key, @Nullable Object body) {
    var b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).header("Accept", "application/json");
    if (!key.isBlank()) b.header("Authorization", "Bearer " + key);
    if (body == null) b.method(method, HttpRequest.BodyPublishers.noBody());
    else b.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
    return send(b.build());
  }

  /** A form-encoded call, as Stripe takes them. Keys use Stripe's bracket notation, e.g. {@code line_items[0][quantity]}. */
  static JsonNode form(String method, String url, String key, Map<String, String> fields) {
    String form = fields.entrySet().stream()
        .map(e -> URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8) + "=" + URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8))
        .collect(Collectors.joining("&"));
    var b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).header("Accept", "application/json")
        .header("Authorization", "Bearer " + key);
    if (method.equals("GET")) b.GET();
    else b.header("Content-Type", "application/x-www-form-urlencoded").method(method, HttpRequest.BodyPublishers.ofString(form));
    return send(b.build());
  }

  private static JsonNode send(HttpRequest request) {
    try {
      HttpResponse<String> res = HTTP.send(request, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) {
        throw ApiException.conflict("billing_provider_error", "The payment provider turned that down (" + res.statusCode() + "). Try again, or ask your administrator.");
      }
      return res.body() == null || res.body().isBlank() ? JSON.createObjectNode() : JSON.readTree(res.body());
    } catch (IOException e) {
      throw unreachable();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw unreachable();
    }
  }

  private static ApiException unreachable() {
    return ApiException.conflict("billing_provider_unreachable", "The payment provider could not be reached. Try again in a moment.");
  }

  /** Hex HMAC of {@code payload}. */
  static String hmac(String algorithm, String secret, String payload) {
    try {
      Mac mac = Mac.getInstance(algorithm);
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), algorithm));
      return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
    } catch (java.security.GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  /** Compares in constant time. */
  static boolean same(String expected, @Nullable String given) {
    if (given == null || given.isBlank()) return false;
    return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), given.strip().toLowerCase().getBytes(StandardCharsets.UTF_8));
  }

  static ApiException badSignature() {
    return ApiException.forbidden("The signature does not match.");
  }

  /** Text, or null when the node is missing, null or blank. */
  static @Nullable String text(JsonNode n) {
    if (n == null || n.isMissingNode() || n.isNull()) return null;
    String s = n.asString("");
    return s.isBlank() ? null : s;
  }
}
