package com.companybrain.supportaccess;

import com.companybrain.access.AccessExplainer;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.net.URI;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * "Could this person open this link?" (ADR 0041 decision 34). Answers yes or no and the sharing rule that decides it, never what is
 * on the page. It runs the product's own access rules as the app's database login, and only while the workspace has given this staff
 * member support access: the one place the console reads through workspace rules rather than its own narrow functions.
 */
@Service
public class PermissionCheck {
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final List<AccessExplainer> explainers;

  PermissionCheck(JdbcClient jdbc, PlatformTransactionManager txManager, List<AccessExplainer> explainers) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.explainers = explainers;
  }

  /** {@code resourceType} and {@code level} are empty when the answer is no or the link isn't one the check knows. */
  public record Answer(boolean allowed, String rule, @Nullable String resourceType, @Nullable String level) {}

  public Answer check(UUID tenantId, UUID staffId, @Nullable String email, @Nullable String link) {
    String address = email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
    if (address.isEmpty() || address.length() > 320 || !address.contains("@")) throw ApiException.badRequest("bad_email", "Enter the person's email address.");
    String path = path(link).orElseThrow(() -> ApiException.badRequest("bad_link", "Paste a link to a project, task or wiki page in this workspace."));
    return TenantContext.callAs(tenantId, () -> tx.execute(s -> {
      boolean granted = jdbc.sql("""
              select exists (select 1 from support_grants where status = 'active' and expires_at > now()
                             and (platform_admin_id is null or platform_admin_id = ?))""")
          .param(staffId).query(Boolean.class).single();
      if (!granted) throw ApiException.forbidden("The workspace hasn't given you support access. Ask for it first.");
      var membership = jdbc.sql("""
              select m.id from memberships m join users u on u.id = m.user_id
              where lower(u.email) = ? and m.status = 'active'""")
          .param(address).query(UUID.class).optional();
      if (membership.isEmpty()) return new Answer(false, "Nobody with that email is an active member or guest of this workspace.", null, null);
      for (var explainer : explainers) {
        var e = explainer.explain(path, membership.get());
        if (e.isPresent()) return new Answer(e.get().allowed(), e.get().rule(), e.get().resourceType(), e.get().level());
      }
      return new Answer(false, "The check knows links to projects, tasks and wiki pages, and this isn't one.", null, null);
    }));
  }

  /** The path of a link, whether pasted whole or as a path. */
  static Optional<String> path(@Nullable String link) {
    if (link == null || link.isBlank() || link.length() > 2000) return Optional.empty();
    try {
      var uri = URI.create(link.strip());
      String p = uri.getPath();
      if (p == null || !p.startsWith("/")) return Optional.empty();
      return Optional.of(p.length() > 1 && p.endsWith("/") ? p.substring(0, p.length() - 1) : p);
    } catch (IllegalArgumentException e) {
      return Optional.empty();
    }
  }
}
