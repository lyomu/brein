package com.companybrain.tenancy;

import com.companybrain.access.RoleAdministration;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.organisation.OrgStructure;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.TenantContext;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Creates a tenant with its default organisation and system roles, in one transaction run as the
 * new tenant (so row-level security accepts the inserts). Callers add their own steps, such as
 * creating the owner, through `andThen`, inside the same transaction.
 */
@Service
public class TenantProvisioning {
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final TenantDirectory directory;
  private final OrgStructure org;
  private final RoleAdministration roles;
  private final AuditLog audit;
  private final Outbox outbox;
  private final Licence licence;

  TenantProvisioning(JdbcClient jdbc, TransactionTemplate tx, TenantDirectory directory, OrgStructure org,
      RoleAdministration roles, AuditLog audit, Outbox outbox, Licence licence) {
    this.licence = licence;
    this.jdbc = jdbc;
    this.tx = tx;
    this.directory = directory;
    this.org = org;
    this.roles = roles;
    this.audit = audit;
    this.outbox = outbox;
  }

  public record Provisioned(UUID tenantId, String slug, String name) {}

  public Provisioned provision(String name, String requestedSlug, String plan, Consumer<Provisioned> andThen) {
    licence.requireRoomForOneMore();
    String slug = SlugRules.normalise(requestedSlug);
    String cleanName = name.strip();
    if (cleanName.isEmpty()) throw ApiException.badRequest("invalid_name", "Give the organisation a name.");
    if (directory.slugTaken(slug)) throw ApiException.conflict("subdomain_taken", "That subdomain is already taken.");
    UUID tenantId = UUID.randomUUID();
    var result = new Provisioned(tenantId, slug, cleanName);
    return TenantContext.callAs(tenantId, () -> tx.execute(status -> {
      jdbc.sql("insert into tenants (id, slug, name, plan) values (?, ?, ?, ?)")
          .params(tenantId, slug, cleanName, plan).update();
      // A trial lasts as long as the platform settings say, from today (ADR 0041 decision 22).
      if ("trial".equals(plan)) {
        jdbc.sql("update tenants set trial_ends_at = now() + make_interval(days => (select trial_days from cb_platform_settings())) where id = ?")
            .param(tenantId).update();
      }
      org.createDefaultOrganisation(tenantId, cleanName);
      roles.seedSystemRoles(tenantId);
      audit.record("tenant.created", "tenant", tenantId, Map.of("slug", slug, "name", cleanName));
      outbox.publish("tenant.created", Map.of("tenantId", tenantId, "slug", slug));
      andThen.accept(result);
      return result;
    }));
  }

  /** Platform action: suspend or reactivate. Recorded in the tenant's own audit log. */
  public void setStatus(UUID tenantId, boolean active) {
    var tenant = directory.findById(tenantId).orElseThrow(() -> ApiException.notFound("No such tenant."));
    TenantContext.callAs(tenantId, () -> tx.execute(status -> {
      jdbc.sql("update tenants set status = ?, suspended_at = case when ? then null else now() end where id = ?")
          .params(active ? "active" : "suspended", active, tenantId).update();
      audit.record(active ? "tenant.reactivated" : "tenant.suspended", "tenant", tenantId, Map.of());
      outbox.publish(active ? "tenant.reactivated" : "tenant.suspended", Map.of("tenantId", tenantId));
      return null;
    }));
    directory.evict(tenant.slug());
  }
}
