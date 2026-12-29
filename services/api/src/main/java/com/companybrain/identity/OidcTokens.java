package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.RSAPublicKeySpec;
import java.time.Instant;
import java.util.Base64;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Checks an OpenID Connect ID token: RS256 signature against the provider's published keys, issuer, audience, expiry and nonce. */
final class OidcTokens {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  private OidcTokens() {}

  /** Who signed in. {@code groups} comes from a groups claim (OIDC) or attribute (SAML), when the provider sends one. */
  record Claims(String email, String name, String subject, java.util.List<String> groups) {}

  static Claims verify(String idToken, String jwksJson, String issuer, String clientId, String nonce, Instant now) {
    try {
      JsonNode c = checked(idToken, jwksJson, issuer, clientId, nonce, now);
      String email = c.path("email").asString("");
      if (email.isBlank() || (c.has("email_verified") && !c.path("email_verified").asBoolean(false))) throw bad();
      String name = c.path("name").asString("");
      var groups = new java.util.ArrayList<String>();
      if (c.path("groups").isArray()) c.path("groups").forEach(g -> { if (!g.asString("").isBlank()) groups.add(g.asString("")); });
      return new Claims(email.toLowerCase(java.util.Locale.ROOT), name, c.path("sub").asString(""), java.util.List.copyOf(groups));
    } catch (ApiException e) {
      throw e;
    } catch (RuntimeException e) {
      throw bad();
    }
  }

  /** Who signed in at Google or Microsoft (ADR 0053), with whether the provider vouches for the email. */
  record Login(String subject, String email, boolean emailVerified, String name, String providerTenant) {}

  /** Microsoft's tenant for personal accounts, whose addresses Microsoft has verified. */
  static final String MICROSOFT_PERSONAL = "9188040d-6c67-4c5b-b112-36a304b66dad";

  /**
   * Checks a Google or Microsoft ID token. An issuer containing {@code {tenantid}} is Microsoft's multi-tenant one: it is
   * checked against the token's own {@code tid}. Google vouches for an email with {@code email_verified}; Microsoft for a
   * personal account's, or with {@code xms_edov} (the domain's owner verified it).
   */
  static Login verifyLogin(String idToken, String jwksJson, String issuer, String clientId, String nonce, Instant now, boolean microsoft) {
    try {
      String tid = "";
      if (issuer.contains("{tenantid}")) {
        String[] parts = idToken == null ? new String[0] : idToken.split("\\.");
        if (parts.length != 3) throw bad();
        tid = JSON.readTree(Base64.getUrlDecoder().decode(parts[1])).path("tid").asString("");
        if (!tid.matches("^[0-9a-fA-F-]{36}$")) throw bad();
        issuer = issuer.replace("{tenantid}", tid.toLowerCase(java.util.Locale.ROOT));
      }
      JsonNode c = checked(idToken, jwksJson, issuer, clientId, nonce, now);
      String subject = c.path("sub").asString("");
      if (subject.isBlank() || subject.length() > 255) throw bad();
      String email = c.path("email").asString("").strip().toLowerCase(java.util.Locale.ROOT);
      if (email.isBlank() && microsoft) email = c.path("preferred_username").asString("").strip().toLowerCase(java.util.Locale.ROOT);
      if (!email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) throw bad();
      boolean verified = microsoft
          ? MICROSOFT_PERSONAL.equalsIgnoreCase(c.path("tid").asString("")) || c.path("xms_edov").asBoolean(false)
          : c.path("email_verified").asBoolean(false);
      return new Login(subject, email, verified, c.path("name").asString(""), c.path("tid").asString(""));
    } catch (ApiException e) {
      throw e;
    } catch (RuntimeException e) {
      throw bad();
    }
  }

  /** The token's claims, once its signature, issuer, audience, expiry and nonce check out. */
  private static JsonNode checked(String idToken, String jwksJson, String issuer, String clientId, String nonce, Instant now) {
    try {
      String[] parts = idToken == null ? new String[0] : idToken.split("\\.");
      if (parts.length != 3) throw bad();
      JsonNode header = JSON.readTree(Base64.getUrlDecoder().decode(parts[0]));
      if (!"RS256".equals(header.path("alg").asString(""))) throw bad(); // never accept "none" or a symmetric algorithm
      String kid = header.path("kid").asString("");
      JsonNode key = null;
      JsonNode keys = JSON.readTree(jwksJson).path("keys");
      for (JsonNode k : keys) {
        if ("RSA".equals(k.path("kty").asString("")) && (kid.isEmpty() || kid.equals(k.path("kid").asString("")))) { key = k; break; }
      }
      if (key == null) throw bad();
      var spec = new RSAPublicKeySpec(new BigInteger(1, Base64.getUrlDecoder().decode(key.path("n").asString(""))),
          new BigInteger(1, Base64.getUrlDecoder().decode(key.path("e").asString(""))));
      Signature sig = Signature.getInstance("SHA256withRSA");
      sig.initVerify(KeyFactory.getInstance("RSA").generatePublic(spec));
      sig.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
      if (!sig.verify(Base64.getUrlDecoder().decode(parts[2]))) throw bad();
      JsonNode c = JSON.readTree(Base64.getUrlDecoder().decode(parts[1]));
      // One issuer, or several separated by spaces (Google signs as "https://accounts.google.com" or "accounts.google.com").
      String iss = c.path("iss").asString("").replaceAll("/+$", "");
      if (java.util.Arrays.stream(issuer.trim().split("\\s+")).noneMatch(i -> !i.isBlank() && i.replaceAll("/+$", "").equals(iss))) throw bad();
      boolean aud = c.path("aud").isArray()
          ? java.util.stream.StreamSupport.stream(c.path("aud").spliterator(), false).anyMatch(a -> clientId.equals(a.asString("")))
          : clientId.equals(c.path("aud").asString(""));
      if (!aud) throw bad();
      if (c.path("exp").asLong(0) + 60 < now.getEpochSecond()) throw bad();
      if (!nonce.equals(c.path("nonce").asString(""))) throw bad();
      return c;
    } catch (ApiException e) {
      throw e;
    } catch (RuntimeException | java.security.GeneralSecurityException e) {
      throw bad();
    }
  }

  private static ApiException bad() {
    return ApiException.unauthorized("The sign-in provider's answer could not be trusted.");
  }
}
