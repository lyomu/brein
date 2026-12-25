package com.companybrain.supportaccess;

import com.companybrain.audit.AuditLog;
import com.companybrain.integrations.Integrations;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.Repaired;
import com.companybrain.shared.SupportContext;
import com.companybrain.wiki.WikiRepairs;
import com.companybrain.work.WorkRepairs;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Repairs inside a support session (ADR 0045). The workspace chose which repairs support can make when it gave access; each one is a
 * narrow change, made in the module that owns the data, and kept with what it was before and after in the session's changes, the
 * workspace's audit log and the staff audit log.
 */
@Service
class SupportRepairs {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  record SupportChange(UUID id, @io.swagger.v3.oas.annotations.media.Schema(allowableValues = {"restore", "workflow", "sharing", "integrations"}) String repair,
      String action, String targetType, @Nullable UUID targetId, String label, Map<String, Object> before, Map<String, Object> after, OffsetDateTime madeAt) {}

  record SupportRepairsView(List<String> repairs, List<SupportChange> changes) {}

  record SupportTrash(List<WorkRepairs.RepairProject> projects, List<WikiRepairs.RepairPage> pages) {}

  record SupportShared(List<WorkRepairs.RepairSharedProject> projects, List<WikiRepairs.RepairSharedPage> pages) {}

  record SupportTaskStatus(@Nullable String status) {}

  record SupportReassign(@Nullable UUID fromId, @Nullable UUID toId, @Nullable UUID projectId) {}

  record SupportAccessLevel(@Nullable String level) {}

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final AuditLog audit;
  private final SupportSessions sessions;
  private final WorkRepairs work;
  private final WikiRepairs wiki;
  private final Integrations integrations;

  SupportRepairs(JdbcClient jdbc, PlatformTransactionManager txManager, AuditLog audit, SupportSessions sessions, WorkRepairs work, WikiRepairs wiki,
      Integrations integrations) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.audit = audit;
    this.sessions = sessions;
    this.work = work;
    this.wiki = wiki;
    this.integrations = integrations;
  }

  private static SupportContext.Session session() {
    return SupportContext.current().orElseThrow(() -> ApiException.unauthorized("Not in a support session."));
  }

  private static SupportContext.Session require(String repair) {
    var s = session();
    if (!s.mayRepair(repair) || !s.opens(SupportRoutes.areaOf(repair))) throw ApiException.forbidden("The workspace hasn't allowed this repair.");
    return s;
  }

  SupportRepairsView mine() {
    var s = session();
    return new SupportRepairsView(s.repairs().stream().sorted().toList(), changes(s.id()));
  }

  /** The changes a session made, for the session itself and for the workspace's admins. */
  List<SupportChange> changes(UUID sessionId) {
    return tx.execute(t -> jdbc.sql("""
            select id, repair, action, target_type, target_id, label, before::text, after::text, made_at from support_repairs
            where session_id = ? order by made_at""").param(sessionId)
        .query((rs, n) -> new SupportChange(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class),
            rs.getString(6), map(rs.getString(7)), map(rs.getString(8)), rs.getObject(9, OffsetDateTime.class))).list());
  }

  SupportTrash trash() {
    require("restore");
    return tx.execute(t -> new SupportTrash(work.archivedProjects(), wiki.deletedPages()));
  }

  SupportShared shared() {
    require("sharing");
    return tx.execute(t -> new SupportShared(work.sharedProjects(), wiki.sharedPages()));
  }

  List<WorkRepairs.RepairPerson> people() {
    require("workflow");
    return tx.execute(t -> work.people());
  }

  SupportChange restoreProject(UUID id) {
    return inTx("restore", "project_restored", () -> work.restoreProject(id));
  }

  SupportChange restorePage(UUID id) {
    return inTx("restore", "page_restored", () -> wiki.restorePage(id));
  }

  SupportChange taskStatus(UUID id, @Nullable SupportTaskStatus body) {
    return inTx("workflow", "task_moved", () -> work.taskStatus(id, body == null ? null : body.status()));
  }

  SupportChange reassign(@Nullable SupportReassign body) {
    if (body == null) throw ApiException.badRequest("bad_people", "Choose two different people.");
    return inTx("workflow", "tasks_reassigned", () -> work.reassign(body.fromId(), body.toId(), body.projectId()));
  }

  SupportChange projectAccess(UUID id, @Nullable SupportAccessLevel body) {
    return inTx("sharing", "project_access", () -> work.projectAccess(id, body == null ? null : body.level()));
  }

  SupportChange pageAccess(UUID id, @Nullable SupportAccessLevel body) {
    return inTx("sharing", "page_access", () -> wiki.pageAccess(id, body == null ? null : body.level()));
  }

  /** The sync talks to another service, so it runs on its own and is recorded after. */
  SupportChange syncIntegration(UUID id) {
    var s = require("integrations");
    Repaired r = integrations.syncForSupport(id);
    return tx.execute(t -> record(s, "integrations", "integration_synced", r));
  }

  /** The change and its record together: if either fails, neither happens. */
  private SupportChange inTx(String repair, String action, Supplier<Repaired> change) {
    var s = require(repair);
    return tx.execute(t -> record(s, repair, action, change.get()));
  }

  private SupportChange record(SupportContext.Session s, String repair, String action, Repaired r) {
    UUID id = UUID.randomUUID();
    String before = JSON.writeValueAsString(r.before());
    String after = JSON.writeValueAsString(r.after());
    var row = jdbc.sql("""
            insert into support_repairs (id, tenant_id, session_id, repair, action, target_type, target_id, label, before, after)
            values (?, ?, ?, ?, ?, ?, ?, ?, cast(? as jsonb), cast(? as jsonb)) returning made_at""")
        .params(id, s.tenantId(), s.id(), repair, action, r.targetType(), r.targetId(), r.label(), before, after).query(OffsetDateTime.class).single();
    var details = new LinkedHashMap<String, Object>();
    details.put("repair", repair);
    details.put("label", r.label());
    details.put("before", r.before());
    details.put("after", r.after());
    audit.recordAs("platform", s.staffId(), SupportSessions.actorName(s.staffName()), "support.repaired", r.targetType(),
        r.targetId() == null ? s.id() : r.targetId(), details);
    sessions.staffAudit(s.id(), "support.repaired", r.label(), JSON.writeValueAsString(Map.of("repair", repair, "before", r.before(), "after", r.after())));
    return new SupportChange(id, repair, action, r.targetType(), r.targetId(), r.label(), r.before(), r.after(), row);
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> map(String json) {
    return JSON.readValue(json, Map.class);
  }

}
