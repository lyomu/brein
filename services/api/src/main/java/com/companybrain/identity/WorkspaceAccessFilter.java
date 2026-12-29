package com.companybrain.identity;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.tenancy.WorkspacePath;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * On the shared address (ADR 0052) the company in the path is a request, never proof. Runs inside the
 * security chain once the session is known, before anything else answers. The tenant is set only when the
 * signed-in person has opened that company in this session ({@link CompanySessions}) and is still an
 * active member there, checked in the database under that company's row-level security on every request;
 * the request then runs as that company's member, for this request only. Callers that prove themselves
 * ({@link WorkspacePath#isMachine}) skip the membership check. Everyone else gets exactly the answer for a
 * company that doesn't exist, before anything is said about its state (suspended, read-only, moved).
 */
class WorkspaceAccessFilter extends OncePerRequestFilter {
  private final Memberships memberships;
  private final TenantDirectory tenants;

  WorkspaceAccessFilter(Memberships memberships, TenantDirectory tenants) {
    this.memberships = memberships;
    this.tenants = tenants;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    var path = WorkspacePath.of(request);
    if (path == null) {
      chain.doFilter(request, response);
      return;
    }
    var tenant = path.tenant();
    if (path.support()) {
      supportRequest(tenant, request, response, chain);
      return;
    }
    if (WorkspacePath.isMachine(request.getRequestURI())) {
      if (tenant == null) {
        WorkspacePath.notFound(response);
        return;
      }
      TenantContext.set(tenant.id());
      if (WorkspacePath.refuse(tenant, request, response)) return;
      chain.doFilter(request, response);
      return;
    }
    // A company that moved is still the same company to its members: find it under its new name.
    var target = tenant != null ? tenant : path.movedTo() == null ? null : tenants.findBySlug(path.movedTo()).orElse(null);
    var person = CompanySessions.person();
    var opened = target == null || person == null ? null : CompanySessions.opened(request, target.id());
    if (opened == null) {
      WorkspacePath.notFound(response);
      return;
    }
    TenantContext.set(target.id());
    boolean active = memberships.findById(opened.membershipId()).filter(m -> "active".equals(m.status())).isPresent();
    if (!active) {
      // No longer a member here: this company closes, the others stay open.
      CompanySessions.close(request, target.id());
      TenantContext.clear();
      WorkspacePath.notFound(response);
      return;
    }
    if (tenant == null) {
      WorkspacePath.moved(response, target.slug());
      return;
    }
    if (WorkspacePath.refuse(tenant, request, response)) return;
    request.setAttribute(CompanySessions.PERSON_AUTH, SecurityContextHolder.getContext().getAuthentication());
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(CompanySessions.memberFor(person, opened));
    SecurityContextHolder.setContext(context);
    request.setAttribute(WorkspacePath.OPENED, Boolean.TRUE);
    chain.doFilter(request, response);
  }

  /**
   * A support session's path (ADR 0052 point 9): only the console's one-time link, or the support session made for this
   * very company, gets past. Anyone else, members included, gets the answer for a company that doesn't exist. Which
   * operations the session may then call is decided by security, from the areas the company opened.
   */
  private static void supportRequest(@com.companybrain.shared.Nullable TenantDirectory.Tenant tenant, HttpServletRequest request,
      HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
    var user = com.companybrain.shared.CurrentUser.get().orElse(null);
    boolean entering = "/api/v1/support/enter".equals(request.getRequestURI());
    if (tenant == null || !(entering || (user != null && user.isSupport() && tenant.id().equals(user.tenantId())))) {
      WorkspacePath.notFound(response);
      return;
    }
    TenantContext.set(tenant.id());
    if (WorkspacePath.refuse(tenant, request, response)) return;
    chain.doFilter(request, response);
  }
}
