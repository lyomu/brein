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
 * Resolves the tenant from the host on every request, before security runs, and puts it in
 * {@link TenantContext}. Unknown subdomains get 404; suspended tenants get 403 with code
 * tenant_suspended. Behind our own proxy the original host arrives in X-Forwarded-Host.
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
      problem(response, 404, "unknown_host", "This address doesn't belong to Company Brain.");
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
        problem(response, 404, "unknown_tenant", "There's no organisation at this address.");
        return;
      }
      // The payment provider's signed events still arrive, so paying restores a workspace suspended for a late payment.
      if (!tenant.active() && !request.getRequestURI().startsWith("/api/v1/webhooks/billing")) {
        problem(response, 403, "tenant_suspended", "This organisation is suspended. Contact Company Brain support.");
        return;
      }
      if (tenant.readOnly() && ReadOnlyMode.refuses(request.getMethod(), request.getRequestURI())) {
        // Same wording as the read-only notice (ProductBanners): a trial never pays, so on the trial plan it has ended.
        problem(response, 403, "workspace_read_only", "trial".equals(tenant.plan())
            ? "This workspace's trial has ended, so it is read-only. You can still read and export. An owner can choose a plan in Billing."
            : "This workspace is read-only because a payment is late. You can still read, export and pay. An owner can settle it in Billing.");
        return;
      }
      TenantContext.set(tenant.id());
    }
    try {
      chain.doFilter(request, response);
    } finally {
      TenantContext.clear();
    }
  }

  private static void problem(HttpServletResponse response, int status, String code, String detail) throws IOException {
    response.setStatus(status);
    response.setContentType("application/problem+json");
    response.getWriter().write("{\"status\":" + status + ",\"code\":\"" + code + "\",\"detail\":\"" + detail + "\"}");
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
