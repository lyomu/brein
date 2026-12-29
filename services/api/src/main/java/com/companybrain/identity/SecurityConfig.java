package com.companybrain.identity;

import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;

import com.companybrain.shared.Authorities;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.RequestHost;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Objects;
import java.util.function.Predicate;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.DelegatingPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;

/**
 * Session-cookie security for the API.
 *
 * <ul>
 *   <li>Sessions live in Redis (Spring Session); the cookie is HttpOnly, SameSite=Lax and has no
 *       Domain attribute, so it belongs to one subdomain only.
 *   <li>CSRF uses the SPA pattern: a readable XSRF-TOKEN cookie echoed in the X-XSRF-TOKEN header.
 *   <li>A tenant session is only valid on the subdomain of the tenant it was created for, or on the
 *       shared address for that tenant's path once its membership is checked (ADR 0052); a
 *       platform-admin session only on the platform host.
 * </ul>
 */
@Configuration(proxyBeanMethods = false)
class SecurityConfig {

  @Bean
  SecurityContextRepository securityContextRepository() {
    return new HttpSessionSecurityContextRepository();
  }

  @Bean
  PasswordEncoder passwordEncoder() {
    var encoders = new java.util.HashMap<String, PasswordEncoder>();
    encoders.put("argon2", Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8());
    // Keeps older formats verifiable if hashes are ever imported.
    var legacy = (DelegatingPasswordEncoder) PasswordEncoderFactories.createDelegatingPasswordEncoder();
    var delegating = new DelegatingPasswordEncoder("argon2", encoders);
    delegating.setDefaultPasswordEncoderForMatches(legacy);
    return delegating;
  }

  @Bean
  SecurityFilterChain api(HttpSecurity http, SecurityContextRepository contexts, Memberships memberships,
      org.springframework.beans.factory.ObjectProvider<StaffSessions> staff, DailyActivity activity,
      org.springframework.beans.factory.ObjectProvider<SupportGate> support, org.springframework.beans.factory.ObjectProvider<WorkspaceSettings> settings,
      Users users, com.companybrain.shared.CbProperties props, com.companybrain.tenancy.TenantDirectory tenants,
      @org.springframework.beans.factory.annotation.Value("${cb.metrics-token:}") String metricsToken) throws Exception {
    http
        .csrf(csrf -> {
          csrf.spa();
          csrf.ignoringRequestMatchers("/api/v1/webhooks/**", "/api/v1/scim/**", "/api/v1/auth/sso/saml/acs");
        })
        .securityContext(c -> c.securityContextRepository(contexts))
        // The shared address: the company in the path counts only for its active members (ADR 0052). It needs the
        // session loaded, and runs before the session rules so they see the tenant it sets.
        .addFilterAfter(new WorkspaceAccessFilter(memberships, tenants),
            org.springframework.security.web.context.SecurityContextHolderFilter.class)
        .addFilterAfter(new SessionFreshnessFilter(memberships, staff, activity, support, settings, users, props),
            WorkspaceAccessFilter.class)
        .formLogin(AbstractHttpConfigurer::disable)
        .httpBasic(AbstractHttpConfigurer::disable)
        .logout(AbstractHttpConfigurer::disable)
        .requestCache(AbstractHttpConfigurer::disable)
        .exceptionHandling(e -> e
            .authenticationEntryPoint((req, res, ex) -> problem(res, 401, "unauthorized", "Sign in to continue."))
            .accessDeniedHandler((req, res, ex) -> problem(res, 403, "forbidden", "You don't have access to this.")))
        .authorizeHttpRequests(a -> a
            .requestMatchers("/actuator/health/**", "/v3/api-docs/**", "/swagger-ui/**").permitAll()
            // Prometheus scrapes with a bearer token from the environment; with no token set the endpoint is closed
            .requestMatchers("/actuator/prometheus").access((auth, ctx) -> new org.springframework.security.authorization.AuthorizationDecision(
                !metricsToken.isBlank() && java.security.MessageDigest.isEqual(
                    ("Bearer " + metricsToken).getBytes(java.nio.charset.StandardCharsets.UTF_8),
                    String.valueOf(ctx.getRequest().getHeader("Authorization")).getBytes(java.nio.charset.StandardCharsets.UTF_8))))
            // Service metrics are for platform operators only
            .requestMatchers("/actuator/metrics/**", "/actuator/metrics").access(platformSession(Authorities.PLATFORM_ADMIN))
            // Tenant sign-in and invitations
            .requestMatchers(GET, "/api/v1/auth/csrf", "/api/v1/auth/me", "/api/v1/auth/account", "/api/v1/auth/subdomains/*").permitAll()
            .requestMatchers(POST, "/api/v1/auth/signup", "/api/v1/auth/login", "/api/v1/auth/handoff",
                "/api/v1/auth/logout", "/api/v1/auth/password/forgot", "/api/v1/auth/password/reset").permitAll()
            .requestMatchers(POST, "/api/v1/webhooks/**").permitAll()
            .requestMatchers(GET, "/api/v1/public/signup", "/api/v1/public/terms").permitAll()
            .requestMatchers(POST, "/api/v1/public/abuse-reports").permitAll()
            .requestMatchers("/api/v1/public/events/*").permitAll()
            .requestMatchers(GET, "/api/v1/auth/sso/status", "/api/v1/auth/sso/start", "/api/v1/auth/sso/callback", "/api/v1/auth/sso/discover",
                "/api/v1/auth/sso/saml/metadata", "/api/v1/auth/sso/finish").permitAll()
            // The SAML provider posts its signed answer from its own site; the answer itself is the credential.
            .requestMatchers(POST, "/api/v1/auth/sso/saml/acs").permitAll()
            .requestMatchers("/api/v1/scim/**").permitAll()
            .requestMatchers("/api/v1/invitations/*/preview", "/api/v1/invitations/*/accept").permitAll()
            .requestMatchers(POST, "/api/v1/auth/mfa/verify").access(anyOf(tenantSession(Authorities.MFA_PENDING), personSession(Authorities.MFA_PENDING)))
            // The shared address: a signed-in person opens a company (ADR 0052)
            .requestMatchers(POST, "/api/v1/auth/open").access(personSession(Authorities.PERSON))
            // Platform admin
            .requestMatchers(GET, "/api/v1/platform/auth/me").permitAll()
            .requestMatchers(POST, "/api/v1/platform/auth/login", "/api/v1/platform/auth/logout",
                "/api/v1/platform/auth/password/forgot", "/api/v1/platform/auth/password/reset", "/api/v1/platform/auth/invitations/accept").permitAll()
            // Opening an export link asks for an owner's own password and code (it works while the workspace is suspended)
            .requestMatchers(POST, "/api/v1/export-links/open").permitAll()
            // A support session starts from a one-time link the console made (ADR 0041 decision 31)
            .requestMatchers(POST, "/api/v1/support/enter").permitAll()
            .requestMatchers(POST, "/api/v1/platform/auth/mfa/verify").access(platformSession(Authorities.MFA_PENDING))
            .requestMatchers(POST, "/api/v1/platform/auth/mfa/setup", "/api/v1/platform/auth/mfa/enable")
                .access(platformSession(Authorities.MFA_SETUP_REQUIRED))
            .requestMatchers("/api/v1/platform/**").access(platformSession(Authorities.PLATFORM_ADMIN))
            // Everything else is tenant content: for people in the workspace, or for a support session only where its list allows
            .requestMatchers("/api/v1/**").access(anyOf(tenantSession(Authorities.TENANT_USER), supportSession(support)))
            .anyRequest().denyAll());
    return http.build();
  }

