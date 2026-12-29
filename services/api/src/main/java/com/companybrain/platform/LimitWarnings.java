package com.companybrain.platform;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Tells a workspace's owners when it reaches 80% and 100% of its seats, storage or AI allowance, once each a month (ADR 0041,
 * stage 3). At 100% the limit itself acts where it is checked: no new people, no new uploads, no more AI calls. Nothing
 * already stored is ever removed.
 */
@Service
class LimitWarnings {
  private static final Logger log = LoggerFactory.getLogger(LimitWarnings.class);

  private final PlatformDb db;
  private final WorkspaceCommercial commercial;
  private final Mailer mailer;
  private final CbProperties props;
  private final boolean scheduled;

  LimitWarnings(PlatformDb db, WorkspaceCommercial commercial, Mailer mailer, CbProperties props,
      @Value("${cb.platform.limit-warnings:true}") boolean scheduled) {
    this.db = db;
    this.commercial = commercial;
    this.mailer = mailer;
    this.props = props;
    this.scheduled = scheduled;
  }

  @Scheduled(cron = "0 25 * * * *", zone = "UTC")
  void hourly() {
    if (scheduled) checkAll();
  }

  /** Returns how many warnings were sent. */
  int checkAll() {
    int sent = 0;
    var ids = db.jdbc().sql("select id from tenants where status = 'active'").query(UUID.class).list();
    for (UUID id : ids) {
      try {
        sent += check(id);
      } catch (RuntimeException e) {
        log.warn("Limit check failed for workspace {}", id, e);
      }
    }
    return sent;
  }

  int check(UUID id) {
    var view = commercial.entitlements(id);
    int sent = 0;
    for (var l : view.limits()) {
      if (l.limit() == null || l.limit() <= 0) continue;
      int level = l.used() >= l.limit() ? 100 : l.used() * 100 >= l.limit() * 80 ? 80 : 0;
      if (level == 0) continue;
      LocalDate month = LocalDate.now(ZoneOffset.UTC).withDayOfMonth(1);
      int fresh = db.jdbc().sql("insert into platform.limit_alerts (workspace_id, kind, level, month) values (?, ?, ?, ?) on conflict do nothing")
          .params(id, l.kind(), level, month).update();
      if (fresh == 0) continue;
      tell(id, l.kind(), level);
      sent++;
    }
    return sent;
  }

  private void tell(UUID id, String kind, int level) {
    var t = db.jdbc().sql("select slug, name from tenants where id = ?").param(id).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).single();
    String what = switch (kind) {
      case "seats" -> "seats";
      case "storage" -> "storage";
      default -> "AI allowance for this month";
    };
    String then = switch (kind) {
      case "seats" -> "New people can't join until seats are added or someone leaves.";
      case "storage" -> "New files can't be uploaded until space is freed or the plan changes. Nothing already stored is removed.";
      default -> "AI features pause until next month or until the plan changes.";
    };
    String subject = level >= 100 ? t[1] + " has used all its " + what : t[1] + " has used 80% of its " + what;
    String body = (level >= 100 ? t[1] + " has reached its " + what + ". " + then : t[1] + " is close to its " + what + ". At 100%: " + then)
        + "\n\nSee the plan and change it in Billing:\n" + props.workspaceUrl(t[0]) + "/admin/billing\n";
    List<String[]> owners = db.jdbc().sql("select name, email from cb_tenant_owners(?)").param(id)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).list();
    for (var o : owners) mailer.send(o[1], subject, "Hello " + o[0] + ",\n\n" + body);
  }
}
