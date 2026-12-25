package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Events that gave up after repeated failures, and putting them back in the queue (ADR 0041, stage 4). Staff see an event's type,
 * workspace, time and error, never what it carried.
 */
@Service
class FailedEvents {
  record DeadEventRow(UUID id, UUID workspaceId, @Nullable String workspaceSlug, String type, OffsetDateTime createdAt, int attempts, @Nullable String lastError) {}

  /** {@code ids} empty means every dead event of the workspace, or of every workspace when {@code workspaceId} is empty too. */
  record EventRetry(@Nullable UUID workspaceId, @Nullable List<UUID> ids, String reason) {}

  record EventsRetried(int retried) {}

  private final PlatformDb db;
  private final StaffAudit audit;
  private final PlatformOps ops;

  FailedEvents(PlatformDb db, StaffAudit audit, PlatformOps ops) {
    this.db = db;
    this.audit = audit;
    this.ops = ops;
  }

  List<DeadEventRow> list(@Nullable UUID workspace, int limit) {
    return db.jdbc().sql("""
            select e.id, e.tenant_id, t.slug, e.type, e.created_at, e.attempts, e.last_error
            from cb_dead_events(?, ?) e left join tenants t on t.id = e.tenant_id""")
        .params(limit, workspace)
        .query((rs, n) -> new DeadEventRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
            rs.getObject(5, OffsetDateTime.class), rs.getInt(6), rs.getString(7)))
        .list();
  }

  EventsRetried retry(@Nullable EventRetry body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    List<UUID> ids = body.ids() == null || body.ids().isEmpty() ? null : body.ids();
    if (ids != null && ids.size() > 500) throw ApiException.badRequest("too_many", "Retry at most 500 events at once.");
    var target = body.workspaceId() == null ? null : ops.require(body.workspaceId());
    return db.inTx(() -> {
      int n = db.jdbc().sql("select cb_retry_events(?, ?)").params(body.workspaceId(), ids == null ? null : ids.toArray(UUID[]::new)).query(Integer.class).single();
      if (n == 0) throw ApiException.notFound("No failed events match.");
      audit.record("events.retried", target == null ? null : target.forAudit(), ids == null ? (target == null ? "all" : "workspace") : ids.size() + " events",
          reason, null, Map.of("retried", n));
      return new EventsRetried(n);
    });
  }
}