  /**
   * Signed in to this tenant with the given authority: the one the subdomain resolved to, or on the shared
   * address the one in the path, once {@link WorkspaceAccessFilter} has checked the membership.
   */
  static AuthorizationManager<RequestAuthorizationContext> tenantSession(String authority) {
    return (authentication, context) -> decide(authentication.get(), authority, user ->
        user.isTenantUser()
            && (RequestHost.of(context.getRequest()).kind() == RequestHost.Kind.TENANT
                || com.companybrain.tenancy.WorkspacePath.opened(context.getRequest()))
            && Objects.equals(TenantContext.current().orElse(null), user.tenantId()));
  }

  /**
   * A person signed in on the shared address, asking about their account rather than a company: app.<domain>, with no
   * company in the path (ADR 0052).
   */
  static AuthorizationManager<RequestAuthorizationContext> personSession(String authority) {
    return (authentication, context) -> decide(authentication.get(), authority, user ->
        user.isPerson()
            && RequestHost.of(context.getRequest()).kind() == RequestHost.Kind.APP
            && com.companybrain.tenancy.WorkspacePath.of(context.getRequest()) == null);
  }

  /**
   * A support session, on its workspace's host, making a request on the support list for the areas the workspace opened (ADR 0041
   * decision 31). The session itself was checked against the database earlier in this request.
   */
  static AuthorizationManager<RequestAuthorizationContext> supportSession(org.springframework.beans.factory.ObjectProvider<SupportGate> support) {
    return (authentication, context) -> decide(authentication.get(), Authorities.SUPPORT, user -> {
      SupportGate gate = support.getIfAvailable();
      var request = context.getRequest();
      return gate != null && user.isSupport()
          && (RequestHost.of(request).kind() == RequestHost.Kind.TENANT || com.companybrain.tenancy.WorkspacePath.support(request))
          && Objects.equals(TenantContext.current().orElse(null), user.tenantId())
          && com.companybrain.shared.SupportContext.current()
              .filter(s -> s.id().equals(user.membershipId()))
              .map(s -> gate.allows(request.getMethod(), request.getRequestURI(), s)).orElse(false);
    });
  }

  @SafeVarargs
  static AuthorizationManager<RequestAuthorizationContext> anyOf(AuthorizationManager<RequestAuthorizationContext>... managers) {
    return (authentication, context) -> {
      for (var m : managers) {
        var d = m.authorize(authentication, context);
        if (d != null && d.isGranted()) return new AuthorizationDecision(true);
      }
      return new AuthorizationDecision(false);
    };
  }

  /** Signed in as a platform admin, on the platform host. */
  static AuthorizationManager<RequestAuthorizationContext> platformSession(String authority) {
    return (authentication, context) -> decide(authentication.get(), authority, user ->
        user.kind() == SessionUser.Kind.PLATFORM_ADMIN
            && RequestHost.of(context.getRequest()).kind() == RequestHost.Kind.PLATFORM);
  }

  private static AuthorizationDecision decide(Authentication auth, String authority, Predicate<SessionUser> bound) {
    if (auth == null || !auth.isAuthenticated() || !(auth.getPrincipal() instanceof SessionUser user)) {
      return new AuthorizationDecision(false);
    }
    boolean has = auth.getAuthorities().stream().anyMatch(a -> authority.equals(a.getAuthority()));
    return new AuthorizationDecision(has && bound.test(user));
  }

  static void problem(HttpServletResponse res, int status, String code, String detail) throws java.io.IOException {
    res.setStatus(status);
    res.setContentType("application/problem+json");
    res.getWriter().write("{\"status\":" + status + ",\"code\":\"" + code + "\",\"detail\":\"" + detail + "\"}");
  }
}
