package com.companybrain.tenancy;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * What anyone may see or send without signing in (ADR 0041, stage 4): whether sign-up is open, the current terms, and the abuse
 * report form. The form is limited to a few reports an hour from one address and one email, counted in Redis.
 */
@RestController
@RequestMapping("/api/v1/public")
class PublicController {
  static final int PER_IP_PER_HOUR = 5;
  static final int PER_EMAIL_PER_HOUR = 3;
  private static final Set<String> CATEGORIES = Set.of("spam", "phishing", "malware", "illegal", "harassment", "other");
  private static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]+\\.[^@\\s]+$");
  private static final Logger log = LoggerFactory.getLogger(PublicController.class);

  record SignupStatus(boolean open, int trialDays) {}

  record PublicTerms(String version, String summary, String body, OffsetDateTime publishedAt) {}

  record AbuseReportForm(String email, String address, String category, String details) {}

  private final SignupSettings settings;
  private final JdbcClient jdbc;
  private final StringRedisTemplate redis;

  PublicController(SignupSettings settings, JdbcClient jdbc, StringRedisTemplate redis) {
    this.settings = settings;
    this.jdbc = jdbc;
    this.redis = redis;
  }

  @GetMapping("/signup")
  SignupStatus signup() {
    var s = settings.current();
    return new SignupStatus(s.signupOpen(), s.trialDays());
  }

  @GetMapping("/terms")
  PublicTerms terms() {
    return jdbc.sql("select version, summary, body, published_at from cb_current_terms()")
        .query((rs, n) -> new PublicTerms(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class))).optional()
        .orElseThrow(() -> ApiException.notFound("No terms are published."));
  }

  @PostMapping("/abuse-reports")
  @ResponseStatus(HttpStatus.ACCEPTED)
  void report(@RequestBody(required = false) @Nullable AbuseReportForm form, HttpServletRequest http) {
    if (form == null) throw ApiException.badRequest("email_required", "Give an email address we can reply to.");
    String email = form.email() == null ? "" : form.email().strip().toLowerCase(Locale.ROOT);
    if (email.length() > 254 || !EMAIL.matcher(email).matches()) throw ApiException.badRequest("email_required", "Give an email address we can reply to.");
    String address = form.address() == null ? "" : form.address().strip();
    if (address.isEmpty() || address.length() > 300) throw ApiException.badRequest("address_required", "Give the workspace's address or a link to what you saw.");
    if (form.category() == null || !CATEGORIES.contains(form.category())) throw ApiException.badRequest("bad_category", "Choose what kind of abuse it is.");
    String details = form.details() == null ? "" : form.details().strip();
    if (details.isEmpty() || details.length() > 4000) throw ApiException.badRequest("details_required", "Describe what happened, in under 4,000 characters.");
    limit("ip:" + http.getRemoteAddr(), PER_IP_PER_HOUR);
    limit("email:" + email, PER_EMAIL_PER_HOUR);
    jdbc.sql("select cb_file_abuse_report(?, ?, ?, ?, ?, ?)").params(UUID.randomUUID(), email, address, slugOf(address), form.category(), details)
        .query((rs, n) -> 1).list();
  }

  /** "https://acme.example.com/wiki/x" and "acme.example.com" and "acme" all name the workspace acme. */
  static String slugOf(String address) {
    String a = address.toLowerCase(Locale.ROOT).replaceFirst("^[a-z]+://", "");
    int end = a.length();
    for (char c : new char[] {'/', '?', '#', ':'}) {
      int i = a.indexOf(c);
      if (i >= 0) end = Math.min(end, i);
    }
    String host = a.substring(0, end);
    int dot = host.indexOf('.');
    return dot < 0 ? host : host.substring(0, dot);
  }

  private void limit(String who, int max) {
    String key = "cb:abuse:" + who + ":" + System.currentTimeMillis() / 3_600_000;
    try {
      Long n = redis.opsForValue().increment(key);
      if (n != null && n == 1) redis.expire(key, Duration.ofHours(2));
      if (n != null && n > max) {
        throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "rate_limited", "Too many reports from here. Try again in an hour, or email us.");
      }
    } catch (org.springframework.data.redis.RedisConnectionFailureException e) {
      log.warn("Abuse report limit skipped: Redis is unreachable");
    }
  }
}
