package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.DeploymentOnly;
import com.companybrain.tenancy.Licence;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.time.Instant;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Checks the staff member's role on every console request. The role is read from the database each
 * time, so a change applies to the very next request. Closed by default: an endpoint that doesn't
 * say what it needs is refused.
 */
@Configuration(proxyBeanMethods = false)
class StaffGuard implements WebMvcConfigurer, HandlerInterceptor {
  static final Duration FRESH_FOR = Duration.ofMinutes(5);
  private static final String FRESH_AT = "cb.staffCodeAt";

  private final StaffAccounts accounts;
  private final Licence licence;

  StaffGuard(StaffAccounts accounts, Licence licence) {
    this.accounts = accounts;
    this.licence = licence;
  }

  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    // Sign-in, invitations and password reset come before there is a role to check; the security chain covers them.
    registry.addInterceptor(this).addPathPatterns("/api/v1/platform/**").excludePathPatterns("/api/v1/platform/auth/**");
  }

  @Override
  public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
    if (!(handler instanceof HandlerMethod method)) return true;
    var needs = method.getMethodAnnotation(StaffOnly.class);
    if (needs == null) throw ApiException.forbidden("This isn't available.");
    var me = accounts.active(CurrentUser.require().id()).orElseThrow(() -> ApiException.unauthorized("Sign in again."));
    if (!me.role().may(needs.value())) throw ApiException.forbidden("Your role doesn't allow that. Ask an Owner.");
    // After the role, before asking for a code: no code is needed for something this install doesn't have.
    if (DeploymentOnly.Check.missing(method, licence.selfHosted())) throw ApiException.notFound("This isn't part of this installation.");
    if (needs.freshCode() && !fresh(request)) {
      throw new ApiException(HttpStatus.PRECONDITION_REQUIRED, "fresh_code_required", "Enter a code from your authenticator app to continue.");
    }
    return true;
  }

  static void markFresh(HttpServletRequest request) {
    request.getSession(true).setAttribute(FRESH_AT, Instant.now().toEpochMilli());
  }

  private static boolean fresh(HttpServletRequest request) {
    var session = request.getSession(false);
    return session != null && session.getAttribute(FRESH_AT) instanceof Long at
        && Instant.ofEpochMilli(at).plus(FRESH_FOR).isAfter(Instant.now());
  }
}
