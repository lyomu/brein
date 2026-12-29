package com.companybrain.identity;

import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.tenancy.WorkspacePath;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * On the shared address (ADR 0052) the company in the path is a request, never proof. Runs inside the
 * security chain once the session is known, before anything else answers: the tenant is set only for
 * someone signed in to that company who is still an active member there (checked in the database under
 * that company's row-level security, on every request), or for a caller that proves itself
 * ({@link WorkspacePath#isMachine}). Everyone else gets exactly the answer for a company that doesn't
 * exist, before anything is said about its state (suspended, read-only, moved).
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
    if (target == null || !activeMember(target)) {
      WorkspacePath.notFound(response);
      return;
    }
    if (tenant == null) {
      WorkspacePath.moved(response, target.slug());
      return;
    }
    if (WorkspacePath.refuse(tenant, request, response)) return;
    request.setAttribute(WorkspacePath.OPENED, Boolean.TRUE);
    chain.doFilter(request, response);
  }

  /**
   * Whether this session's person is signed in to this company and still an active member of it. Support
   * sessions move to their own address in step 5, so they don't count here. Leaves the tenant set when true.
   */
  private boolean activeMember(TenantDirectory.Tenant target) {
    var user = CurrentUser.get().filter(SessionUser::isTenantUser).orElse(null);
    if (user == null || !target.id().equals(user.tenantId())) return false;
    TenantContext.set(target.id());
    boolean active = memberships.findById(user.membershipId()).filter(m -> "active".equals(m.status())).isPresent();
    if (!active) TenantContext.clear();
    return active;
  }
}
