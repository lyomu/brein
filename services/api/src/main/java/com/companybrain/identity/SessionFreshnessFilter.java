package com.companybrain.identity;

import com.companybrain.shared.CurrentUser;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Ends a session signed in before the person's password last changed (by a reset or by them),
 * so a new password locks out anyone using an old session. Runs inside the security chain,
 * after the session's sign-in has been loaded.
 */
class SessionFreshnessFilter extends OncePerRequestFilter {
  private final Users users;

  SessionFreshnessFilter(Users users) {
    this.users = users;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    var user = CurrentUser.get().filter(u -> u.isTenantUser()).orElse(null);
    if (user != null) {
      Instant signedIn = user.signedInAt() == null ? Instant.EPOCH : user.signedInAt();
      boolean stale = users.credentialsChangedAt(user.id()).map(changed -> changed.isAfter(signedIn)).orElse(false);
      if (stale) {
        SecurityContextHolder.clearContext();
        var session = request.getSession(false);
        if (session != null) session.invalidate();
      }
    }
    chain.doFilter(request, response);
  }
}
