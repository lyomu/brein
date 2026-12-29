package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.Tokens;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.io.IOException;
import java.io.Serializable;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * Google and Microsoft login (ADR 0053): the two providers' settings, the authorization-code flow with PKCE, and the
 * logins linked to accounts. People are matched by the provider's permanent id, never by email alone.
 */
@Service
public class SocialLogins {
  public static final List<String> PROVIDERS = List.of("google", "microsoft");
  private static final JsonMapper JSON = JsonMapper.builder().build();

  /** One provider's settings. {@code issuer} may hold several spellings separated by spaces, or {@code {tenantid}}. */
  record Provider(String key, String clientId, String clientSecret, String authorizationEndpoint, String tokenEndpoint, String jwksUri,
      String issuer) {
    boolean configured() {
      return !clientId.isBlank() && !clientSecret.isBlank();
    }
  }

  /** What the start of a sign-in keeps in the browser's session until the provider sends the browser back. */
  public record Flow(String provider, String purpose, String nonce, String verifier, Instant startedAt, @Nullable String next,
      @Nullable UUID userId, @Nullable UUID tenantId, @Nullable String invitation, @Nullable String organisationName,
      @Nullable String subdomain, @Nullable String name) implements Serializable {
    boolean expired() {
      return startedAt.plus(Duration.ofMinutes(10)).isBefore(Instant.now());
    }
  }

  /** Someone the provider vouched for. */
  public record Identity(String provider, String subject, String email, boolean emailVerified, String name) implements Serializable {}

  public record Linked(String provider, String email, OffsetDateTime createdAt, @Nullable OffsetDateTime lastUsedAt) {}

  private final JdbcClient jdbc;
  private final CbProperties props;
  private final Provider google;
  private final Provider microsoft;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
  private final Cache<String, String> keys = Caffeine.newBuilder().expireAfterWrite(Duration.ofHours(1)).maximumSize(10).build();

  SocialLogins(JdbcClient jdbc, CbProperties props,
      @Value("${cb.social.google.client-id:}") String googleId,
      @Value("${cb.social.google.client-secret:}") String googleSecret,
      @Value("${cb.social.google.authorization-endpoint:https://accounts.google.com/o/oauth2/v2/auth}") String googleAuth,
      @Value("${cb.social.google.token-endpoint:https://oauth2.googleapis.com/token}") String googleToken,
      @Value("${cb.social.google.jwks-uri:https://www.googleapis.com/oauth2/v3/certs}") String googleJwks,
      @Value("${cb.social.google.issuer:https://accounts.google.com accounts.google.com}") String googleIssuer,
      @Value("${cb.social.microsoft.client-id:}") String microsoftId,
      @Value("${cb.social.microsoft.client-secret:}") String microsoftSecret,
      @Value("${cb.social.microsoft.authorization-endpoint:https://login.microsoftonline.com/common/oauth2/v2.0/authorize}") String microsoftAuth,
      @Value("${cb.social.microsoft.token-endpoint:https://login.microsoftonline.com/common/oauth2/v2.0/token}") String microsoftToken,
      @Value("${cb.social.microsoft.jwks-uri:https://login.microsoftonline.com/common/discovery/v2.0/keys}") String microsoftJwks,
      @Value("${cb.social.microsoft.issuer:https://login.microsoftonline.com/{tenantid}/v2.0}") String microsoftIssuer) {
    this.jdbc = jdbc;
    this.props = props;
    this.google = new Provider("google", googleId.strip(), googleSecret.strip(), googleAuth, googleToken, googleJwks, googleIssuer);
    this.microsoft = new Provider("microsoft", microsoftId.strip(), microsoftSecret.strip(), microsoftAuth, microsoftToken, microsoftJwks,
        microsoftIssuer);
  }

  /** The providers this install has settings for. A provider without them has no button. */
  public List<String> configured() {
    return PROVIDERS.stream().filter(p -> provider(p).map(Provider::configured).orElse(false)).toList();
  }

  private Optional<Provider> provider(String key) {
    return switch (key == null ? "" : key) {
      case "google" -> Optional.of(google);
      case "microsoft" -> Optional.of(microsoft);
      default -> Optional.empty();
    };
  }

  Provider require(String key) {
    return provider(key).filter(Provider::configured).orElseThrow(() -> ApiException.notFound("That sign-in option isn't available."));
  }

  /** The one return address each provider has registered (ADR 0053). */
  String redirectUri(String key) {
    return props.appUrl() + "/api/v1/auth/social/" + key + "/callback";
  }

  /** A new flow and the provider's address to send the browser to. */
  record Begun(String state, Flow flow, String url) {}

