package com.companybrain.supportaccess;

import com.companybrain.shared.Tokens;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * The one-time, 60-second link that carries a support session from the console to the workspace's own address (ADR 0041 decision
 * 31). Cookies are per address, so the workspace's address needs its own session. Only the token's hash is stored.
 */
@Component
public class SupportTokens {
  private static final Duration TTL = Duration.ofSeconds(60);
  private final StringRedisTemplate redis;

  SupportTokens(StringRedisTemplate redis) {
    this.redis = redis;
  }

  record Entry(UUID sessionId, UUID tenantId) {}

  public String issue(UUID sessionId, UUID tenantId) {
    String token = Tokens.random();
    redis.opsForValue().set(key(token), sessionId + "|" + tenantId, TTL);
    return token;
  }

  Optional<Entry> consume(String token) {
    if (token == null || token.isBlank() || token.length() > 200) return Optional.empty();
    String value = redis.opsForValue().getAndDelete(key(token));
    if (value == null) return Optional.empty();
    String[] parts = value.split("\\|");
    return Optional.of(new Entry(UUID.fromString(parts[0]), UUID.fromString(parts[1])));
  }

  private static String key(String token) {
    return "cb:support:" + Tokens.sha256(token);
  }
}
