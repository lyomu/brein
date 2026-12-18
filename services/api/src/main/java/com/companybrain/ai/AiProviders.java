package com.companybrain.ai;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * The providers that are set up, by id. A provider with no key is simply absent: the product runs
 * without AI and says so, rather than failing at start-up. Tests and later adapters can add
 * providers as beans.
 */
@Component
class AiProviders {
  private static final Logger log = LoggerFactory.getLogger(AiProviders.class);

  private final Map<String, AiProvider> byId = new LinkedHashMap<>();

  AiProviders(AiProperties props, ObjectProvider<AiProvider> extra) {
    var anthropic = props.anthropic();
    if (anthropic != null && anthropic.apiKey() != null && !anthropic.apiKey().isBlank()) {
      String url = anthropic.baseUrl() == null || anthropic.baseUrl().isBlank() ? AnthropicProvider.DEFAULT_URL : anthropic.baseUrl().strip();
      Set<String> fallback = new HashSet<>();
      if (anthropic.refusalFallbackModels() != null) {
        anthropic.refusalFallbackModels().stream().map(String::strip).filter(s -> !s.isEmpty()).forEach(fallback::add);
      }
      byId.put(AnthropicProvider.ID, new AnthropicProvider(url, anthropic.apiKey(), fallback));
    }
    extra.orderedStream().forEach(p -> byId.put(p.id(), p));
    if (byId.isEmpty()) log.info("AI gateway: no provider is set up (ANTHROPIC_API_KEY is empty); AI features are off.");
    else log.info("AI gateway: providers {}", byId.keySet());
  }

  Optional<AiProvider> get(String id) {
    return Optional.ofNullable(byId.get(id));
  }

  List<String> ids() {
    return List.copyOf(byId.keySet());
  }
}