  Begun begin(String key, String purpose, @Nullable String next, @Nullable UUID userId, @Nullable UUID tenantId, @Nullable String invitation,
      @Nullable String organisationName, @Nullable String subdomain, @Nullable String name) {
    var p = require(key);
    String state = Tokens.random();
    String nonce = Tokens.random();
    String verifier = Tokens.random() + Tokens.random();
    var flow = new Flow(key, purpose, nonce, verifier, Instant.now(), next, userId, tenantId, invitation, organisationName, subdomain, name);
    String sep = p.authorizationEndpoint().contains("?") ? "&" : "?";
    String url = p.authorizationEndpoint() + sep + "response_type=code&scope=" + enc("openid email profile") + "&client_id=" + enc(p.clientId())
        + "&redirect_uri=" + enc(redirectUri(key)) + "&state=" + enc(state) + "&nonce=" + enc(nonce)
        + "&code_challenge=" + enc(challenge(verifier)) + "&code_challenge_method=S256&prompt=select_account"
        + ("microsoft".equals(key) ? "&response_mode=query" : "");
    return new Begun(state, flow, url);
  }

  /** Swaps the code for an ID token, with the flow's PKCE verifier, and checks the token. */
  Identity finish(Flow flow, String code) {
    var p = require(flow.provider());
    String body = "grant_type=authorization_code&code=" + enc(code) + "&redirect_uri=" + enc(redirectUri(p.key())) + "&client_id=" + enc(p.clientId())
        + "&client_secret=" + enc(p.clientSecret()) + "&code_verifier=" + enc(flow.verifier());
    try {
      var res = http.send(HttpRequest.newBuilder(URI.create(p.tokenEndpoint())).timeout(Duration.ofSeconds(10))
          .header("Content-Type", "application/x-www-form-urlencoded").header("Accept", "application/json")
          .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() / 100 != 2) throw ApiException.unauthorized("The sign-in provider refused the sign-in.");
      String idToken = JSON.readTree(res.body()).path("id_token").asString("");
      var login = OidcTokens.verifyLogin(idToken, jwks(p), p.issuer(), p.clientId(), flow.nonce(), Instant.now(), "microsoft".equals(p.key()));
      return new Identity(p.key(), login.subject(), login.email(), login.emailVerified(),
          login.name().isBlank() ? login.email().substring(0, login.email().indexOf('@')) : login.name());
    } catch (IOException e) {
      throw ApiException.unauthorized("The sign-in provider could not be reached.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw ApiException.unauthorized("The sign-in provider could not be reached.");
    }
  }

  private String jwks(Provider p) throws IOException, InterruptedException {
    String cached = keys.getIfPresent(p.jwksUri());
    if (cached != null) return cached;
    var res = http.send(HttpRequest.newBuilder(URI.create(p.jwksUri())).timeout(Duration.ofSeconds(10)).header("Accept", "application/json").GET().build(),
        HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() / 100 != 2) throw ApiException.unauthorized("The sign-in provider could not be reached.");
    keys.put(p.jwksUri(), res.body());
    return res.body();
  }

  // ---- Linked logins ----

  /** The account a provider login is linked to. */
  public Optional<UUID> userFor(String provider, String subject) {
    return jdbc.sql("select user_id from user_logins where provider = ? and subject = ?").params(provider, subject).query(UUID.class).optional();
  }

  public List<Linked> linked(UUID userId) {
    return jdbc.sql("select provider, email, created_at, last_used_at from user_logins where user_id = ? order by provider").param(userId)
        .query((rs, n) -> new Linked(rs.getString(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class), rs.getObject(4, OffsetDateTime.class)))
        .list();
  }

  /** Links a provider login to an account. Refused if it is someone else's, or the account already has one there. */
  public void link(UUID userId, Identity who) {
    var owner = userFor(who.provider(), who.subject());
    if (owner.isPresent()) {
      if (owner.get().equals(userId)) return;
      throw new ApiException(HttpStatus.CONFLICT, "login_in_use", "That " + label(who.provider()) + " account is already linked to another Company Brain account.");
    }
    try {
      jdbc.sql("insert into user_logins (id, user_id, provider, subject, email) values (?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), userId, who.provider(), who.subject(), who.email()).update();
    } catch (DuplicateKeyException e) {
      throw new ApiException(HttpStatus.CONFLICT, "provider_already_linked",
          "Your account already has a " + label(who.provider()) + " account linked. Unlink it first.");
    }
  }

  /** Unlinks a provider, unless it is the account's only way in (no password and no other login). */
  public void unlink(UUID userId, String provider, boolean hasPassword) {
    var mine = linked(userId);
    if (mine.stream().noneMatch(l -> l.provider().equals(provider))) throw ApiException.notFound("That sign-in option isn't linked.");
    if (!hasPassword && mine.size() < 2) {
      throw ApiException.badRequest("last_sign_in",
          "This is your only way to sign in. Set a password with “Forgot password”, or link another account, before unlinking it.");
    }
    jdbc.sql("delete from user_logins where user_id = ? and provider = ?").params(userId, provider).update();
  }

  public void touch(String provider, String subject) {
    jdbc.sql("update user_logins set last_used_at = now() where provider = ? and subject = ?").params(provider, subject).update();
  }

  static String label(String provider) {
    return "microsoft".equals(provider) ? "Microsoft" : "Google";
  }

  private static String challenge(String verifier) {
    try {
      return Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
    } catch (java.security.NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private static String enc(@Nullable String v) {
    return URLEncoder.encode(v == null ? "" : v, StandardCharsets.UTF_8);
  }
}
