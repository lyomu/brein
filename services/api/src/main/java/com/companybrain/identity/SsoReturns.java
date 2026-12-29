package com.companybrain.identity;

import com.companybrain.shared.Nullable;
import com.companybrain.shared.Tokens;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Ties a single sign-on answer to the browser that started it, on the shared address (ADR 0052 point 6). Starting
 * puts the state's hash in that browser's session; the answer signs in only a browser whose session has it, so
 * someone can't send their own sign-in into another person's browser. SAML answers arrive as a post from the
 * provider's site, without our session, so they are held here for a minute until the browser collects them.
 */
@Component
class SsoReturns {
  private static final String STARTED = "cb.sso.";
  private static final Duration HOLD = Duration.ofSeconds(60);
  private final StringRedisTemplate redis;

  SsoReturns(StringRedisTemplate redis) {
    this.redis = redis;
  }

  record Held(Sso.SignedIn signedIn, UUID tenantId, String stateHash) {}

  /** This browser started a sign-in with this state. */
  void remember(HttpServletRequest http, String state) {
    http.getSession(true).setAttribute(STARTED + Tokens.sha256(state), Boolean.TRUE);
  }

  /** Whether this browser started the sign-in with that state; it can be used once. */
  boolean recall(HttpServletRequest http, String stateHash) {
    var session = http.getSession(false);
    if (session == null || session.getAttribute(STARTED + stateHash) == null) return false;
    session.removeAttribute(STARTED + stateHash);
    return true;
  }

  /** Keeps a verified answer for the browser to collect; returns the one-time ticket for it. */
  String hold(Sso.SignedIn who, UUID tenantId, String stateHash) {
    String ticket = Tokens.random();
    redis.opsForValue().set(key(ticket),
        String.join("|", who.userId().toString(), who.membershipId().toString(), tenantId.toString(), stateHash, enc(who.email()), enc(who.name())), HOLD);
    return ticket;
  }

  /** The held answer, once; null if the ticket is unknown or out of time. */
  @Nullable
  Held take(@Nullable String ticket) {
    if (ticket == null || ticket.isBlank()) return null;
    String value = redis.opsForValue().getAndDelete(key(ticket));
    if (value == null) return null;
    String[] p = value.split("\\|", -1);
    return new Held(new Sso.SignedIn(UUID.fromString(p[0]), UUID.fromString(p[1]), dec(p[5]), dec(p[4])), UUID.fromString(p[2]), p[3]);
  }

  private static String enc(String v) {
    return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(v.getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }

  private static String dec(String v) {
    return new String(java.util.Base64.getUrlDecoder().decode(v), java.nio.charset.StandardCharsets.UTF_8);
  }

  private static String key(String ticket) {
    return "cb:sso-return:" + Tokens.sha256(ticket);
  }
}
