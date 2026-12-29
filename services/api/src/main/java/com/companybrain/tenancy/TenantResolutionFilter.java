package com.companybrain.tenancy;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.TenantContext;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Resolves the tenant on every request, before security runs. On a tenant subdomain it comes from the
 * host and goes straight into {@link TenantContext}: unknown subdomains get 404, suspended tenants 403
 * with code tenant_suspended. On the shared address (ADR 0052) it comes from the path,
 * /api/v1/w/<company>/...: this filter only notes which company was asked for ({@link WorkspacePath})
 * and removes the prefix; the identity module's access filter sets the tenant once the session is
 * known, for members only. Behind our own proxy the original host arrives in X-Forwarded-Host.
 */
class TenantResolutionFilter extends OncePerRequestFilter {
  private final TenantDirectory tenants;
  private final CbProperties props;

  TenantResolutionFilter(TenantDirectory tenants, CbProperties props) {
    this.tenants = tenants;
    this.props = props;
  }

  @Override
  protected boolean shouldNotFilter(HttpServletRequest request) {
    String path = request.getRequestURI();
    return path.startsWith("/actuator/") || path.startsWith("/v3/api-docs") || path.startsWith("/swagger-ui");
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    String forwarded = props.trustForwardedHost() ? request.getHeader("X-Forwarded-Host") : null;
    String rawHost = forwarded != null && !forwarded.isBlank() ? forwarded : request.getHeader("Host");
    RequestHost host = RequestHost.classify(rawHost, props.baseDomain(), props.platformSubdomain());
    request.setAttribute(RequestHost.ATTRIBUTE, host);

    if (host.kind() == RequestHost.Kind.UNKNOWN) {
      WorkspacePath.problem(response, 404, "unknown_host", "This address doesn't belong to Company Brain.");
      return;
    }
    String uri = request.getRequestURI();
    boolean support = uri.startsWith(WorkspacePath.SUPPORT_PREFIX) || uri.equals("/api/v1/s");
    if (uri.startsWith(WorkspacePath.PREFIX) || uri.equals("/api/v1/w") || support) {
      String[] parts = host.kind() == RequestHost.Kind.APP ? WorkspacePath.split(uri) : null;
      if (parts == null) {
        // A company named in a form sign-up never allows, or the path form on any other address.
        WorkspacePath.notFound(response);
        return;
      }
      var tenant = tenants.findBySlug(parts[0]).orElse(null);
      // A support session is for one company under one name: after a rename it ends rather than following it.
      String moved = tenant == null && !support ? tenants.movedTo(parts[0]).orElse(null) : null;
      var stripped = new WorkspacePath.Stripped(request, parts[1]);
      stripped.setAttribute(WorkspacePath.ATTRIBUTE, new WorkspacePath(parts[0], tenant, moved, support));
      try {
        chain.doFilter(stripped, response);
      } finally {
        TenantContext.clear();
      }
      return;
    }
    if (host.kind() == RequestHost.Kind.APP && uri.startsWith("/api/v1/integrations/callback/")) {
      String to = WorkspacePath.integrationReturn(uri, request.getParameter("state"), request.getQueryString());
      if (to == null) {
        WorkspacePath.notFound(response);
        return;
      }
      response.sendRedirect(to);
      return;
    }
    if (host.kind() == RequestHost.Kind.TENANT) {
      var tenant = tenants.findBySlug(host.slug()).orElse(null);
      if (tenant == null) {
        String moved = tenants.movedTo(host.slug()).orElse(null);
        if (moved != null) {
          // The web app sends people on to the new address; the old one keeps working this way for 90 days.
          response.setStatus(404);
          response.setContentType("application/problem+json");
          response.getWriter().write("{\"status\":404,\"code\":\"workspace_moved\",\"detail\":\"This workspace has a new address.\",\"location\":\""
              + props.tenantUrl(moved) + "\"}");
          return;
        }
        WorkspacePath.notFound(response);
        return;
      }
      if (WorkspacePath.refuse(tenant, request, response)) return;
      TenantContext.set(tenant.id());
    }
    try {
      chain.doFilter(request, response);
    } finally {
      TenantContext.clear();
    }
  }

  @Configuration(proxyBeanMethods = false)
  static class Registration {
    /** Runs before Spring Security (order -100) so authentication sees the tenant. */
    @Bean
    FilterRegistrationBean<TenantResolutionFilter> tenantResolutionFilter(TenantDirectory tenants, CbProperties props) {
      var bean = new FilterRegistrationBean<>(new TenantResolutionFilter(tenants, props));
      bean.setOrder(Ordered.HIGHEST_PRECEDENCE + 100);
      bean.addUrlPatterns("/*");
      return bean;
    }
  }
}
