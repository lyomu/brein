package com.companybrain.integrations;

import com.companybrain.shared.Nullable;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import tools.jackson.databind.JsonNode;

/** The OAuth 2 authorisation-code flow, with PKCE where the provider takes it. Pure functions plus the two token calls. */
final class OAuth {
  private static final SecureRandom RANDOM = new SecureRandom();

  private OAuth() {}

  record Tokens(String access, @Nullable String refresh, @Nullable Instant expiresAt, @Nullable String scope, JsonNode raw) {}

  static String random() {
    byte[] b = new byte[32];
    RANDOM.nextBytes(b);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
  }

  static String challenge(String verifier) {
    try {
      return Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
    } catch (java.security.NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  static String authorizeUrl(IntegrationProperties.ProviderConfig c, String redirect, String state, String scopes, @Nullable String verifier) {
    var q = new LinkedHashMap<String, String>();
    q.put("response_type", "code");
    q.put("client_id", c.clientId());
    q.put("redirect_uri", redirect);
    q.put("scope", scopes);
    q.put("state", state);
    if (verifier != null) {
      q.put("code_challenge", challenge(verifier));
      q.put("code_challenge_method", "S256");
    }
    if (c.authUrl().contains("accounts.google.com")) {
      q.put("access_type", "offline");
      q.put("prompt", "consent");
    }
    return c.authUrl() + (c.authUrl().contains("?") ? "&" : "?") + Http.form(q);
  }

  static Tokens exchange(IntegrationProperties.ProviderConfig c, String code, String redirect, @Nullable String verifier, boolean basic) {
    var f = new LinkedHashMap<String, String>();
    f.put("grant_type", "authorization_code");
    f.put("code", code);
    f.put("redirect_uri", redirect);
    if (verifier != null) f.put("code_verifier", verifier);
    return parse(Http.postForm(c.tokenUrl(), withClient(c, f, basic), basicHeader(c, basic)), null);
  }

  static Tokens refresh(IntegrationProperties.ProviderConfig c, String refreshToken, boolean basic) {
    var f = new LinkedHashMap<String, String>();
    f.put("grant_type", "refresh_token");
    f.put("refresh_token", refreshToken);
    return parse(Http.postForm(c.tokenUrl(), withClient(c, f, basic), basicHeader(c, basic)), refreshToken);
  }

  private static java.util.Map<String, String> withClient(IntegrationProperties.ProviderConfig c, java.util.Map<String, String> f, boolean basic) {
    if (!basic) {
      f.put("client_id", c.clientId());
      if (c.clientSecret() != null) f.put("client_secret", c.clientSecret());
    }
    return f;
  }

  private static java.util.Map<String, String> basicHeader(IntegrationProperties.ProviderConfig c, boolean basic) {
    if (!basic) return java.util.Map.of();
    String pair = c.clientId() + ":" + (c.clientSecret() == null ? "" : c.clientSecret());
    return java.util.Map.of("Authorization", "Basic " + java.util.Base64.getEncoder().encodeToString(pair.getBytes(StandardCharsets.UTF_8)));
  }

  private static Tokens parse(JsonNode n, @Nullable String keepRefresh) {
    // Slack answers 200 with ok:false and an error name.
    if (n.has("ok") && !n.path("ok").asBoolean()) throw new Http.Failure(0, "The provider refused the sign-in (" + n.path("error").asString("unknown") + ").");
    String access = n.path("access_token").asString("");
    if (access.isBlank()) throw new Http.Failure(0, "The provider sent no access token.");
    String refresh = n.path("refresh_token").asString("");
    long seconds = n.path("expires_in").asLong(0);
    String scope = n.path("scope").asString("");
    return new Tokens(access, refresh.isBlank() ? keepRefresh : refresh, seconds > 0 ? Instant.now().plusSeconds(seconds) : null, scope.isBlank() ? null : scope, n);
  }
}
