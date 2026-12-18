package com.companybrain.ai;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.TenantContext;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Which providers a workspace allows. A self-hosted customer can limit it to their own server so
 * no text goes to a hosted vendor. With no policy, every configured provider is allowed.
 */
@Service
public class AiPolicy {
  private static final Pattern PROVIDER_ID = Pattern.compile("[a-z0-9][a-z0-9-]{0,39}");

  private final JdbcClient jdbc;
  private final AuditLog audit;

  AiPolicy(JdbcClient jdbc, AuditLog audit) {
    this.jdbc = jdbc;
    this.audit = audit;
  }

  /** The providers the workspace allows, or empty when it has not limited them. */
  @Transactional(readOnly = true)
  public Optional<Set<String>> allowedProviders() {
    return jdbc.sql("select allowed_providers from ai_policy where tenant_id = ?")
        .param(TenantContext.require())
        .query((rs, n) -> (Object) rs.getArray(1).getArray())
        .optional()
        .map(array -> {
          var out = new LinkedHashSet<String>();
          for (Object o : (Object[]) array) out.add((String) o);
          return Set.copyOf(out);
        });
  }

  /** Limits the workspace to these providers; null lifts the limit. An empty list turns AI off for it. */
  @Transactional
  public void setAllowedProviders(List<String> providers, UUID byMembership) {
    UUID tenant = TenantContext.require();
    if (providers == null) {
      jdbc.sql("delete from ai_policy where tenant_id = ?").param(tenant).update();
      audit.record("ai.policy.clear", "tenant", tenant, Map.of());
      return;
    }
    var clean = new LinkedHashSet<String>();
    for (String p : providers) {
      String id = p == null ? "" : p.strip().toLowerCase();
      if (!PROVIDER_ID.matcher(id).matches()) throw ApiException.badRequest("invalid_provider", "'" + id + "' is not a provider id.");
      clean.add(id);
    }
    jdbc.sql("""
            insert into ai_policy (tenant_id, allowed_providers, updated_by) values (?, string_to_array(?, ','), ?)
            on conflict (tenant_id) do update
              set allowed_providers = excluded.allowed_providers, updated_by = excluded.updated_by, updated_at = now()""")
        .params(tenant, String.join(",", clean), byMembership).update();
    audit.record("ai.policy.update", "tenant", tenant, Map.of("allowedProviders", List.copyOf(clean)));
  }
}
