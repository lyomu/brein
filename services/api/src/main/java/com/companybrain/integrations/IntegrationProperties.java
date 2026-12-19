package com.companybrain.integrations;

import com.companybrain.shared.Nullable;
import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings under cb.integrations. Endpoints are settings (not constants) so tests point them at a stand-in server. */
@ConfigurationProperties("cb.integrations")
public record IntegrationProperties(Map<String, ProviderConfig> providers) {
  public record ProviderConfig(@Nullable String clientId, @Nullable String clientSecret, @Nullable String authUrl, @Nullable String tokenUrl,
      @Nullable String apiBase, @Nullable String scopes, @Nullable Boolean pkce) {
    public boolean configured() {
      return clientId != null && !clientId.isBlank();
    }

    public boolean usesPkce() {
      return pkce == null || pkce;
    }
  }

  public ProviderConfig of(String provider) {
    var c = providers == null ? null : providers.get(provider);
    return c == null ? new ProviderConfig(null, null, null, null, null, null, null) : c;
  }
}
