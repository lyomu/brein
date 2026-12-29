package com.companybrain.notifications;

import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Sends notifications and serves each member's own inbox and delivery choices. */
@Service
@Transactional
public class Notifications {
  public record Notification(UUID id, String type, String title, @Nullable String body, @Nullable String link,
      @Nullable UUID actorId, @Nullable String actorName, OffsetDateTime createdAt, @Nullable OffsetDateTime readAt) {}

  public record Inbox(List<Notification> items, int unread) {}

  public record Preference(String type, String label, String description, boolean inApp, boolean email) {}

  private final JdbcClient jdbc;
  private final Outbox outbox;
  private final Mailer mailer;
  private final CbProperties props;

  Notifications(JdbcClient jdbc, Outbox outbox, Mailer mailer, CbProperties props) {
    this.jdbc = jdbc;
    this.outbox = outbox;
    this.mailer = mailer;
    this.props = props;
  }

  /**
   * Notifies members of the current workspace. The person who caused it is never notified about
   * their own action, deactivated members are skipped, and each recipient's choices decide whether
   * it appears in the app, arrives by email, both, or neither. Email goes out only once the change
   * has been saved.
   *
   * @param link a path inside the workspace, such as /people/teams
   */
  public void notify(Collection<UUID> recipients, NotificationType type, String title, @Nullable String body,
      @Nullable String link, @Nullable UUID actorId) {
    UUID tenantId = TenantContext.require();
    var mail = new ArrayList<String[]>();
    for (UUID recipient : new LinkedHashSet<>(recipients)) {
      if (recipient == null || recipient.equals(actorId)) continue;
      var target = jdbc.sql("""
              select u.email from memberships m join users u on u.id = m.user_id
              where m.id = ? and m.status = 'active'""")
          .param(recipient).query(String.class).optional().orElse(null);
      if (target == null) continue;
      var pref = preference(recipient, type);
      if (pref.inApp()) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                insert into notifications (id, tenant_id, recipient_id, type, title, body, link, actor_id)
                values (?, ?, ?, ?, ?, ?, ?, ?)""")
            .params(id, tenantId, recipient, type.key, title, body, link, actorId).update();
        // The live nudge carries no content: other members on the channel learn nothing but an id.
        outbox.publish("notification.created", Map.of("recipientId", recipient));
      }
      if (pref.email()) mail.add(new String[] {target, title, body});
    }
    if (mail.isEmpty()) return;
    // Read directly rather than through the tenancy module, which itself depends on modules that notify.
    String[] tenant = jdbc.sql("select slug, name from tenants where id = ?").param(tenantId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).single();
    String base = props.workspaceUrl(tenant[0]);
    Runnable send = () -> mail.forEach(m -> mailer.send(m[0], m[1] + " · " + tenant[1],
        (m[2] == null ? "" : m[2] + "\n\n") + "Open Company Brain: " + base + (link == null ? "" : link)
            + "\n\nChange which emails you get: " + base + "/account/preferences"));
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          send.run();
        }
      });
    } else {
      send.run();
    }
  }

  public void notify(UUID recipient, NotificationType type, String title, @Nullable String body, @Nullable String link,
      @Nullable UUID actorId) {
    notify(List.of(recipient), type, title, body, link, actorId);
  }

  @Transactional(readOnly = true)
  public Inbox inbox(int limit) {
    UUID me = CurrentUser.require().membershipId();
    var items = jdbc.sql("""
            select n.id, n.type, n.title, n.body, n.link, n.actor_id, u.name, n.created_at, n.read_at
            from notifications n
            left join memberships m on m.id = n.actor_id
            left join users u on u.id = m.user_id
            where n.recipient_id = ?
            order by n.created_at desc limit ?""")
        .params(me, Math.max(1, Math.min(limit, 100)))
        .query((rs, n) -> new Notification(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getObject(6, UUID.class), rs.getString(7), rs.getObject(8, OffsetDateTime.class),
            rs.getObject(9, OffsetDateTime.class)))
        .list();
    int unread = jdbc.sql("select count(*) from notifications where recipient_id = ? and read_at is null").param(me)
        .query(Integer.class).single();
    return new Inbox(items, unread);
  }

  public void markRead(UUID id) {
    int n = jdbc.sql("update notifications set read_at = coalesce(read_at, now()) where id = ? and recipient_id = ?")
        .params(id, CurrentUser.require().membershipId()).update();
    if (n == 0) throw ApiException.notFound("That notification doesn't exist.");
  }

  public void markAllRead() {
    jdbc.sql("update notifications set read_at = now() where recipient_id = ? and read_at is null")
        .param(CurrentUser.require().membershipId()).update();
  }

  @Transactional(readOnly = true)
  public List<Preference> preferences() {
    UUID me = CurrentUser.require().membershipId();
    return java.util.Arrays.stream(NotificationType.values()).map(t -> preference(me, t)).toList();
  }

  public Preference setPreference(String typeKey, boolean inApp, boolean email) {
    var type = NotificationType.byKey(typeKey).orElseThrow(() -> ApiException.notFound("That notification type doesn't exist."));
    UUID me = CurrentUser.require().membershipId();
    jdbc.sql("""
            insert into notification_preferences (tenant_id, membership_id, type, in_app, email) values (?, ?, ?, ?, ?)
            on conflict (membership_id, type) do update set in_app = excluded.in_app, email = excluded.email, updated_at = now()""")
        .params(TenantContext.require(), me, type.key, inApp, email).update();
    return new Preference(type.key, type.label, type.description, inApp, email);
  }

  private Preference preference(UUID membershipId, NotificationType type) {
    return jdbc.sql("select in_app, email from notification_preferences where membership_id = ? and type = ?")
        .params(membershipId, type.key)
        .query((rs, n) -> new Preference(type.key, type.label, type.description, rs.getBoolean(1), rs.getBoolean(2)))
        .optional()
        .orElse(new Preference(type.key, type.label, type.description, type.inAppByDefault, type.emailByDefault));
  }
}
