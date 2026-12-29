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
  public record Platform(String bootstrapEmail, String bootstrapPassword, Boolean requireMfa, String databaseUser, String databasePassword) {
    public boolean mfaRequired() {
      return requireMfa == null || requireMfa;
    }
  }

  /** The browser URL of the platform console, e.g. http://admin.localhost:3000. */
  public String platformUrl() {
    return tenantUrl(platformSubdomain);
  }

  /** The browser URL of the main site, e.g. http://localhost:3000. */
  public String rootUrl() {
    return publicUrlPattern.replace("{slug}.", "");
  }

  /** The shared address every company uses (ADR 0052), e.g. http://app.localhost:3000. */
  public String appUrl() {
    return tenantUrl("app"); // RequestHost.APP_SUBDOMAIN
  }

  /** A company's pages on the shared address, e.g. http://app.localhost:3000/w/acme. Links in emails start here. */
  public String workspaceUrl(String slug) {
    return appUrl() + "/w/" + slug;
  }

  /** A company's API on the shared address, e.g. http://app.localhost:3000/api/v1/w/acme, for callbacks from other services. */
  public String workspaceApiUrl(String slug) {
    return appUrl() + "/api/v1/w/" + slug;
  }

  /** The browser URL of a tenant's old subdomain, e.g. http://acme.localhost:3000. Kept until subdomains are removed (ADR 0052 step 6). */
  public String tenantUrl(String slug) {
    return publicUrlPattern.replace("{slug}", slug);
  }
}
