package com.companybrain.tenancy;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.DeploymentOnly;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Answers 404 for an endpoint outside the console that isn't part of this deployment (ADR 0043), such as support access
 * on a self-hosted install. The console's own endpoints are checked by the staff guard, after the staff member's role.
 */
@Configuration(proxyBeanMethods = false)
class DeploymentGuard implements WebMvcConfigurer, HandlerInterceptor {
  private final Licence licence;

  DeploymentGuard(Licence licence) {
    this.licence = licence;
  }

  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(this).addPathPatterns("/api/v1/**").excludePathPatterns("/api/v1/platform/**");
  }

  @Override
  public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
    if (DeploymentOnly.Check.missing(handler, licence.selfHosted())) throw ApiException.notFound("This isn't part of this installation.");
    return true;
  }
}
