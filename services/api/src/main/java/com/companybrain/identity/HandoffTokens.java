package com.companybrain.identity;

import com.companybrain.shared.Tokens;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * One-time, 60-second tokens that carry a sign-in from one host to a tenant subdomain (after
 * sign-up on the bare domain, or when switching organisations). Cookies are per subdomain, so the
 * new subdomain needs its own session. Only the token's hash is stored.
 */
@Component
public class HandoffTokens {
  private static final Duration TTL = Duration.ofSeconds(60);
  private final StringRedisTemplate redis;

  HandoffTokens(StringRedisTemplate redis) {
    this.redis = redis;
  }

  public record Handoff(UUID userId, UUID tenantId, boolean secondFactorDone) {}

  public String issue(UUID userId, UUID tenantId, boolean secondFactorDone) {
    String token = Tokens.random();
    redis.opsForValue().set(key(token), userId + "|" + tenantId + "|" + secondFactorDone, TTL);
    return token;
  }

  public Optional<Handoff> consume(String token) {
    if (token == null || token.isBlank()) return Optional.empty();
    String value = redis.opsForValue().getAndDelete(key(token));
    if (value == null) return Optional.empty();
    String[] parts = value.split("\\|");
    return Optional.of(new Handoff(UUID.fromString(parts[0]), UUID.fromString(parts[1]), Boolean.parseBoolean(parts[2])));
  }

  private static String key(String token) {
    return "cb:handoff:" + Tokens.sha256(token);
  }
}
