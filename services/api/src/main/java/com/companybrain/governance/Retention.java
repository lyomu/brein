package com.companybrain.governance;

import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.chat.Chat;
import com.companybrain.meetings.Transcripts;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.TenantContext;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Applies the workspace's retention policy: removes what is older than the periods it sets. */
@Service
@Transactional
public class Retention {
  private final DataPolicies policies;
  private final PermissionService permissions;
  private final Transcripts transcripts;
  private final Chat chat;
  private final JdbcClient jdbc;
  private final AuditLog audit;
  private final com.companybrain.work.TaskTrash taskTrash;

  Retention(DataPolicies policies, PermissionService permissions, Transcripts transcripts, Chat chat, JdbcClient jdbc, AuditLog audit,
      com.companybrain.work.TaskTrash taskTrash) {
    this.taskTrash = taskTrash;
    this.policies = policies;
    this.permissions = permissions;
    this.transcripts = transcripts;
    this.chat = chat;
    this.jdbc = jdbc;
    this.audit = audit;
  }

  /** What was removed, by kind. Runs as the system (the daily worker) or as an owner (run now). */
  public Map<String, Integer> apply() {
    var p = policies.current();
    var out = new LinkedHashMap<String, Integer>();
    out.put("transcripts", transcripts.purgeOlderThan(p.transcriptDays()));
    // Tasks in the trash go for good after a fixed time for now (B1-3); a workspace setting can follow.
    out.put("trashedTasks", taskTrash.purgeOlderThan(com.companybrain.work.TaskTrash.KEEP_DAYS));
    if (p.chatDays() != null) out.put("chatMessages", chat.purgeOlderThan(p.chatDays()));
    if (p.notificationDays() != null) {
      out.put("notifications", jdbc.sql("delete from notifications where created_at < now() - make_interval(days => ?)").param(p.notificationDays()).update());
    }
    if (p.aiHistoryDays() != null) {
      out.put("aiConversations", jdbc.sql("delete from ai_conversations where coalesce(updated_at, created_at) < now() - make_interval(days => ?)")
          .param(p.aiHistoryDays()).update());
    }
    int total = out.values().stream().mapToInt(Integer::intValue).sum();
    if (total > 0) audit.record("governance.retention_applied", "workspace", TenantContext.require(), Map.copyOf(out));
    return out;
  }

  public Map<String, Integer> applyNow() {
    if (!DataPolicies.isOwner(permissions)) throw ApiException.forbidden("Only an owner can run retention now.");
    return apply();
  }
}
