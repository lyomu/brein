package com.companybrain.shared;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.util.List;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Limits how often one person can use the three kinds of request that cost real money or load:
 * AI calls, data exports and searches (docs/security-review.md, ADR 0036). Each person gets a
 * fixed allowance per minute per kind, counted in Redis so every API instance shares it. Past it
 * the answer is 429 with Retry-After. Sign-in has its own, stricter throttle. If Redis is down the
 * limit is skipped rather than blocking everyone.
 */
@Configuration
public class RateLimits implements WebMvcConfigurer, HandlerInterceptor {
  private static final Logger log = LoggerFactory.getLogger(RateLimits.class);

  private record Kind(String name, String method, Pattern path, int limit) {}

  private final StringRedisTemplate redis;
  private final List<Kind> kinds;

  RateLimits(StringRedisTemplate redis,
      @Value("${cb.rate-limit.ai-per-minute:20}") int ai,
      @Value("${cb.rate-limit.export-per-minute:6}") int export,
      @Value("${cb.rate-limit.search-per-minute:120}") int search,
      @Value("${cb.rate-limit.mail-image-per-minute:300}") int mailImage,
      @Value("${cb.rate-limit.event-invite-per-minute:30}") int eventInvite) {
    this.redis = redis;
    this.kinds = List.of(
        new Kind("ai", "POST", Pattern.compile("^/api/v1/(assistant|studio|ai/evals|insights/briefings)(/.*)?$"), ai),
        new Kind("ai", "POST", Pattern.compile("^/api/v1/(wiki/pages|work/projects)/[^/]+/ai(/.*)?$"), ai),
        new Kind("ai", "POST", Pattern.compile("^/api/v1/(agents|ai/skills)/.+/run$"), ai),
        new Kind("ai", "POST", Pattern.compile("^/api/v1/(apps/generate|meetings/[^/]+/transcript/summary|work/focus-plan)$"), ai),
        new Kind("export", "GET", Pattern.compile("^/api/v1/(governance/export/.*|insights/reports/[^/]+/export)$"), export),
        new Kind("export", "POST", Pattern.compile("^/api/v1/governance/retention/run$"), export),
        new Kind("mailimage", "GET", Pattern.compile("^/api/v1/mail/messages/[^/]+/image$"), mailImage),
        new Kind("eventinvite", "GET", Pattern.compile("^/api/v1/public/events/[^/]+$"), eventInvite),
        new Kind("eventinvite", "POST", Pattern.compile("^/api/v1/public/events/[^/]+$"), eventInvite),
        new Kind("search", "GET", Pattern.compile("^/api/v1/(search|chat/search)$"), search));
  }

  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(this).addPathPatterns("/api/v1/**");
  }

  @Override
  public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
    Kind kind = null;
    for (var k : kinds) {
      if (k.method().equals(req.getMethod()) && k.path().matcher(req.getRequestURI()).matches()) {
        kind = k;
        break;
      }
    }
    if (kind == null) return true;
    String who = CurrentUser.get().map(u -> String.valueOf(u.membershipId() != null ? u.membershipId() : u.id())).orElse("ip:" + req.getRemoteAddr());
    long minute = System.currentTimeMillis() / 60_000;
    String key = "cb:rl:" + kind.name() + ":" + who + ":" + minute;
    try {
      Long n = redis.opsForValue().increment(key);
      if (n != null && n == 1) redis.expire(key, Duration.ofMinutes(2));
      if (n != null && n > kind.limit()) {
        long wait = 60 - (System.currentTimeMillis() / 1000 % 60);
        res.setHeader("Retry-After", String.valueOf(wait));
        throw new ApiException(org.springframework.http.HttpStatus.TOO_MANY_REQUESTS, "rate_limited",
            "You're doing that too often. Try again in " + wait + " seconds.");
      }
    } catch (org.springframework.data.redis.RedisConnectionFailureException e) {
      log.warn("Rate limit skipped: Redis is unreachable");
    }
    return true;
  }
}
