package com.companybrain.identity;

import com.companybrain.shared.TenantContext;

import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.SupportContext;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import java.util.Optional;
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
  private final ObjectProvider<SupportGate> support;

  SessionFreshnessFilter(Memberships memberships, ObjectProvider<StaffSessions> staff, DailyActivity activity, ObjectProvider<SupportGate> support) {
    this.memberships = memberships;
    this.staff = staff;
    this.activity = activity;
    this.support = support;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    var user = CurrentUser.get().orElse(null);
    if (user != null && user.isSupport()) {
      supportRequest(user, request, response, chain);
      return;
    }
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

  /**
   * A support session counts only while it is open in the workspace it was made for (ADR 0041 decision 32): left, revoked or
   * timed out, it ends on this request. Every successful read is recorded.
   */
  private void supportRequest(SessionUser user, HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    SupportGate gate = support.getIfAvailable();
    var session = gate == null ? Optional.<SupportContext.Session>empty()
        : TenantContext.current().filter(t -> t.equals(user.tenantId())).flatMap(t -> gate.check(user.membershipId(), t));
    if (session.isEmpty()) {
      SecurityContextHolder.clearContext();
      var http = request.getSession(false);
      if (http != null) http.invalidate();
      chain.doFilter(request, response);
      return;
    }
    SupportContext.set(session.get());
    try {
      chain.doFilter(request, response);
      String path = request.getRequestURI();
      if ("GET".equals(request.getMethod()) && response.getStatus() < 400 && path.startsWith("/api/v1/")
          && !path.equals("/api/v1/auth/me") && !path.startsWith("/api/v1/support/")) {
        gate.viewed(session.get(), path);
      }
    } finally {
      SupportContext.clear();
    }
  }
}
