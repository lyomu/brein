package com.companybrain.shared;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Gives every request an id that appears in each log line it causes and in the response header
 * X-Request-Id, so a user's report ("it failed at 10:42, id 3f2…") leads straight to the logs.
 * An id sent by the caller is kept only if it is short and plain, so it cannot forge log lines.
 * Requests slower than one second are logged as such, with the route but never the query string.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestIdFilter extends OncePerRequestFilter {
  public static final String HEADER = "X-Request-Id";
  private static final Pattern PLAIN = Pattern.compile("[A-Za-z0-9._-]{8,64}");
  private static final Logger log = LoggerFactory.getLogger(RequestIdFilter.class);
  private static final long SLOW_MS = 1000;

  @Override
  protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
      throws ServletException, IOException {
    String given = req.getHeader(HEADER);
    String id = given != null && PLAIN.matcher(given).matches() ? given : UUID.randomUUID().toString();
    MDC.put("requestId", id);
    res.setHeader(HEADER, id);
    long start = System.nanoTime();
    try {
      chain.doFilter(req, res);
    } finally {
      long ms = (System.nanoTime() - start) / 1_000_000;
      if (ms >= SLOW_MS && !req.getRequestURI().contains("/stream")) {
        log.warn("Slow request: {} {} took {} ms (status {})", req.getMethod(), req.getRequestURI(), ms, res.getStatus());
      }
      MDC.remove("requestId");
    }
  }
}
