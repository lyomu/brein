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
 * Incidents (ADR 0041, stage 4): declare one with a severity, mark the workspaces it touches, post updates, resolve it and write
 * the review. Each affected workspace finds it in its own audit log.
 */
@Service
class Incidents {
  static final Set<String> STATUSES = Set.of("investigating", "identified", "monitoring", "resolved");

  record IncidentRow(UUID id, String title, int severity, @Schema(allowableValues = {"investigating", "identified", "monitoring", "resolved"}) String status,
      OffsetDateTime startedAt, @Nullable OffsetDateTime resolvedAt, int workspaces, String createdBy, boolean onStatusPage) {}

  record IncidentNote(UUID id, String status, String message, String createdBy, OffsetDateTime createdAt) {}

  record IncidentWorkspace(UUID id, String slug, String name) {}

  record IncidentView(IncidentRow incident, String review, List<IncidentNote> updates, List<IncidentWorkspace> affected) {}

  record IncidentOpen(String title, int severity, String message, String reason, @Nullable Boolean onStatusPage) {}

  record IncidentPost(String status, String message) {}

  record IncidentChange(@Nullable Integer severity, @Nullable String review, @Nullable List<UUID> affected, String reason, @Nullable Boolean onStatusPage) {}

  private final PlatformDb db;
  private final StaffAudit audit;
  private final PlatformOps ops;
  private final StatusPage statusPage;

  Incidents(PlatformDb db, StaffAudit audit, PlatformOps ops, StatusPage statusPage) {
    this.db = db;
    this.audit = audit;
    this.ops = ops;
    this.statusPage = statusPage;
  }

  private static final String ROW = """
      select i.id, i.title, i.severity, i.status, i.started_at, i.resolved_at,
             (select count(*)::int from platform.incident_workspaces w where w.incident_id = i.id), i.created_by, i.on_status_page
      from platform.incidents i""";

  List<IncidentRow> list() {
    return db.jdbc().sql(ROW + " order by i.resolved_at is not null, i.started_at desc limit 200").query((rs, n) -> row(rs)).list();
  }

