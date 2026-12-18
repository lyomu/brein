package com.companybrain.ai;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.lang.Nullable;

/**
 * AI gateway settings (ADR 0010, 0015). Models, keys and routing are configuration, so a new model
 * is a settings change. Keys come from the environment, never the database or the repository.
 *
 * @param routes for each capability ("chat", "summarise", "write"), the {@code provider:model}
 *     entries to try in order; the next entry is used when one fails with a passing problem
 *     (overload, rate limit, outage). {@code default} serves capabilities without their own route.
 * @param maxTokens the most a model may write when a request does not say
 * @param prices US dollars per million tokens for each model, to record cost; a model without a
 *     price is recorded with no cost rather than a guess
 * @param anthropic Claude through Anthropic's API; off while the key is empty
 */
@ConfigurationProperties("cb.ai")
public record AiProperties(
    @Nullable Map<String, List<String>> routes,
    @Nullable Integer maxTokens,
    @Nullable Map<String, Price> prices,
    @Nullable Anthropic anthropic) {

  public AiProperties {
    routes = routes == null ? Map.of() : Map.copyOf(routes);
    maxTokens = maxTokens == null || maxTokens <= 0 ? 16_000 : maxTokens;
    prices = prices == null ? Map.of() : Map.copyOf(prices);
  }

  /** @param input price of a million tokens read; @param output of a million written */
  public record Price(BigDecimal input, BigDecimal output) {}

  /**
   * @param baseUrl the API root, without {@code /v1/messages}
   * @param apiKey from {@code ANTHROPIC_API_KEY}; empty turns the provider off
   * @param refusalFallbackModels models for which Anthropic retries a safety refusal on a fallback
   *     model inside the same call (Claude Haiku has no such fallback, so it is not listed)
   */
  public record Anthropic(@Nullable String baseUrl, @Nullable String apiKey, @Nullable List<String> refusalFallbackModels) {}
}
