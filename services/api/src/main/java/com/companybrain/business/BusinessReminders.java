package com.companybrain.business;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.work.Tasks;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Tells people about contracts that are about to end, invoices about to fall due, invoices to customers that
 * are overdue (ADR 0047) and follow-ups that are due (ADR 0040). Each is said once; moving the date later means it is said again in time.
 */
@Service
@Transactional
class BusinessReminders {
  static final int CONTRACT_DAYS = 30;
  static final int INVOICE_DAYS = 3;
  private final JdbcClient jdbc;
  private final Notifications notifications;
  private final PermissionService permissions;

  BusinessReminders(JdbcClient jdbc, Notifications notifications, PermissionService permissions) {
    this.jdbc = jdbc;
    this.notifications = notifications;
    this.permissions = permissions;
  }

  private record Due(UUID id, String title, LocalDate on, UUID who, String extra) {}

  private List<Due> due(String sql, Object... params) {
    return jdbc.sql(sql).params(params).query((rs, n) -> new Due(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, LocalDate.class), rs.getObject(4, UUID.class), rs.getString(5))).list();
  }

  void run() {
    for (var c : due("""
        update crm_contracts k set reminded_on = current_date from crm_customers c
        where c.id = k.customer_id and k.status = 'active' and k.ends_on between current_date and current_date + ? and (k.reminded_on is null or k.reminded_on < k.ends_on - ?)
        returning k.id, k.title, k.ends_on, c.owner_id, c.id::text""", CONTRACT_DAYS, CONTRACT_DAYS)) {
      notifications.notify(c.who(), NotificationType.REMINDER, "A contract ends on " + c.on() + ": " + c.title(), null, "/operations/crm/contracts/" + c.id(), null);
    }
    for (var v : due("""
        update crm_invoices v set reminded_on = current_date from crm_customers c
        where c.id = v.customer_id and v.status = 'issued' and v.due_on < current_date and (v.reminded_on is null or v.reminded_on < v.due_on)
        returning v.id, 'INV-' || lpad(v.number::text, 4, '0'), v.due_on, c.owner_id, c.name""")) {
      notifications.notify(v.who(), NotificationType.REMINDER, "Invoice " + v.title() + " to " + v.extra() + " was due on " + v.on() + " and isn't paid", null, "/operations/crm/invoices/" + v.id(), null);
    }
    var invoices = due("""
        update invoices i set reminded_on = current_date from vendors v
        where v.id = i.vendor_id and i.status in ('received', 'approved') and i.due_on <= current_date + ? and (i.reminded_on is null or i.reminded_on < i.due_on - ?)
        returning i.id, i.number, i.due_on, null::uuid, v.name""", INVOICE_DAYS, INVOICE_DAYS);
    if (!invoices.isEmpty()) {
      var finance = permissions.membersWithTenantPermission(Permissions.FINANCE_MANAGE);
      for (var i : invoices) notifications.notify(finance, NotificationType.REMINDER, "Invoice " + i.title() + " from " + i.extra() + " is due on " + i.on(), null, "/operations/procurement?tab=invoices", null);
    }
    for (var f : due("""
        update crm_followups f set reminded_on = current_date from tasks t join projects p on p.id = t.project_id, crm_customers c
        where t.id = f.task_id and c.id = f.customer_id and t.completed_at is null and t.status_kind <> 'canceled' and p.archived_at is null
          and t.due_date <= current_date and (f.reminded_on is null or f.reminded_on < t.due_date)
        returning t.id, t.title, t.due_date, case when t.assignee_type = 'membership' then t.assignee_id else f.created_by end, p.key || '-' || t.number""")) {
      notifications.notify(f.who(), NotificationType.REMINDER, "Follow-up due: " + f.title(), null, Tasks.link(f.extra()), null);
    }
  }
}

/** Runs the reminders for every active workspace. */
@Component
@ConditionalOnProperty(name = "cb.reminders.worker-enabled", havingValue = "true")
class BusinessReminderWorker {
  private static final Logger log = LoggerFactory.getLogger(BusinessReminderWorker.class);
  private final BusinessReminders reminders;
  private final TenantDirectory tenants;

  BusinessReminderWorker(BusinessReminders reminders, TenantDirectory tenants) {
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
        log.warn("Business reminders failed for a workspace: {}", e.toString());
      }
    }
  }
}
