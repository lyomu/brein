package com.companybrain.identity;

import com.companybrain.shared.TenantContext;

import com.companybrain.shared.CurrentUser;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Ends a workspace session when the person has been deactivated, or when their password changed
 * (by a reset or by them) after the session signed in. Does the same for the platform team's sessions. Runs inside the security chain, after the
 * session's sign-in has been loaded and the workspace has been resolved.
 */
class SessionFreshnessFilter extends OncePerRequestFilter {
  private final Memberships memberships;
  private final ObjectProvider<StaffSessions> staff;
  private final DailyActivity activity;

  SessionFreshnessFilter(Memberships memberships, ObjectProvider<StaffSessions> staff, DailyActivity activity) {
    this.memberships = memberships;
    this.staff = staff;
    this.activity = activity;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    var user = CurrentUser.get().orElse(null);
    if (user != null) {
      Instant signedIn = user.signedInAt() == null ? Instant.EPOCH : user.signedInAt();
      boolean valid = user.isTenantUser() ? memberships.sessionStillValid(user.membershipId(), signedIn)
          : staff.getObject().stillValid(user.id(), signedIn);
      if (!valid) {
        SecurityContextHolder.clearContext();
        var session = request.getSession(false);
        if (session != null) session.invalidate();
      } else if (user.isTenantUser()) {
        TenantContext.current().ifPresent(t -> activity.mark(t, user.membershipId()));
      }
    }
    chain.doFilter(request, response);
  }
}
