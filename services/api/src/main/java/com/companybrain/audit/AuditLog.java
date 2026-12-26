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
  private final AuditNames names;

  AuditLog(JdbcClient jdbc, JsonMapper json, AuditNames names) {
    this.jdbc = jdbc;
    this.json = json;
    this.names = names;
  }

  /**
   * One audit row. targetName and targetLink name the record and say where it opens, when it is a kind an auditor
   * may see by name; names maps the ids written in details to names, so the row reads in words.
   */
  public record Entry(
      UUID id, OffsetDateTime occurredAt, String actorType, @Nullable String actorName, String action,
      @Nullable String targetType, @Nullable String targetId, String details, @Nullable UUID actorMembershipId,
      @Nullable String targetName, @Nullable String targetLink, Map<String, String> names) {}

  /** The filters an auditor can use; all optional. */
  public record Filter(@Nullable String actionPrefix, @Nullable String actor, @Nullable UUID actorMembershipId,
      @Nullable String targetType, @Nullable OffsetDateTime from, @Nullable OffsetDateTime to, @Nullable OffsetDateTime before) {
    public static final Filter NONE = new Filter(null, null, null, null, null, null, null);
  }

  /** An area of the log (the part of the action before the first dot) and how many rows it has. */
  public record AuditArea(String key, int count) {}

  /** Records an action by whoever is signed in (a person or a platform admin), or the system. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void record(String action, String targetType, Object targetId, Map<String, ?> details) {
    SessionUser actor = CurrentUser.get().orElse(null);
    String actorType = actor == null ? "system" : actor.isTenantUser() ? "user" : "platform";
    recordAs(actorType, actor == null ? null : actor.id(), actor == null ? null : actor.name(), action, targetType, targetId, details);
  }

  /** For a read that must leave a trace (an export) and has no change of its own to ride along with. */
  @Transactional
  public void recordOnItsOwn(String action, String targetType, Object targetId, Map<String, ?> details) {
    record(action, targetType, targetId, details);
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
    return find(Math.min(Math.max(limit, 1), 500), new Filter(actionPrefix, actor, null, null, null, null, before));
  }

  /** Newest first, filtered, with names filled in. At most 5,000 rows (for an export); a page asks for fewer. */
  @Transactional(readOnly = true)
  public List<Entry> find(int limit, Filter f) {
    String prefix = f.actionPrefix() == null || f.actionPrefix().isBlank() ? null : like(f.actionPrefix().strip()) + "%";
    String who = f.actor() == null || f.actor().isBlank() ? null : "%" + like(f.actor().strip()) + "%";
    record Raw(UUID id, OffsetDateTime at, String actorType, String actorName, String action, String targetType, String targetId,
        String details, UUID actorMembership) {}
    var rows = jdbc.sql("""
            select a.id, a.occurred_at, a.actor_type, a.actor_name, a.action, a.target_type, a.target_id, a.details::text, m.id
            from audit_log a
            left join memberships m on a.actor_type = 'user' and m.user_id = a.actor_id
            where (cast(:prefix as text) is null or a.action like cast(:prefix as text))
              and (cast(:who as text) is null or a.actor_name ilike cast(:who as text))
              and (cast(:actorMembership as uuid) is null or m.id = cast(:actorMembership as uuid))
              and (cast(:targetType as text) is null or a.target_type = cast(:targetType as text))
              and (cast(:from as timestamptz) is null or a.occurred_at >= cast(:from as timestamptz))
              and (cast(:to as timestamptz) is null or a.occurred_at < cast(:to as timestamptz))
              and (cast(:before as timestamptz) is null or a.occurred_at < cast(:before as timestamptz))
            order by a.occurred_at desc, a.id desc limit :limit""")
        .param("prefix", prefix).param("who", who).param("actorMembership", f.actorMembershipId())
        .param("targetType", f.targetType() == null || f.targetType().isBlank() ? null : f.targetType())
        .param("from", f.from()).param("to", f.to()).param("before", f.before()).param("limit", Math.min(Math.max(limit, 1), 5000))
        .query((rs, n) -> new Raw(rs.getObject(1, UUID.class), rs.getObject(2, OffsetDateTime.class), rs.getString(3),
            rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8), rs.getObject(9, UUID.class)))
        .list();
    // One lookup per kind of target, and one pass over the ids in the details.
    var targets = new java.util.HashMap<String, Map<String, String>>();
    rows.stream().filter(r -> r.targetType() != null && r.targetId() != null)
        .collect(java.util.stream.Collectors.groupingBy(Raw::targetType, java.util.stream.Collectors.mapping(Raw::targetId, java.util.stream.Collectors.toSet())))
        .forEach((type, ids) -> targets.put(type, names.names(type, ids)));
    var detailIds = new java.util.HashSet<String>();
    for (var r : rows) detailIds.addAll(AuditNames.idsIn(r.details()));
    var detailNames = names.detailNames(detailIds);
    return rows.stream().map(r -> {
      var own = new java.util.TreeMap<String, String>();
      for (String id : AuditNames.idsIn(r.details())) if (detailNames.containsKey(id)) own.put(id, detailNames.get(id));
      String targetName = r.targetType() == null || r.targetId() == null ? null
          : targets.getOrDefault(r.targetType(), Map.of()).get(r.targetId().toLowerCase(java.util.Locale.ROOT));
      return new Entry(r.id(), r.at(), r.actorType(), r.actorName(), r.action(), r.targetType(), r.targetId(), r.details(), r.actorMembership(),
          targetName, targetName == null ? null : AuditNames.link(r.targetType(), r.targetId()), own);
    }).toList();
  }

  /** The areas present in this workspace's log, busiest first, for the area filter. */
  @Transactional(readOnly = true)
  public List<AuditArea> areas() {
    return jdbc.sql("select split_part(action, '.', 1), count(*) from audit_log group by 1 order by 2 desc, 1")
        .query((rs, n) -> new AuditArea(rs.getString(1), rs.getInt(2))).list();
  }

  /** The kinds of record present in this workspace's log, for the record filter. */
  @Transactional(readOnly = true)
  public List<String> targetTypes() {
    return jdbc.sql("select distinct target_type from audit_log where target_type is not null order by 1").query(String.class).list();
  }

  private static String like(String s) {
    return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
  }
}
