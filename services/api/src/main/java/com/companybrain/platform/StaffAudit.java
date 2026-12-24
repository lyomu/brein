package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import tools.jackson.databind.json.JsonMapper;

/** What the platform team did, to whom, why and from where. Rows are never changed, and outlive a deleted workspace. */
@Service
class StaffAudit {
  record StaffAuditEntry(UUID id, OffsetDateTime occurredAt, String actorName, @Nullable String actorRole, String action, @Nullable UUID workspaceId,
      @Nullable String workspaceSlug, @Nullable String workspaceName, @Nullable String target, @Nullable String reason, @Nullable String before,
      @Nullable String after, @Nullable String ip) {}

  record Workspace(UUID id, String slug, String name) {}

  /** Who is acting; for steps before or outside a normal session, such as a failed sign-in. */
  record Actor(@Nullable UUID id, String name, @Nullable String role) {}

  private static final JsonMapper JSON = JsonMapper.builder().build();
  private final PlatformDb db;
  private final StaffAccounts accounts;
  private final CbProperties props;

  StaffAudit(PlatformDb db, StaffAccounts accounts, CbProperties props) {
    this.db = db;
    this.accounts = accounts;
    this.props = props;
  }

  /** A reason someone can understand later. */
  static String reason(@Nullable String raw) {
    String r = raw == null ? "" : raw.strip();
    if (r.length() < 5) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    if (r.length() > 500) throw ApiException.badRequest("reason_too_long", "Keep the reason under 500 characters.");
    return r;
  }

  Actor me() {
    var me = CurrentUser.require();
    return new Actor(me.id(), me.name(), accounts.findById(me.id()).map(s -> s.role().key()).orElse(null));
  }

  void record(String action, @Nullable Workspace w, @Nullable String target, @Nullable String reason, @Nullable Map<String, ?> before, @Nullable Map<String, ?> after) {
    recordAs(me(), action, w, target, reason, before, after);
  }

  void recordAs(Actor actor, String action, @Nullable Workspace w, @Nullable String target, @Nullable String reason, @Nullable Map<String, ?> before,
      @Nullable Map<String, ?> after) {
    db.jdbc().sql("""
            insert into platform.audit (id, actor_id, actor_name, actor_role, action, workspace_id, workspace_slug, workspace_name, target, reason, before, after, ip)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, cast(? as jsonb), cast(? as jsonb), ?)""")
        .params(UUID.randomUUID(), actor.id(), actor.name(), actor.role(), action, w == null ? null : w.id(), w == null ? null : w.slug(),
            w == null ? null : w.name(), target, reason, before == null ? null : JSON.writeValueAsString(before), after == null ? null : JSON.writeValueAsString(after), ip())
        .update();
  }

  /** Also tells the workspace, in its own audit log. The staff member's reason stays private to the platform team. */
  void tellWorkspace(UUID workspace, String action, Map<String, ?> details) {
    var me = CurrentUser.require();
    db.jdbc().sql("select cb_platform_audit(?, ?, ?, ?, cast(? as jsonb))").params(workspace, me.id(), me.name(), action, JSON.writeValueAsString(details))
        .query((rs, n) -> 1).list();
  }

  List<StaffAuditEntry> find(int limit, @Nullable String q, @Nullable UUID workspace, @Nullable OffsetDateTime before) {
    String like = q == null || q.isBlank() ? null : "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    return db.jdbc().sql("""
            select id, occurred_at, actor_name, actor_role, action, workspace_id, workspace_slug, workspace_name, target, reason, before::text, after::text, ip
            from platform.audit
            where (cast(:q as text) is null or concat_ws(' ', actor_name, action, workspace_slug, workspace_name, target, reason) ilike cast(:q as text))
              and (cast(:w as uuid) is null or workspace_id = cast(:w as uuid))
              and (cast(:before as timestamptz) is null or occurred_at < cast(:before as timestamptz))
            order by occurred_at desc limit :limit""")
        .param("q", like).param("w", workspace).param("before", before).param("limit", Math.min(Math.max(limit, 1), 200))
        .query((rs, n) -> new StaffAuditEntry(rs.getObject(1, UUID.class), rs.getObject(2, OffsetDateTime.class), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getObject(6, UUID.class), rs.getString(7), rs.getString(8), rs.getString(9), rs.getString(10), rs.getString(11), rs.getString(12), rs.getString(13)))
        .list();
  }

  /** The caller's address as our nearest proxy reports it: the last entry, since a caller can make up earlier ones. A record to help an investigation, not proof. */
  @Nullable
  private String ip() {
    if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs)) return null;
    var request = attrs.getRequest();
    String forwarded = props.trustForwardedHost() ? request.getHeader("X-Forwarded-For") : null;
    String ip = forwarded == null || forwarded.isBlank() ? request.getRemoteAddr() : forwarded.substring(forwarded.lastIndexOf(',') + 1).strip();
    return ip.length() > 64 ? ip.substring(0, 64) : ip;
  }
}
