package com.companybrain.tenancy;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * What a late payment does to a cloud workspace (ADR 0041 decision 8). Counting from the day the payment failed, less any
 * days staff have added: days 0 to 7 send reminders to the owners and block nothing; days 8 to 21 make the workspace
 * read-only; from day 22 it is suspended. Its data stays until someone schedules deletion. Paying at any point restores full
 * access at once. Self-hosted installs never come here: their licence rule only blocks new people.
 */
@Service
public class AccessStates {
  static final int READ_ONLY_FROM = 8;
  static final int SUSPENDED_FROM = 22;
  private static final int[] REMINDER_DAYS = {0, 3, 7};
  private static final Logger log = LoggerFactory.getLogger(AccessStates.class);

  /** Where a workspace stands. {@code day} is null when no payment is late. */
  public record PaymentState(@Nullable OffsetDateTime failedAt, int graceDays, @Nullable Integer day, String stage, String accessMode,
      boolean suspendedForPayment) {}

  private record Row(String slug, String name, String status, @Nullable OffsetDateTime failedAt, int graceDays, int reminders, String accessMode,
      @Nullable String suspendedFor) {}

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final TenantDirectory directory;
  private final TenantProvisioning provisioning;
  private final AuditLog audit;
  private final Mailer mailer;
  private final CbProperties props;
  private final boolean scheduled;

  AccessStates(JdbcClient jdbc, TransactionTemplate tx, TenantDirectory directory, TenantProvisioning provisioning, AuditLog audit, Mailer mailer,
      CbProperties props, @Value("${cb.billing.payment-steps:true}") boolean scheduled) {
    this.jdbc = jdbc;
    this.tx = tx;
    this.directory = directory;
    this.provisioning = provisioning;
    this.audit = audit;
    this.mailer = mailer;
    this.props = props;
    this.scheduled = scheduled;
  }

  /** The provider says a payment failed. Repeats keep the first day, so the steps never restart. */
  public void paymentFailed(UUID tenantId) {
    boolean started = TenantContext.callAs(tenantId, () -> tx.execute(s -> {
      int n = jdbc.sql("update tenants set payment_failed_at = now(), payment_reminders = 0 where id = ? and payment_failed_at is null")
          .param(tenantId).update();
      if (n > 0) audit.record("billing.payment_failed", "tenant", tenantId, Map.of());
      return n > 0;
    }));
    if (started) apply(tenantId);
  }

  /** Paid: full access at once, and a workspace suspended for payment is reactivated. */
  public void paymentRecovered(UUID tenantId) {
    var row = row(tenantId);
    if (row == null || row.failedAt() == null && "full".equals(row.accessMode()) && row.suspendedFor() == null) return;
    TenantContext.callAs(tenantId, () -> tx.execute(s -> {
      jdbc.sql("""
              update tenants set payment_failed_at = null, payment_grace_days = 0, payment_reminders = 0, access_mode = 'full', suspended_for = null
              where id = ?""").param(tenantId).update();
      audit.record("billing.payment_recovered", "tenant", tenantId, Map.of());
      return null;
    }));
    if ("payment".equals(row.suspendedFor()) && "suspended".equals(row.status())) provisioning.setStatus(tenantId, true);
    directory.evict(row.slug());
  }

  public PaymentState state(UUID tenantId) {
    var row = row(tenantId);
    if (row == null) return new PaymentState(null, 0, null, "none", "full", false);
    Integer day = day(row);
    String stage = day == null ? "none" : day >= SUSPENDED_FROM ? "suspended" : day >= READ_ONLY_FROM ? "read_only" : "reminders";
    return new PaymentState(row.failedAt(), row.graceDays(), day, stage, row.accessMode(), "payment".equals(row.suspendedFor()));
  }

  @Scheduled(cron = "0 15 * * * *", zone = "UTC")
  void hourly() {
    if (scheduled) {
      applyAll();
      applyTrials();
    }
  }

  /**
   * A trial that has ended makes the workspace read-only, the same way a late payment does (ADR 0041 decision 22), and the owners
   * are told. Moving to another plan, or staff giving the trial more days, lifts it again. Returns how many workspaces changed.
   */
  public int applyTrials() {
    int changed = 0;
    var ended = jdbc.sql("""
            select id from tenants where plan = 'trial' and trial_ends_at < now() and access_mode = 'full' and payment_failed_at is null and status = 'active'""")
        .query(UUID.class).list();
    for (UUID id : ended) {
      try {
        var row = row(id);
        TenantContext.callAs(id, () -> tx.execute(s -> {
          jdbc.sql("update tenants set access_mode = 'read_only', read_only_for = 'trial' where id = ?").param(id).update();
          audit.record("billing.trial_ended", "tenant", id, Map.of());
          return null;
        }));
        String link = props.workspaceUrl(row.slug()) + "/admin/billing";
        for (var o : owners(id)) {
          mailer.send(o[1], "The trial of " + row.name() + " has ended",
              "Hello " + o[0] + ",\n\nThe trial of " + row.name() + " on Company Brain has ended, so it is read-only for now: people can still sign in, read and "
                  + "export, but not change anything. Nothing has been deleted.\n\nChoose a plan to keep working:\n" + link + "\n");
        }
        directory.evict(row.slug());
        changed++;
      } catch (RuntimeException e) {
        log.warn("Ending the trial failed for workspace {}", id, e);
      }
    }
    var lifted = jdbc.sql("""
            select id from tenants where read_only_for = 'trial' and (plan <> 'trial' or trial_ends_at is null or trial_ends_at > now())""")
        .query(UUID.class).list();
    for (UUID id : lifted) liftTrial(id);
    return changed + lifted.size();
  }

