package com.companybrain.shared;

import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

/**
 * Runs background work as one member of the current workspace, with their access and nothing else,
 * as a request from them would. Used by workers that act for someone (a calendar sync for the person
 * who connected the account).
 */
@Component
public class ActingAs {
  private final JdbcClient jdbc;

  ActingAs(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Returns null, running nothing, when they are no longer an active member. */
  public <T> @Nullable T run(UUID membershipId, Supplier<T> work) {
    var user = jdbc.sql("""
         select m.user_id, u.name, u.email from memberships m join users u on u.id = m.user_id
         where m.id = ? and m.status = 'active' and m.kind = 'member'""").param(membershipId)
        .query((rs, n) -> SessionUser.tenantUser(rs.getObject(1, UUID.class), TenantContext.require(), membershipId, rs.getString(2), rs.getString(3)))
        .optional().orElse(null);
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
