package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Mail and integration health (ADR 0041, stage 4): counts and states only, never a message or what a connection carried. */
@Service
class WorkspaceHealth {
  record MailHealthFigures(int mailboxes, int needingAttention, @Nullable Long worstLagSeconds, long queued, @Nullable Long oldestQueuedSeconds, long sentDay,
      long failedDay, long bouncesWeek, long complaintsWeek, int brokenDomains, int ownServerMailboxes) {}

  record FailingIntegration(UUID id, UUID workspaceId, @Nullable String workspaceSlug, String provider, String status, int failures, OffsetDateTime since,
      @Nullable String lastError) {}

  private final PlatformDb db;
  private final PlatformOps ops;

  WorkspaceHealth(PlatformDb db, PlatformOps ops) {
    this.db = db;
    this.ops = ops;
  }

  MailHealthFigures mail(UUID workspace) {
    ops.require(workspace);
    return db.jdbc().sql("select * from cb_mail_health(?)").param(workspace)
        .query((rs, n) -> new MailHealthFigures(rs.getInt(1), rs.getInt(2), (Long) rs.getObject(3), rs.getLong(4), (Long) rs.getObject(5), rs.getLong(6),
            rs.getLong(7), rs.getLong(8), rs.getLong(9), rs.getInt(10), rs.getInt(11)))
        .single();
  }

  List<FailingIntegration> integrations(@Nullable UUID workspace) {
    return db.jdbc().sql("""
            select i.id, i.tenant_id, t.slug, i.provider, i.status, i.failures, i.since, i.last_error
            from cb_integration_health(?) i left join tenants t on t.id = i.tenant_id""")
        .param(workspace)
        .query((rs, n) -> new FailingIntegration(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getInt(6), rs.getObject(7, OffsetDateTime.class), rs.getString(8)))
        .list();
  }
}
