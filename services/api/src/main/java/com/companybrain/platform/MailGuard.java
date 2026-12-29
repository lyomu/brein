package com.companybrain.platform;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import com.companybrain.tenancy.Pauses;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * Pauses a workspace's outgoing mail by itself when too much of it bounces or is reported as spam (ADR 0041, stage 4): over 5%
 * bounces, or over 0.1% complaints with at least 3 of them, in the last day, and only once 100 messages have gone out, so one
 * bad address can't trigger it. The workspace's owners are told at once. Mail sent through a workspace's own server isn't
 * counted: those servers don't report bounces back.
 */
@Service
class MailGuard {
  static final int MIN_SENT = 100;
  static final int MIN_COMPLAINTS = 3;
  private static final Logger log = LoggerFactory.getLogger(MailGuard.class);
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private static final StaffAudit.Actor SYSTEM = new StaffAudit.Actor(null, "Company Brain", null);

  private final PlatformDb db;
  private final StaffAudit audit;
  private final Pauses pauses;
  private final StaffAlerts alerts;
  private final Mailer mailer;
  private final CbProperties props;
  private final boolean scheduled;

  MailGuard(PlatformDb db, StaffAudit audit, Pauses pauses, StaffAlerts alerts, Mailer mailer, CbProperties props,
      @Value("${cb.platform.mail-guard:true}") boolean scheduled) {
    this.db = db;
    this.audit = audit;
    this.pauses = pauses;
    this.alerts = alerts;
    this.mailer = mailer;
    this.props = props;
    this.scheduled = scheduled;
  }

  /** Whether a day's figures should pause sending. */
  static boolean tooMany(long sent, long bounces, long complaints) {
    if (sent < MIN_SENT) return false;
    return bounces * 100 > sent * 5 || (complaints >= MIN_COMPLAINTS && complaints * 1000 > sent);
  }

  @Scheduled(cron = "0 */10 * * * *", zone = "UTC")
  void tick() {
    if (scheduled) checkAll();
  }

  /** Returns how many workspaces it paused. */
  int checkAll() {
    var rows = db.jdbc().sql("""
            select s.tenant_id, s.sent, s.bounces, s.complaints from cb_mail_send_stats() s
            where not exists (select 1 from platform.pauses p where p.kind = 'mail' and p.ended_at is null and (p.workspace_id = s.tenant_id or p.workspace_id is null))""")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getLong(2), rs.getLong(3), rs.getLong(4)}).list();
    int paused = 0;
    for (var r : rows) {
      long sent = (Long) r[1], bounces = (Long) r[2], complaints = (Long) r[3];
      if (!tooMany(sent, bounces, complaints)) continue;
      try {
        pause((UUID) r[0], sent, bounces, complaints);
        paused++;
      } catch (RuntimeException e) {
        log.warn("Could not pause mail for workspace {}", r[0], e);
      }
    }
    if (paused > 0) pauses.forget();
    return paused;
  }

  private void pause(UUID id, long sent, long bounces, long complaints) {
    String why = "In the last day " + sent + " messages went out; " + bounces + " bounced and " + complaints + " were reported as spam.";
    var t = db.jdbc().sql("select slug, name from tenants where id = ?").param(id).query((rs, n) -> new StaffAudit.Workspace(id, rs.getString(1), rs.getString(2))).single();
    boolean added = db.inTx(() -> {
      int n = db.jdbc().sql("""
              insert into platform.pauses (id, workspace_id, kind, source, reason, created_by) values (?, ?, 'mail', 'auto', ?, 'Company Brain')
              on conflict do nothing""").params(UUID.randomUUID(), id, why).update();
      if (n == 0) return false;
      var details = Map.of("kind", "mail", "sent", sent, "bounces", bounces, "complaints", complaints);
      audit.recordAs(SYSTEM, "pause.started", t, "mail", why, null, details);
      db.jdbc().sql("select cb_platform_audit(?, null, 'Company Brain', 'platform.mail_paused', cast(? as jsonb))").params(id, JSON.writeValueAsString(details))
          .query((rs, k) -> 1).list();
      return true;
    });
    if (!added) return;
    String subject = "Outgoing mail from " + t.name() + " is paused";
    String body = why + "\n\nTo protect delivery for everyone, mail from " + t.name() + " is held until our team has looked at it. Nothing is lost: "
        + "held messages stay queued and go out when the pause ends. Check for old or mistyped addresses in your recent sends, then reply to this email.\n\n"
        + props.workspaceUrl(t.slug()) + "/mail\n";
    for (var o : db.jdbc().sql("select name, email from cb_tenant_owners(?)").param(id).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).list()) {
      mailer.send(o[1], subject, "Hello " + o[0] + ",\n\n" + body);
    }
    alerts.raise("pause:auto:" + id, t.name() + ": outgoing mail paused automatically", why);
  }
}
