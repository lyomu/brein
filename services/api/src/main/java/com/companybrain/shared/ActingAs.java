package com.companybrain.shared;

import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Runs background work as one member of the current workspace, with their access and nothing else,
 * as a request from them would. Used by workers that act for someone (a calendar sync for the person
 * who connected the account).
 */
@Component
public class ActingAs {
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;

  ActingAs(JdbcClient jdbc, PlatformTransactionManager tm) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(tm);
    this.tx.setReadOnly(true);
  }

  /** Returns null, running nothing, when they are no longer an active member. */
  @Nullable
  public <T> T run(UUID membershipId, Supplier<T> work) {
    // in a transaction, so row-level security knows the workspace
    var user = tx.execute(s -> jdbc.sql("""
         select m.user_id, u.name, u.email from memberships m join users u on u.id = m.user_id
         where m.id = ? and m.status = 'active' and m.kind = 'member'""").param(membershipId)
        .query((rs, n) -> SessionUser.tenantUser(rs.getObject(1, UUID.class), TenantContext.require(), membershipId, rs.getString(2), rs.getString(3)))
        .optional().orElse(null));
    if (user == null) return null;
    var previous = SecurityContextHolder.getContext();
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(user, null, List.of()));
    SecurityContextHolder.setContext(context);
    try {
      return work.get();
    } finally {
      SecurityContextHolder.setContext(previous);
    }
  }
}
