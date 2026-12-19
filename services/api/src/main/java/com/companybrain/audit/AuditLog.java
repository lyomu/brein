package com.companybrain.audit;

import com.companybrain.shared.Nullable;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes audit entries in the caller's transaction, so an entry exists exactly when the change it
 * describes was committed. The database grants the API insert and select only.
 */
@Service
public class AuditLog {
  private final JdbcClient jdbc;
  private final JsonMapper json;

  AuditLog(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  public record Entry(
      UUID id, OffsetDateTime occurredAt, String actorType, @Nullable String actorName, String action,
      @Nullable String targetType, @Nullable String targetId, String details) {}

  /** Records an action by whoever is signed in (a person or a platform admin), or the system. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void record(String action, String targetType, Object targetId, Map<String, ?> details) {
    SessionUser actor = CurrentUser.get().orElse(null);
    String actorType = actor == null ? "system" : actor.isTenantUser() ? "user" : "platform";
    recordAs(actorType, actor == null ? null : actor.id(), actor == null ? null : actor.name(), action, targetType, targetId, details);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void recordAs(String actorType, UUID actorId, String actorName, String action, String targetType, Object targetId,
      Map<String, ?> details) {
    jdbc.sql("""
            insert into audit_log (id, tenant_id, actor_type, actor_id, actor_name, action, target_type, target_id, details)
            values (?, ?, ?, ?, ?, ?, ?, ?, cast(? as jsonb))""")
        .params(UUID.randomUUID(), TenantContext.require(), actorType, actorId, actorName, action, targetType,
            targetId == null ? null : targetId.toString(), json.writeValueAsString(details == null ? Map.of() : details))
        .update();
  }

  @Transactional(readOnly = true)
  public List<Entry> recent(int limit) {
    return find(limit, null, null, null);
  }

  /**
   * Newest first, optionally only actions starting with a prefix ("expense."), by an actor whose
   * name contains some text, and older than a moment (the way to page back through history).
   */
  @Transactional(readOnly = true)
  public List<Entry> find(int limit, @Nullable String actionPrefix, @Nullable String actor, @Nullable OffsetDateTime before) {
    String prefix = actionPrefix == null || actionPrefix.isBlank() ? null
        : actionPrefix.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    String who = actor == null || actor.isBlank() ? null
        : "%" + actor.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    return jdbc.sql("""
            select id, occurred_at, actor_type, actor_name, action, target_type, target_id, details::text
            from audit_log
            where (cast(:prefix as text) is null or action like cast(:prefix as text))
              and (cast(:who as text) is null or actor_name ilike cast(:who as text))
              and (cast(:before as timestamptz) is null or occurred_at < cast(:before as timestamptz))
            order by occurred_at desc limit :limit""")
        .param("prefix", prefix).param("who", who).param("before", before).param("limit", Math.min(Math.max(limit, 1), 500))
        .query((rs, n) -> new Entry(rs.getObject(1, UUID.class), rs.getObject(2, OffsetDateTime.class), rs.getString(3),
            rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8)))
        .list();
  }
}