  IncidentView get(UUID id) {
    var row = db.jdbc().sql(ROW + " where i.id = ?").param(id).query((rs, n) -> row(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("Incident not found."));
    String review = db.jdbc().sql("select review from platform.incidents where id = ?").param(id).query(String.class).single();
    var notes = db.jdbc().sql("select id, status, message, created_by, created_at from platform.incident_updates where incident_id = ? order by created_at")
        .param(id).query((rs, n) -> new IncidentNote(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getObject(5, OffsetDateTime.class))).list();
    var affected = db.jdbc().sql("""
            select t.id, t.slug, t.name from platform.incident_workspaces w join tenants t on t.id = w.workspace_id where w.incident_id = ? order by t.name""")
        .param(id).query((rs, n) -> new IncidentWorkspace(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list();
    return new IncidentView(row, review, notes, affected);
  }

  IncidentView open(@Nullable IncidentOpen body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    String title = text(body.title(), 120, "title");
    String message = text(body.message(), 2000, "message");
    int severity = severity(body.severity());
    UUID id = UUID.randomUUID();
    db.inTx(() -> {
      String me = audit.me().name();
      db.jdbc().sql("insert into platform.incidents (id, title, severity, created_by, on_status_page) values (?, ?, ?, ?, ?)")
          .params(id, title, severity, me, Boolean.TRUE.equals(body.onStatusPage())).update();
      db.jdbc().sql("insert into platform.incident_updates (id, incident_id, status, message, created_by) values (?, ?, 'investigating', ?, ?)")
          .params(UUID.randomUUID(), id, message, me).update();
      audit.record("incident.declared", null, title, reason, null, Map.of("severity", severity, "onStatusPage", Boolean.TRUE.equals(body.onStatusPage())));
    });
    statusPage.publishSoon();
    return get(id);
  }

  /** An update for the timeline, which can also move the status. Resolving sets the time it ended. */
  IncidentView post(UUID id, @Nullable IncidentPost body) {
    if (body == null) throw ApiException.badRequest("message_required", "Write the update.");
    String message = text(body.message(), 2000, "message");
    String status = body.status() == null ? "" : body.status();
    if (!STATUSES.contains(status)) throw ApiException.badRequest("bad_status", "Choose investigating, identified, monitoring or resolved.");
    db.inTx(() -> {
      String title = db.jdbc().sql("select title from platform.incidents where id = ? for update").param(id).query(String.class).optional()
          .orElseThrow(() -> ApiException.notFound("Incident not found."));
      db.jdbc().sql("""
              update platform.incidents set status = ?, updated_at = now(),
                resolved_at = case when ? = 'resolved' then coalesce(resolved_at, now()) else null end where id = ?""").params(status, status, id).update();
      db.jdbc().sql("insert into platform.incident_updates (id, incident_id, status, message, created_by) values (?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), id, status, message, audit.me().name()).update();
      audit.record("incident.updated", null, title, null, null, Map.of("status", status));
      if ("resolved".equals(status)) {
        for (UUID w : affectedIds(id)) audit.tellWorkspace(w, "platform.incident_resolved", Map.of("incident", title));
      }
    });
    statusPage.publishSoon();
    return get(id);
  }

  /** Severity, the review, and which workspaces are affected. Newly affected workspaces are told in their audit log. */
  IncidentView change(UUID id, @Nullable IncidentChange body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    if (body.review() != null && body.review().length() > 20000) throw ApiException.badRequest("too_long", "Keep the review under 20,000 characters.");
    if (body.affected() != null && body.affected().size() > 1000) throw ApiException.badRequest("too_many", "Mark at most 1,000 workspaces.");
    db.inTx(() -> {
      String title = db.jdbc().sql("select title from platform.incidents where id = ? for update").param(id).query(String.class).optional()
          .orElseThrow(() -> ApiException.notFound("Incident not found."));
      if (body.severity() != null) db.jdbc().sql("update platform.incidents set severity = ?, updated_at = now() where id = ?").params(severity(body.severity()), id).update();
      if (body.onStatusPage() != null) db.jdbc().sql("update platform.incidents set on_status_page = ?, updated_at = now() where id = ?").params(body.onStatusPage(), id).update();
      if (body.review() != null) db.jdbc().sql("update platform.incidents set review = ?, updated_at = now() where id = ?").params(body.review().strip(), id).update();
      if (body.affected() != null) {
        var before = Set.copyOf(affectedIds(id));
        var after = Set.copyOf(body.affected());
        for (UUID w : after) ops.require(w);
        db.jdbc().sql("delete from platform.incident_workspaces where incident_id = ?").param(id).update();
        for (UUID w : after) db.jdbc().sql("insert into platform.incident_workspaces (incident_id, workspace_id) values (?, ?)").params(id, w).update();
        for (UUID w : after) if (!before.contains(w)) audit.tellWorkspace(w, "platform.incident_affects", Map.of("incident", title));
      }
      audit.record("incident.changed", null, title, reason, null, Map.of("severity", String.valueOf(body.severity()), "review", body.review() != null,
          "affected", body.affected() == null ? "unchanged" : String.valueOf(body.affected().size()),
          "onStatusPage", String.valueOf(body.onStatusPage())));
    });
    statusPage.publishSoon();
    return get(id);
  }

  private List<UUID> affectedIds(UUID id) {
    return db.jdbc().sql("select workspace_id from platform.incident_workspaces where incident_id = ?").param(id).query(UUID.class).list();
  }

  private static IncidentRow row(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new IncidentRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class),
        rs.getObject(6, OffsetDateTime.class), rs.getInt(7), rs.getString(8), rs.getBoolean(9));
  }

  private static int severity(int s) {
    if (s < 1 || s > 3) throw ApiException.badRequest("bad_severity", "Severity is 1 (worst) to 3.");
    return s;
  }

  static String text(@Nullable String raw, int max, String what) {
    String s = raw == null ? "" : raw.strip();
    if (s.isEmpty()) throw ApiException.badRequest(what + "_required", "Fill in the " + what + ".");
    if (s.length() > max) throw ApiException.badRequest(what + "_too_long", "Keep the " + what + " under " + max + " characters.");
    return s;
  }
}
