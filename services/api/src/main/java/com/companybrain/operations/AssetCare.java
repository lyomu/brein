package com.companybrain.operations;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.files.FileSubjects;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** What has happened to an asset and what it needs next (ADR 0040). Its holder can read this; managers change it. */
@Service
@Transactional
public class AssetCare {
  private final JdbcClient jdbc;
  private final Staff staff;
  private final Finance finance;

  AssetCare(JdbcClient jdbc, Staff staff, Finance finance) {
    this.jdbc = jdbc;
    this.staff = staff;
    this.finance = finance;
  }

  public record AssetEvent(UUID id, @Schema(allowableValues = {"added", "assigned", "returned", "status", "edited", "maintenance", "condition"}) String kind, String detail,
      @Nullable String personName, String actorName, Instant createdAt, @Nullable String teamName) {}

  public record Maintenance(UUID id, String title, LocalDate dueOn, @Nullable Integer everyMonths, @Nullable LocalDate doneOn, @Nullable Long costCents, String note) {}

  public record AssetDetail(Finance.Asset asset, List<Maintenance> maintenance, List<AssetEvent> history) {}

  @Transactional(readOnly = true)
  public AssetDetail detail(UUID assetId) {
    var asset = finance.asset(assetId);
    var maintenance = jdbc.sql("select id, title, due_on, every_months, done_on, cost_cents, note from asset_maintenance where asset_id = ? order by done_on is not null, case when done_on is null then due_on end, done_on desc").param(assetId)
        .query((rs, n) -> new Maintenance(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, LocalDate.class), rs.getObject(4, Integer.class), rs.getObject(5, LocalDate.class),
            rs.getObject(6, Long.class), rs.getString(7))).list();
    var history = jdbc.sql("""
            select e.id, e.kind, e.detail, pu.name, au.name, e.created_at, t.name from asset_events e
            join memberships am on am.id = e.actor_id join users au on au.id = am.user_id
            left join memberships pm on pm.id = e.person_id left join users pu on pu.id = pm.user_id left join teams t on t.id = e.team_id
            where e.asset_id = ? order by e.created_at desc, e.id limit 200""").param(assetId)
        .query((rs, n) -> new AssetEvent(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, OffsetDateTime.class).toInstant(), rs.getString(7))).list();
    return new AssetDetail(asset, maintenance, history);
  }

  private UUID manager() {
    UUID me = CurrentUser.require().membershipId();
    if (!staff.manages(me)) throw ApiException.forbidden("Only people who manage the organisation can do that.");
    return me;
  }

  public AssetDetail schedule(UUID assetId, String title, LocalDate dueOn, @Nullable Integer everyMonths) {
    UUID me = manager();
    finance.asset(assetId);
    if (title == null || title.isBlank() || title.strip().length() > 160 || dueOn == null) throw ApiException.badRequest("bad_maintenance", "Say what needs doing and when.");
    if (everyMonths != null && (everyMonths < 1 || everyMonths > 120)) throw ApiException.badRequest("bad_repeat", "Repeat every 1 to 120 months.");
    plan(assetId, title.strip(), dueOn, everyMonths, me);
    return detail(assetId);
  }

  private void plan(UUID assetId, String title, LocalDate dueOn, @Nullable Integer everyMonths, UUID me) {
    jdbc.sql("insert into asset_maintenance (id, tenant_id, asset_id, title, due_on, every_months, created_by) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), assetId, title, dueOn, everyMonths, me).update();
  }

  /** Marks the work done. Repeating work is planned again, counted from the day it was done. */
  public AssetDetail done(UUID assetId, UUID id, @Nullable LocalDate doneOn, @Nullable Long costCents, @Nullable String note) {
    UUID me = manager();
    LocalDate day = doneOn == null ? LocalDate.now() : doneOn;
    if (costCents != null && costCents < 0) throw ApiException.badRequest("bad_cost", "A cost can't be negative.");
    String why = note == null ? "" : note.strip();
    if (why.length() > 1000) throw ApiException.badRequest("too_long", "Keep the note under 1,000 characters.");
    var item = detail(assetId).maintenance().stream().filter(m -> m.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That maintenance doesn't exist."));
    if (item.doneOn() != null) throw ApiException.conflict("already_done", "That is already marked done.");
    jdbc.sql("update asset_maintenance set done_on = ?, cost_cents = ?, note = ? where id = ?").params(day, costCents, why, id).update();
    finance.event(assetId, "maintenance", item.title(), null);
    if (item.everyMonths() != null) plan(assetId, item.title(), day.plusMonths(item.everyMonths()), item.everyMonths(), me);
    return detail(assetId);
  }

  public AssetDetail cancel(UUID assetId, UUID id) {
    manager();
    if (jdbc.sql("delete from asset_maintenance where id = ? and asset_id = ? and done_on is null").params(id, assetId).update() == 0) throw ApiException.notFound("That maintenance doesn't exist or is already done.");
    return detail(assetId);
  }
}

/**
 * Files on assets (seen by their holder and managers), expenses (seen by whoever can see the expense) and
 * service requests (seen and added to by the requester and the people who handle the request).
 */
@Component
class OperationsFiles implements FileSubjects {
  private final Finance finance;
  private final Staff staff;
  private final ServiceDesk desk;

  OperationsFiles(Finance finance, Staff staff, ServiceDesk desk) {
    this.finance = finance;
    this.staff = staff;
    this.desk = desk;
  }

  @Override
  public Set<String> types() {
    return Set.of("asset", "expense", "request");
  }

  @Override
  public void requireView(String type, UUID id) {
    if ("asset".equals(type)) finance.asset(id);
    else if ("request".equals(type)) desk.get(id);
    else finance.visibleExpense(id);
  }

  @Override
  public void requireEdit(String type, UUID id) {
    UUID me = CurrentUser.require().membershipId();
    requireView(type, id);
    // Anyone on a request's conversation can attach to it, until it is closed.
    if ("request".equals(type)) {
      if ("closed".equals(desk.get(id).status())) throw ApiException.conflict("request_closed", "That request is closed.");
      return;
    }
    if (staff.manages(me)) return;
    // A receipt can be added or removed by the person claiming while it waits, and after a decline so it can be fixed and sent again.
    if ("expense".equals(type)) {
      var e = finance.visibleExpense(id);
      if (e.requesterId().equals(me) && ("pending".equals(e.status()) || "rejected".equals(e.status()))) return;
    }
    throw ApiException.forbidden("You can look at these files but not change them.");
  }
}

/** Tells the organisation's managers about licences renewing, warranties ending and maintenance due. Each date is said once. */
@Service
@Transactional
class OperationsReminders {
  static final int RENEWAL_DAYS = 30;
  static final int MAINTENANCE_DAYS = 7;
  private final JdbcClient jdbc;
  private final Notifications notifications;
  private final PermissionService permissions;

  OperationsReminders(JdbcClient jdbc, Notifications notifications, PermissionService permissions) {
    this.jdbc = jdbc;
    this.notifications = notifications;
    this.permissions = permissions;
  }

  private void tell(String sql, int days, String link) {
    var titles = jdbc.sql(sql).param("days", days).query(String.class).list();
    if (titles.isEmpty()) return;
    var managers = permissions.membersWithTenantPermission(Permissions.ORG_MANAGE);
    for (String t : titles) notifications.notify(managers, NotificationType.REMINDER, t, null, link, null);
  }

  void run() {
    tell("""
        update licences set reminded_on = current_date
        where renews_on between current_date and current_date + :days and (reminded_on is null or reminded_on < renews_on - :days)
        returning name || case when renewal = 'expires' then ' expires on ' else ' renews on ' end || renews_on""", RENEWAL_DAYS, "/operations/assets?tab=licences");
    tell("""
        update assets set reminded_on = current_date
        where status <> 'retired' and warranty_until between current_date and current_date + :days and (reminded_on is null or reminded_on < warranty_until - :days)
        returning 'The warranty on ' || name || ' (' || tag || ') ends on ' || warranty_until""", RENEWAL_DAYS, "/operations/assets");
    tell("""
        update asset_maintenance m set reminded_on = current_date from assets a
        where a.id = m.asset_id and a.status <> 'retired' and m.done_on is null and m.due_on <= current_date + :days and (m.reminded_on is null or m.reminded_on < m.due_on - :days)
        returning m.title || ' is due on ' || m.due_on || ' for ' || a.name || ' (' || a.tag || ')'""", MAINTENANCE_DAYS, "/operations/assets");
  }
}

/** Runs the reminders for every active workspace. */
@Component
@ConditionalOnProperty(name = "cb.reminders.worker-enabled", havingValue = "true")
class OperationsReminderWorker {
  private static final Logger log = LoggerFactory.getLogger(OperationsReminderWorker.class);
  private final OperationsReminders reminders;
  private final TenantDirectory tenants;

  OperationsReminderWorker(OperationsReminders reminders, TenantDirectory tenants) {
    this.reminders = reminders;
    this.tenants = tenants;
  }

  @Scheduled(fixedDelayString = "${cb.reminders.poll-millis:3600000}", initialDelayString = "${cb.reminders.initial-millis:120000}")
  void tick() {
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), () -> {
          reminders.run();
          return null;
        });
      } catch (RuntimeException e) {
        log.warn("Operations reminders failed for a workspace: {}", e.toString());
      }
    }
  }
}
