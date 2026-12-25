package com.companybrain.tenancy;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The notices this workspace should see now (ADR 0041, stage 4): the platform team's banners, and a fixed one while the workspace is
 * read-only, so everyone knows why changes are refused. Only admins are told how to fix it.
 */
@RestController
@RequestMapping("/api/v1/banners")
class ProductBanners {
  /** {@code dismissible} is false for the read-only notice, which stays while it is true. */
  record ProductBanner(String id, String message, @Schema(allowableValues = {"info", "warning"}) String tone, boolean dismissible, @Nullable String link,
      @Nullable String linkLabel) {}

  private final JdbcClient jdbc;
  private final TenantDirectory tenants;
  private final PermissionService permissions;

  ProductBanners(JdbcClient jdbc, TenantDirectory tenants, PermissionService permissions) {
    this.jdbc = jdbc;
    this.tenants = tenants;
    this.permissions = permissions;
  }

  @GetMapping
  List<ProductBanner> current() {
    UUID id = TenantContext.require();
    var tenant = tenants.findById(id).orElseThrow(() -> ApiException.notFound("Workspace not found."));
    var out = new ArrayList<ProductBanner>();
    if (tenant.readOnly()) {
      boolean admin = CurrentUser.get().filter(u -> u.membershipId() != null)
          .map(u -> permissions.tenantPermissions(Principal.membership(u.membershipId())).contains(Permissions.ORG_MANAGE)).orElse(false);
      boolean trial = "trial".equals(tenant.plan());
      String why = trial ? "This workspace's trial has ended, so it is read-only." : "This workspace is read-only because a payment is late.";
      String next = admin ? (trial ? " Choose a plan to keep working." : " Pay the open invoice to restore full access at once.")
          : " You can still read and export everything. An admin can restore full access.";
      out.add(new ProductBanner("read-only", why + next, "warning", false, admin ? "/admin/billing" : null, admin ? "Open billing" : null));
    }
    jdbc.sql("select id, message, tone, starts_at, ends_at from cb_active_banners(?, ?)").params(id, tenant.plan())
        .query((rs, n) -> new ProductBanner(rs.getObject(1, UUID.class).toString(), rs.getString(2), rs.getString(3), true, null, null)).list()
        .forEach(out::add);
    return out;
  }
}
