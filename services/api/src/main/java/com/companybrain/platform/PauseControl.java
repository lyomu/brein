package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.Pauses;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Pausing AI or outgoing mail, for one workspace or for every workspace (ADR 0041, stage 4). A pause reaches every instance within
 * ten seconds. Held mail stays queued and goes out when the pause ends; people asking for AI are told it is paused.
 */
@Service
class PauseControl {
  record PauseView(UUID id, @Nullable UUID workspaceId, @Nullable String workspaceSlug, @Schema(allowableValues = {"ai", "mail"}) String kind,
      @Schema(allowableValues = {"manual", "auto"}) String source, String reason, String createdBy, OffsetDateTime createdAt, @Nullable OffsetDateTime endedAt,
      @Nullable String endedBy) {}

  record PauseStart(String kind, String reason) {}

  record PauseEnd(String reason) {}

  private final PlatformDb db;
  private final StaffAudit audit;
  private final PlatformOps ops;
  private final Pauses pauses;
  private final StaffAlerts alerts;

  PauseControl(PlatformDb db, StaffAudit audit, PlatformOps ops, Pauses pauses, StaffAlerts alerts) {
    this.db = db;
    this.audit = audit;
    this.ops = ops;
    this.pauses = pauses;
    this.alerts = alerts;
  }

  /** Open pauses first, then the last 50 that ended. */
  List<PauseView> list(@Nullable UUID workspace) {
    return db.jdbc().sql("""
            select p.id, p.workspace_id, t.slug, p.kind, p.source, p.reason, p.created_by, p.created_at, p.ended_at, p.ended_by
            from platform.pauses p left join tenants t on t.id = p.workspace_id
            where cast(:w as uuid) is null or p.workspace_id = cast(:w as uuid) or p.workspace_id is null
            order by p.ended_at is not null, coalesce(p.ended_at, p.created_at) desc limit 100""")
        .param("w", workspace)
        .query((rs, n) -> new PauseView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getString(6), rs.getString(7), rs.getObject(8, OffsetDateTime.class), rs.getObject(9, OffsetDateTime.class), rs.getString(10)))
        .list();
  }

  /** Pauses one workspace, or every workspace when {@code workspace} is null. */
  PauseView start(@Nullable UUID workspace, @Nullable PauseStart body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    String kind = kind(body.kind());
    var target = workspace == null ? null : ops.require(workspace);
    UUID id = UUID.randomUUID();
    db.inTx(() -> {
      int added = db.jdbc().sql("""
              insert into platform.pauses (id, workspace_id, kind, source, reason, created_by) values (?, ?, ?, 'manual', ?, ?)
              on conflict do nothing""").params(id, workspace, kind, reason, audit.me().name()).update();
      if (added == 0) throw ApiException.conflict("already_paused", "That is already paused.");
      audit.record("pause.started", target == null ? null : target.forAudit(), kind, reason, null, Map.of("kind", kind, "scope", target == null ? "everyone" : "workspace"));
      if (target != null) audit.tellWorkspace(target.id(), "platform." + kind + "_paused", Map.of("kind", kind));
    });
    pauses.forget();
    alerts.raise("pause:" + id, (target == null ? "Every workspace" : target.name()) + ": " + label(kind) + " paused",
        label(kind) + " was paused by " + audit.me().name() + ": " + reason);
    return list(workspace).stream().filter(p -> p.id().equals(id)).findFirst().orElseThrow();
  }

  void end(UUID id, @Nullable PauseEnd body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    db.inTx(() -> {
      var row = db.jdbc().sql("update platform.pauses set ended_at = now(), ended_by = ? where id = ? and ended_at is null returning workspace_id, kind")
          .params(audit.me().name(), id).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
          .orElseThrow(() -> ApiException.notFound("No open pause with that id."));
      var target = row[0] == null ? null : ops.require((UUID) row[0]);
      audit.record("pause.ended", target == null ? null : target.forAudit(), (String) row[1], reason, null, null);
      if (target != null) audit.tellWorkspace(target.id(), "platform." + row[1] + "_resumed", Map.of("kind", row[1]));
    });
    pauses.forget();
  }

  static String kind(@Nullable String raw) {
    if ("ai".equals(raw) || "mail".equals(raw)) return raw;
    throw ApiException.badRequest("bad_kind", "Choose AI or mail.");
  }

  static String label(String kind) {
    return "ai".equals(kind) ? "AI" : "Outgoing mail";
  }
}
