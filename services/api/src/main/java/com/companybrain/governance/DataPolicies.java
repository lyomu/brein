package com.companybrain.governance;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The workspace's retention settings. Managers read them; only an owner changes them. Null days means keep for ever. */
@Service
@Transactional
public class DataPolicies {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final String installRegion;

  DataPolicies(JdbcClient jdbc, PermissionService permissions, AuditLog audit, @org.springframework.beans.factory.annotation.Value("${cb.region:}") String installRegion) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.installRegion = installRegion;
  }

  public record Policy(int transcriptDays, @Nullable Integer chatDays, @Nullable Integer notificationDays, @Nullable Integer aiHistoryDays, String dataRegion, String installRegion) {}

  public record PolicyChange(int transcriptDays, @Nullable Integer chatDays, @Nullable Integer notificationDays, @Nullable Integer aiHistoryDays) {}

  static boolean isOwner(PermissionService permissions) {
    return permissions.tenantRoles(CurrentUser.require().membershipId()).contains("owner");
  }

  /** The policy of the current workspace (defaults when never set). */
  @Transactional(readOnly = true)
  public Policy current() {
    return jdbc.sql("select transcript_days, chat_days, notification_days, ai_history_days, data_region from data_policies")
        .query((rs, n) -> new Policy(rs.getInt(1), (Integer) rs.getObject(2), (Integer) rs.getObject(3), (Integer) rs.getObject(4), rs.getString(5), installRegion))
        .optional().orElse(new Policy(90, null, null, null, installRegion, installRegion));
  }

  @Transactional(readOnly = true)
  public Policy get() {
    permissions.require(Principal.membership(CurrentUser.require().membershipId()), Permissions.ORG_MANAGE, com.companybrain.access.Scope.TENANT);
    return current();
  }

  public Policy put(PolicyChange c) {
    if (!isOwner(permissions)) throw ApiException.forbidden("Only an owner can change retention.");
    check(c.transcriptDays(), 1, 3650, "Transcripts");
    if (c.chatDays() != null) check(c.chatDays(), 30, 3650, "Chat");
    if (c.notificationDays() != null) check(c.notificationDays(), 7, 3650, "Notifications");
    if (c.aiHistoryDays() != null) check(c.aiHistoryDays(), 7, 3650, "AI history");
    jdbc.sql("""
            insert into data_policies (tenant_id, transcript_days, chat_days, notification_days, ai_history_days, data_region, updated_by)
            values (?, ?, ?, ?, ?, ?, ?)
            on conflict (tenant_id) do update set transcript_days = excluded.transcript_days, chat_days = excluded.chat_days,
              notification_days = excluded.notification_days, ai_history_days = excluded.ai_history_days,
              data_region = excluded.data_region, updated_by = excluded.updated_by, updated_at = now()""")
        .params(TenantContext.require(), c.transcriptDays(), c.chatDays(), c.notificationDays(), c.aiHistoryDays(), installRegion, CurrentUser.require().membershipId()).update();
    audit.record("governance.retention_changed", "workspace", TenantContext.require(),
        Map.of("transcriptDays", c.transcriptDays(), "chatDays", String.valueOf(c.chatDays()), "notificationDays", String.valueOf(c.notificationDays()), "aiHistoryDays", String.valueOf(c.aiHistoryDays())));
    return current();
  }

  private static void check(int v, int min, int max, String what) {
    if (v < min || v > max) throw ApiException.badRequest("bad_days", what + " can be kept for " + min + " to " + max + " days.");
  }
}
