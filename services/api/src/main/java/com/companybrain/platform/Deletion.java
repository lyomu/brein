package com.companybrain.platform;

import com.companybrain.platform.PlatformOps.Target;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.tenancy.TenantProvisioning;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Removing a workspace: schedule it (which locks everyone out), wait 30 days, then delete it for good with a second
 * approval. A legal hold blocks both steps. Files are queued in the same transaction that removes the rows, so none
 * is forgotten if storage is down, and a record of the deletion stays.
 */
@Service
class Deletion {
  static final int GRACE_DAYS = 30;

  record DeletionRecord(UUID id, UUID workspaceId, String slug, String name, String reason, String requestedBy, @Nullable String approvedBy, OffsetDateTime deletedAt,
      long people, long loginsRemoved, long files, long filesLeft) {}

  record LegalHold(UUID id, UUID workspaceId, String reason, String placedBy, OffsetDateTime placedAt) {}

  private final PlatformDb db;
  private final PlatformOps ops;
  private final StaffAudit audit;
  private final TenantProvisioning provisioning;
  private final TenantDirectory directory;

  Deletion(PlatformDb db, PlatformOps ops, StaffAudit audit, TenantProvisioning provisioning, TenantDirectory directory) {
    this.db = db;
    this.ops = ops;
    this.audit = audit;
    this.provisioning = provisioning;
    this.directory = directory;
  }

  private boolean held(UUID workspace) {
    return db.jdbc().sql("select count(*) from platform.legal_holds where workspace_id = ? and lifted_at is null").param(workspace).query(Integer.class).single() > 0;
  }

  private void refuseIfHeld(UUID workspace) {
    if (held(workspace)) throw ApiException.conflict("legal_hold", "This workspace is under a legal hold. Lift the hold first.");
  }

  /** Two steps, because the lock-out runs on the app's own connection. Safe to repeat if the second one fails. */
  void schedule(UUID id, String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    db.inTx(() -> {
      db.jdbc().sql("select 1 from tenants where id = ? for update").param(id).query(Integer.class).optional();
      var t = ops.require(id);
      refuseIfHeld(id);
      if (t.deletionRequestedAt() != null) return;
      db.jdbc().sql("update tenants set deletion_requested_at = now(), status_before_deletion = status where id = ?").param(id).update();
      audit.record("workspace.deletion_scheduled", t.forAudit(), null, reason, Map.of("status", t.status()), Map.of("status", "suspended", "graceDays", GRACE_DAYS));
      audit.tellWorkspace(id, "platform.deletion_requested", Map.of("graceDays", GRACE_DAYS));
    });
    if (ops.require(id).active()) provisioning.setStatus(id, false);
  }

  /** Puts the workspace back as it was: one that was already suspended stays suspended. */
  void cancel(UUID id, String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    String before = db.inTx(() -> {
      db.jdbc().sql("select 1 from tenants where id = ? for update").param(id).query(Integer.class).optional();
      var t = ops.require(id);
      if (t.deletionRequestedAt() == null) throw ApiException.conflict("not_scheduled", "This workspace isn't scheduled for deletion.");
      db.jdbc().sql("update tenants set deletion_requested_at = null, status_before_deletion = null where id = ?").param(id).update();
      db.jdbc().sql("update platform.approvals set status = 'cancelled', decided_name = 'Deletion cancelled', decided_at = now() where action = 'delete_workspace' and subject = ? and status = 'pending'")
          .param(id.toString()).update();
      audit.record("workspace.deletion_cancelled", t.forAudit(), null, reason, null, null);
      audit.tellWorkspace(id, "platform.deletion_cancelled", Map.of());
      return t.statusBeforeDeletion();
    });
    if ("active".equals(before)) provisioning.setStatus(id, true);
  }