  /** Full access again once a workspace is off the trial or its trial was extended. Does nothing otherwise. */
  public void liftTrial(UUID id) {
    var slug = TenantContext.callAs(id, () -> tx.execute(s -> {
      var changed = jdbc.sql("""
              update tenants set access_mode = case when payment_failed_at is null then 'full' else access_mode end, read_only_for = null
              where id = ? and read_only_for = 'trial' and (plan <> 'trial' or trial_ends_at is null or trial_ends_at > now()) returning slug""")
          .param(id).query(String.class).optional();
      changed.ifPresent(x -> audit.record("billing.full_access", "tenant", id, Map.of("trial", "lifted")));
      return changed.orElse(null);
    }));
    if (slug != null) directory.evict(slug);
  }

  public void applyAll() {
    for (UUID id : jdbc.sql("select id from tenants where payment_failed_at is not null").query(UUID.class).list()) {
      try {
        apply(id);
      } catch (RuntimeException e) {
        log.warn("Payment steps failed for workspace {}", id, e);
      }
    }
  }

  /** Brings one workspace to the step its late payment has reached, forwards or (after staff add days) back. */
  public void apply(UUID tenantId) {
    var row = row(tenantId);
    if (row == null || row.failedAt() == null) return;
    int day = day(row);
    boolean changed = false;

    int due = (int) java.util.Arrays.stream(REMINDER_DAYS).filter(d -> d <= day).count();
    if (row.reminders() < due) {
      remind(tenantId, row, day);
      TenantContext.callAs(tenantId, () -> jdbc.sql("update tenants set payment_reminders = ? where id = ?").params(due, tenantId).update());
    }

    String mode = day >= READ_ONLY_FROM ? "read_only" : "full";
    if (!mode.equals(row.accessMode())) {
      TenantContext.callAs(tenantId, () -> tx.execute(s -> {
        jdbc.sql("update tenants set access_mode = ? where id = ?").params(mode, tenantId).update();
        audit.record("read_only".equals(mode) ? "billing.read_only" : "billing.full_access", "tenant", tenantId, Map.of("day", day));
        return null;
      }));
      changed = true;
    }

    boolean suspended = "suspended".equals(row.status());
    if (day >= SUSPENDED_FROM && !suspended) {
      provisioning.setStatus(tenantId, false);
      TenantContext.callAs(tenantId, () -> jdbc.sql("update tenants set suspended_for = 'payment' where id = ?").param(tenantId).update());
      changed = true;
    } else if (day < SUSPENDED_FROM && suspended && "payment".equals(row.suspendedFor())) {
      TenantContext.callAs(tenantId, () -> jdbc.sql("update tenants set suspended_for = null where id = ?").param(tenantId).update());
      provisioning.setStatus(tenantId, true);
      changed = true;
    }
    if (changed) directory.evict(row.slug());
  }

  private void remind(UUID tenantId, Row row, int day) {
    String link = props.workspaceUrl(row.slug()) + "/admin/billing";
    String next = day < READ_ONLY_FROM
        ? "If it isn't settled, " + row.name() + " becomes read-only in " + (READ_ONLY_FROM - day) + " day" + (READ_ONLY_FROM - day == 1 ? "" : "s")
            + ": people can still sign in, read and export, but not change anything."
        : row.name() + " is read-only until it is settled.";
    var owners = owners(tenantId);
    for (var o : owners) {
      mailer.send(o[1], "A payment for " + row.name() + " didn't go through",
          "Hello " + o[0] + ",\n\nThe latest payment for " + row.name() + " on Company Brain didn't go through.\n\n" + next
              + "\n\nUpdate the payment details in Billing:\n" + link + "\n");
    }
  }


  /** The workspace's owners' names and addresses. In a transaction, so row-level security sees this workspace. */
  private java.util.List<String[]> owners(UUID tenantId) {
    return TenantContext.callAs(tenantId, () -> tx.execute(s -> jdbc.sql("""
            select distinct u.name, u.email
            from memberships m join users u on u.id = m.user_id
            join role_assignments a on a.tenant_id = m.tenant_id and a.principal_type = 'membership' and a.principal_id = m.id and a.scope_type = 'tenant'
              and (a.expires_at is null or a.expires_at > now())
            join roles r on r.id = a.role_id and r.key = 'owner'
            where m.tenant_id = ? and m.status = 'active'""").param(tenantId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).list()));
  }

  @Nullable
  private static Integer day(Row row) {
    if (row.failedAt() == null) return null;
    long days = Duration.between(row.failedAt(), OffsetDateTime.now()).toDays();
    return (int) Math.max(-row.graceDays(), days - row.graceDays());
  }

  @Nullable
  private Row row(UUID tenantId) {
    return TenantContext.callAs(tenantId, () -> jdbc.sql("""
            select slug, name, status, payment_failed_at, payment_grace_days, payment_reminders, access_mode, suspended_for from tenants where id = ?""")
        .param(tenantId)
        .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class), rs.getInt(5), rs.getInt(6),
            rs.getString(7), rs.getString(8)))
        .optional().orElse(null));
  }
}
