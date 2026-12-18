package com.companybrain.search;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.Nullable;

/** Builds the {@link TextEmbedder} named by {@code cb.embeddings.provider}; with none set there is no bean and search is full-text only. */
@Configuration(proxyBeanMethods = false)
class EmbeddingConfig {
  private static final Logger log = LoggerFactory.getLogger(EmbeddingConfig.class);
  static final String VOYAGE_URL = "https://api.voyageai.com/v1";

  @Bean
  @ConditionalOnExpression("'${cb.embeddings.provider:}' != '' and '${cb.embeddings.provider:}' != 'none'")
  TextEmbedder textEmbedder(EmbeddingProperties props) {
    String provider = props.provider() == null ? "" : props.provider().strip().toLowerCase();
    return switch (provider) {
      case "", "none" -> throw new IllegalStateException("No embedding provider is configured.");
      case "voyage" -> {
        var v = props.voyage();
        String key = v == null ? null : v.apiKey();
        String model = v == null || blank(v.model()) ? "voyage-3.5" : v.model().strip();
        if (blank(key)) throw new IllegalStateException("cb.embeddings.provider is voyage, but VOYAGE_API_KEY is empty.");
        String url = v.baseUrl() == null || v.baseUrl().isBlank() ? VOYAGE_URL : v.baseUrl();
        log.info("Meaning-based search: Voyage AI, model {}", model);
        yield new RestEmbedder("voyage:" + model, url, key, model, true, v.queryPrefix(), v.documentPrefix());
      }
      case "self-hosted" -> {
        var s = props.selfHosted();
        if (s == null || blank(s.baseUrl()) || blank(s.model())) {
          throw new IllegalStateException("cb.embeddings.provider is self-hosted, but SELF_HOSTED_EMBEDDINGS_URL or SELF_HOSTED_EMBEDDINGS_MODEL is empty.");
        }
        log.info("Meaning-based search: self-hosted model {}", s.model());
        yield new RestEmbedder("self-hosted:" + s.model().strip(), s.baseUrl().strip(), s.apiKey(), s.model().strip(), false,
            s.queryPrefix(), s.documentPrefix());
      }
      default -> throw new IllegalStateException("Unknown cb.embeddings.provider '" + provider + "'. Use voyage, self-hosted, or leave it empty.");
    };
  }

  private static boolean blank(@Nullable String s) {
    return s == null || s.isBlank();
  }
}