  /** The workspace, if it may be deleted for good right now. */
  Target requireDue(UUID id) {
    var t = ops.require(id);
    refuseIfHeld(id);
    if (t.deletionRequestedAt() == null) throw ApiException.conflict("not_scheduled", "Schedule the deletion first.");
    var due = t.deletionRequestedAt().plusDays(GRACE_DAYS);
    if (due.isAfter(OffsetDateTime.now())) throw ApiException.conflict("grace_period", "The grace period ends " + due.toLocalDate() + ".");
    return t;
  }

  /** Inside the approval's transaction. Rows go now; {@link FileRemovals} then works through the files. */
  void execute(UUID id, String reason, String requestedBy, String approvedBy) {
    // Locks the workspace row, so a hold or a cancellation can't slip in between the check and the delete.
    db.jdbc().sql("select 1 from tenants where id = ? for update").param(id).query(Integer.class).optional();
    var t = requireDue(id);
    UUID record = UUID.randomUUID();
    long people = db.jdbc().sql("select coalesce(max(members), 0) from cb_tenant_member_counts() where tenant_id = ?").param(id).query(Long.class).single();
    List<String> files = db.jdbc().sql("select distinct f from cb_tenant_files(?) f").param(id).query(String.class).list();
    long logins = db.jdbc().sql("select cb_erase_tenant(?)").param(id).query(Long.class).single();
    db.jdbc().sql("""
            insert into platform.deletion_records (id, workspace_id, slug, name, reason, requested_name, approved_name, people, logins_removed, files)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(record, id, t.slug(), t.name(), reason, requestedBy, approvedBy, people, logins, files.size()).update();
    for (String key : files) {
      db.jdbc().sql("insert into platform.file_removals (storage_key, record_id) values (?, ?) on conflict do nothing").params(key, record).update();
    }
    audit.record("workspace.deleted", t.forAudit(), null, reason, null, Map.of("people", people, "loginsRemoved", logins, "files", files.size()));
    directory.evict(t.slug());
  }

  List<DeletionRecord> records() {
    return db.jdbc().sql("""
            select r.id, r.workspace_id, r.slug, r.name, r.reason, r.requested_name, r.approved_name, r.deleted_at, r.people, r.logins_removed, r.files,
                   (select count(*) from platform.file_removals f where f.record_id = r.id)
            from platform.deletion_records r order by r.deleted_at desc limit 200""")
        .query((rs, n) -> new DeletionRecord(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
            rs.getString(7), rs.getObject(8, OffsetDateTime.class), rs.getLong(9), rs.getLong(10), rs.getLong(11), rs.getLong(12))).list();
  }

  void hold(UUID workspace, String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    db.inTx(() -> {
      db.jdbc().sql("select 1 from tenants where id = ? for update").param(workspace).query(Integer.class).optional();
      var t = ops.require(workspace);
      if (held(workspace)) throw ApiException.conflict("legal_hold", "This workspace is already under a legal hold.");
      db.jdbc().sql("insert into platform.legal_holds (id, workspace_id, reason, placed_name) values (?, ?, ?, ?)")
          .params(UUID.randomUUID(), workspace, reason, audit.me().name()).update();
      audit.record("workspace.hold_placed", t.forAudit(), null, reason, null, null);
    });
  }

  LegalHold requireHold(UUID holdId) {
    return db.jdbc().sql("select id, workspace_id, reason, placed_name, placed_at from platform.legal_holds where id = ? and lifted_at is null").param(holdId)
        .query((rs, n) -> new LegalHold(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class)))
        .optional().orElseThrow(() -> ApiException.notFound("No open legal hold with that id."));
  }

  void lift(UUID holdId, String reason) {
    var h = requireHold(holdId);
    db.jdbc().sql("update platform.legal_holds set lifted_at = now(), lifted_name = ? where id = ?").params(audit.me().name(), holdId).update();
    audit.record("workspace.hold_lifted", ops.require(h.workspaceId()).forAudit(), null, reason, null, null);
  }
}
