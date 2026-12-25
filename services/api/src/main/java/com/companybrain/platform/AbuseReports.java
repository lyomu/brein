package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * The staff queue for abuse reports from the public form (ADR 0041, stage 4). Closing a report records what was done and why.
 * Suspending a workspace is still its own action, with its own reason.
 */
@Service
class AbuseReports {
  static final Set<String> ACTIONS = Set.of("dismissed", "warned", "suspended", "other");

  record AbuseReportView(UUID id, String reporterEmail, String workspaceAddress, @Nullable UUID workspaceId, @Nullable String workspaceSlug,
      @Nullable String workspaceName, @Schema(allowableValues = {"spam", "phishing", "malware", "illegal", "harassment", "other"}) String category,
      String details, @Schema(allowableValues = {"open", "closed"}) String status,
      @Schema(allowableValues = {"dismissed", "warned", "suspended", "other"}) @Nullable String action, @Nullable String handledBy,
      @Nullable OffsetDateTime handledAt, OffsetDateTime createdAt) {}

  record AbuseClose(String action, String reason) {}

  private final PlatformDb db;
  private final StaffAudit audit;

  AbuseReports(PlatformDb db, StaffAudit audit) {
    this.db = db;
    this.audit = audit;
  }

  private static final String SELECT = """
      select r.id, r.reporter_email, r.workspace_address, r.workspace_id, t.slug, t.name, r.category, r.details, r.status, r.action, r.handled_by,
             r.handled_at, r.created_at
      from platform.abuse_reports r left join tenants t on t.id = r.workspace_id""";

  List<AbuseReportView> list(@Nullable String status) {
    String s = status == null || status.isBlank() ? "open" : status;
    if (!Set.of("open", "closed", "all").contains(s)) throw ApiException.badRequest("bad_status", "Show open, closed or all reports.");
    return db.jdbc().sql(SELECT + " where ? = 'all' or r.status = ? order by r.created_at desc limit 200").params(s, s).query((rs, n) -> view(rs)).list();
  }

  AbuseReportView get(UUID id) {
    return db.jdbc().sql(SELECT + " where r.id = ?").param(id).query((rs, n) -> view(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("Report not found."));
  }

  AbuseReportView close(UUID id, @Nullable AbuseClose body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    if (body.action() == null || !ACTIONS.contains(body.action())) throw ApiException.badRequest("bad_action", "Choose dismissed, warned, suspended or other.");
    db.inTx(() -> {
      var r = get(id);
      if (!"open".equals(r.status())) throw ApiException.conflict("already_closed", "This report is already closed.");
      db.jdbc().sql("update platform.abuse_reports set status = 'closed', action = ?, handled_by = ?, handled_at = now() where id = ?")
          .params(body.action(), audit.me().name(), id).update();
      var w = r.workspaceId() == null ? null : new StaffAudit.Workspace(r.workspaceId(), r.workspaceSlug(), r.workspaceName());
      audit.record("abuse.closed", w, r.category(), reason, null, Map.of("action", body.action(), "report", id.toString()));
    });
    return get(id);
  }

  private static AbuseReportView view(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new AbuseReportView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5), rs.getString(6),
        rs.getString(7), rs.getString(8), rs.getString(9), rs.getString(10), rs.getString(11), rs.getObject(12, OffsetDateTime.class),
        rs.getObject(13, OffsetDateTime.class));
  }
}
