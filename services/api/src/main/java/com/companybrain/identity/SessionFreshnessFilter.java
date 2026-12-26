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
  private final ObjectProvider<WorkspaceSettings> settings;
  private final Users users;
  private final com.companybrain.shared.CbProperties props;

  SessionFreshnessFilter(Memberships memberships, ObjectProvider<StaffSessions> staff, DailyActivity activity, ObjectProvider<SupportGate> support,
      ObjectProvider<WorkspaceSettings> settings, Users users, com.companybrain.shared.CbProperties props) {
    this.memberships = memberships;
    this.staff = staff;
    this.activity = activity;
    this.support = support;
    this.settings = settings;
    this.users = users;
    this.props = props;
  }

  /** Set on a session that signed in through single sign-on: the identity provider owns the second step. */
  static final String VIA_SSO = "cb.viaSso";
  private static final String MFA_OK = "cb.mfaOk";
  private static final String LAST_SEEN = "cb.lastSeen";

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
      } else if (user.isTenantUser() && user.tenantId().equals(TenantContext.current().orElse(null))) {
        if (!workspacePolicy(user, signedIn, request, response, chain)) return;
        TenantContext.current().ifPresent(t -> activity.mark(t, user.membershipId()));
      }
    }
    chain.doFilter(request, response);
  }

  /**
   * The workspace's security policy (ADR 0033 update). Returns false when it has answered the request itself.
   * A session past its length, idle too long or started before "sign everyone out" simply ends; a request from
   * outside the IP allow list ends the session and is refused; a person without a second step, once the owner
   * requires one and the grace date has passed, may only reach sign-in and two-step setup until they turn it on.
   */
  private boolean workspacePolicy(SessionUser user, Instant signedIn, HttpServletRequest request, HttpServletResponse response,
      FilterChain chain) throws IOException {
    var provider = settings.getIfAvailable();
    if (provider == null) return true;
    var policy = provider.policy();
    var session = request.getSession(false);
    Instant now = Instant.now();
    boolean expired = signedIn.plus(java.time.Duration.ofHours(policy.sessionHours())).isBefore(now)
        || (policy.sessionsRevokedAt() != null && signedIn.isBefore(policy.sessionsRevokedAt()));
    if (!expired && session != null && policy.idleMinutes() != null && session.getAttribute(LAST_SEEN) instanceof Long last) {
      expired = Instant.ofEpochMilli(last).plus(java.time.Duration.ofMinutes(policy.idleMinutes())).isBefore(now);
    }
    if (expired) {
      SecurityContextHolder.clearContext();
      if (session != null) session.invalidate();
      return true;
    }
    if (!IpRules.allowed(policy.ipAllow(), IpRules.clientIp(request, props))) {
      SecurityContextHolder.clearContext();
      if (session != null) session.invalidate();
      SecurityConfig.problem(response, 403, "ip_not_allowed", "This workspace only allows sign-in from its office network.");
      return false;
    }
    if (session != null) {
      session.setAttribute(LAST_SEEN, now.toEpochMilli());
      int idle = policy.idleMinutes() == null ? Integer.MAX_VALUE : policy.idleMinutes() * 60;
      session.setMaxInactiveInterval(Math.min(idle, policy.sessionHours() * 3600));
    }
    if (policy.mfaEnforcedNow() && fullSession() && !mfaSatisfied(user, session) && !reachableWithoutMfa(request)) {
      SecurityConfig.problem(response, 403, "mfa_required", "This workspace requires two-step verification. Turn it on to continue.");
      return false;
    }
    return true;
  }

  private static boolean fullSession() {
    var auth = SecurityContextHolder.getContext().getAuthentication();
    return auth != null && auth.getAuthorities().stream().anyMatch(a -> com.companybrain.shared.Authorities.TENANT_USER.equals(a.getAuthority()));
  }

  private boolean mfaSatisfied(SessionUser user, jakarta.servlet.http.HttpSession session) {
    if (session != null && (Boolean.TRUE.equals(session.getAttribute(VIA_SSO)) || Boolean.TRUE.equals(session.getAttribute(MFA_OK)))) return true;
    boolean on = users.findById(user.id()).map(Users.User::mfaEnabled).orElse(false);
    if (on && session != null) session.setAttribute(MFA_OK, true);
    return on;
  }

  /** Sign-in, the person's own account calls (including two-step setup) and the logo in the menu. */
  private static boolean reachableWithoutMfa(HttpServletRequest request) {
    String path = request.getRequestURI();
    if (path.startsWith("/api/v1/auth/")) return true;
    return "GET".equals(request.getMethod()) && (path.equals("/api/v1/workspace/settings") || path.equals("/api/v1/workspace/logo"));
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
