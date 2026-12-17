package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Tokens;
import java.time.Duration;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** Slows password guessing: 10 failures per account in 15 minutes locks further attempts for that window. */
@Component
public class LoginThrottle {
  private static final int LIMIT = 10;
  private static final Duration WINDOW = Duration.ofMinutes(15);
  private final StringRedisTemplate redis;

  LoginThrottle(StringRedisTemplate redis) {
    this.redis = redis;
  }

  private static String key(String scope, String email) {
    return "cb:login-fail:" + scope + ":" + Tokens.sha256(email.trim().toLowerCase());
  }

  public void check(String scope, String email) {
    String n = redis.opsForValue().get(key(scope, email));
    if (n != null && Integer.parseInt(n) >= LIMIT) {
      throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "too_many_attempts",
          "Too many sign-in attempts. Wait 15 minutes and try again.");
    }
  }

  public void failed(String scope, String email) {
    String k = key(scope, email);
    Long n = redis.opsForValue().increment(k);
    if (n != null && n == 1) redis.expire(k, WINDOW);
  }

  public void succeeded(String scope, String email) {
    redis.delete(key(scope, email));
  }
}
