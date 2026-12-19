package com.companybrain.billing;

import com.companybrain.shared.ApiException;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A small REST contract: POST /customers, POST /subscriptions, DELETE /subscriptions/{id}, bearer key.
 * A real provider (Stripe, Paddle, ...) would get its own adapter of this interface; none is chosen yet
 * (decision d-14). Errors never carry the response body, which could echo keys.
 */
@Component
class RestBillingProvider implements BillingProvider {
  private final String url;
  private final String key;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
  private final JsonMapper json = JsonMapper.builder().build();

  RestBillingProvider(@Value("${cb.billing.provider-url:}") String url, @Value("${cb.billing.api-key:}") String key) {
    this.url = url == null ? "" : url.replaceAll("/+$", "");
    this.key = key == null ? "" : key;
  }

  @Override
  public boolean enabled() {
    return !url.isBlank();
  }

  private JsonNode call(String method, String path, Object body) {
    try {
      var b = HttpRequest.newBuilder(URI.create(url + path)).timeout(Duration.ofSeconds(15)).header("Accept", "application/json");
      if (!key.isBlank()) b.header("Authorization", "Bearer " + key);
      if (body == null) b.method(method, HttpRequest.BodyPublishers.noBody());
      else b.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
      HttpResponse<String> res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) throw ApiException.conflict("billing_provider_error", "The payment provider turned that down (" + res.statusCode() + "). Try again, or ask your administrator.");
      return res.body() == null || res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
    } catch (IOException e) {
      throw ApiException.conflict("billing_provider_unreachable", "The payment provider could not be reached. Try again in a moment.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw ApiException.conflict("billing_provider_unreachable", "The payment provider could not be reached. Try again in a moment.");
    }
  }

  @Override
  public String createCustomer(String name, String email, String reference) {
    return call("POST", "/customers", Map.of("name", name, "email", email, "reference", reference)).path("id").asString();
  }

  @Override
  public Subscription subscribe(String customerId, String plan, int seats) {
    var r = call("POST", "/subscriptions", Map.of("customer", customerId, "plan", plan, "seats", seats));
    String end = r.path("currentPeriodEnd").asString("");
    return new Subscription(r.path("id").asString(), r.path("status").asString("active"), end.isBlank() ? null : OffsetDateTime.parse(end));
  }

  @Override
  public void cancel(String subscriptionId) {
    call("DELETE", "/subscriptions/" + subscriptionId, null);
  }
}
