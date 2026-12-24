package com.companybrain.mail;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.storage.AttachmentScanner;
import com.companybrain.storage.ObjectStore;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** What a manager needs to see to know mail is flowing: sync lag, live connections, send queue, bounces, scanning (ADR 0037). */
@Service
public class MailHealth {
  /** A mailbox that hasn't synced in this long is shown as behind. */
  static final long BEHIND_SECONDS = 600;

  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final ObjectProvider<MailIdleWatcher> idle;
  private final AttachmentScanner scanner;
  private final ObjectStore store;
  private final String brainDomain;

  MailHealth(JdbcClient jdbc, Mailboxes mailboxes, ObjectProvider<MailIdleWatcher> idle, AttachmentScanner scanner, ObjectStore store,
      @Value("${cb.mail.brain-domain:mail.brain.example}") String brainDomain) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.idle = idle;
    this.scanner = scanner;
    this.store = store;
    this.brainDomain = brainDomain;
  }

  public record MailboxHealthRow(UUID id, String address, @Schema(allowableValues = {"personal", "shared"}) String kind,
      @Schema(allowableValues = {"new", "ok", "needs_attention"}) String health, String healthDetail, @Nullable OffsetDateTime lastSync,
      @Nullable Long lagSeconds, boolean behind, boolean live, int queued, int failedLastDay, int sentLastDay, int attachmentsWaiting, int attachmentsBlocked) {}

  public record MailHealthView(List<MailboxHealthRow> mailboxes, int suppressedAddresses, int bouncesLastWeek, @Nullable Long oldestQueuedSeconds,
      int domainsBroken, boolean scannerConfigured, boolean fileStoreEnabled, boolean liveUpdatesEnabled, boolean brainDomainIsPlaceholder) {}

  @Transactional(readOnly = true)
  public MailHealthView view() {
    if (!mailboxes.manager(CurrentUser.require().membershipId())) throw ApiException.forbidden("Only managers can see mail health.");
    var watcher = idle.getIfAvailable();
    var rows = jdbc.sql("""
        select b.id, b.address, b.kind, b.health, b.health_detail, b.last_sync,
          case when b.last_sync is null then null else extract(epoch from now() - b.last_sync)::bigint end,
          (select count(*) from mail_outbound o where o.mailbox_id = b.id and o.status in ('queued', 'sending')),
          (select count(*) from mail_outbound o where o.mailbox_id = b.id and o.status = 'failed' and o.created_at > now() - interval '1 day'),
          (select count(*) from mail_outbound o where o.mailbox_id = b.id and o.status = 'sent' and o.created_at > now() - interval '1 day'),
          (select count(*) from mail_attachments a join mail_messages m on m.id = a.message_id where m.mailbox_id = b.id and a.scan_status = 'pending'),
          (select count(*) from mail_attachments a join mail_messages m on m.id = a.message_id where m.mailbox_id = b.id and a.scan_status = 'infected')
        from mailboxes b where b.disconnected_at is null order by b.address""")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          Long lag = rs.getObject(7, Long.class);
          boolean broken = "needs_attention".equals(rs.getString(4));
          return new MailboxHealthRow(id, rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, OffsetDateTime.class), lag,
              broken || (lag != null && lag > BEHIND_SECONDS), watcher != null && watcher.isWatching(id), rs.getInt(8), rs.getInt(9), rs.getInt(10), rs.getInt(11), rs.getInt(12));
        }).list();
    int suppressed = jdbc.sql("select count(*) from mail_suppressions").query(Integer.class).single();
    int bounces = jdbc.sql("select count(*) from mail_suppressions where created_at > now() - interval '7 days'").query(Integer.class).single();
    Long oldest = jdbc.sql("select extract(epoch from now() - min(created_at))::bigint from mail_outbound where status in ('queued', 'sending')")
        .query((rs, n) -> rs.getObject(1, Long.class)).optional().orElse(null);
    int broken = jdbc.sql("select count(*) from mail_domains where status = 'broken'").query(Integer.class).single();
    return new MailHealthView(rows, suppressed, bounces, oldest, broken, scanner.configured(), store.enabled(), watcher != null, "mail.brain.example".equals(brainDomain));
  }
}
