package com.companybrain.shared;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings under `cb.*` (see application.yml). */
@ConfigurationProperties("cb")
public record CbProperties(
    String baseDomain,
    String platformSubdomain,
    String publicUrlPattern,
    boolean trustForwardedHost,
    String mailFrom,
    Secrets secrets,
    Chat chat,
    Events events,
    Platform platform) {

  public record Secrets(String key, String salt) {}

  public record Chat(String tokenSecret, int tokenTtlSeconds) {}

  public record Events(boolean publisherEnabled, String redisChannel, int maxAttempts) {}

  /**
   * @param requireMfa whether platform admins must use an authenticator app. On by default; turn
   *     off only for local development.
   */
  public record Platform(String bootstrapEmail, String bootstrapPassword, Boolean requireMfa) {
    public boolean mfaRequired() {
      return requireMfa == null || requireMfa;
    }
  }

  /** The browser URL of a tenant, e.g. http://acme.localhost:3000. */
  public String tenantUrl(String slug) {
    return publicUrlPattern.replace("{slug}", slug);
  }
}
