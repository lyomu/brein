package com.companybrain.mail;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Reading mail: thread lists and threads, always limited to mailboxes the person may open (ADR 0037). */
@Service
@Transactional(readOnly = true)
public class MailInbox {
  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;

  MailInbox(JdbcClient jdbc, Mailboxes mailboxes) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
  }

  public record ThreadRow(UUID id, UUID mailboxId, String subject, List<String> participants, OffsetDateTime lastMessageAt, int messageCount,
      @Schema(allowableValues = {"open", "waiting", "closed"}) String status, @Nullable UUID assigneeId, boolean unread, String snippet) {}

  public record AttachmentView(UUID id, String fileName, String contentType, long sizeBytes,
      @Schema(allowableValues = {"pending", "clean", "infected", "skipped"}) String scanStatus,
      @Nullable String contentId) {}

  public record MailMessageView(UUID id, String fromAddr, String fromName, List<String> to, List<String> cc, String subject, OffsetDateTime sentAt,
      String body, boolean hasHtml, @Nullable String html, List<String> flags, @Schema(allowableValues = {"in", "out"}) String direction, List<AttachmentView> attachments) {}

  public record ThreadDetail(ThreadRow thread, List<MailMessageView> messages) {}

  private UUID me() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Mail is for workspace members.");
    return me.membershipId();
  }

  private static List<String> list(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    var a = rs.getArray(i);
    return a == null ? List.of() : List.of((String[]) a.getArray());
  }

  private static final String THREAD = """
      select t.id, t.mailbox_id, t.subject, t.participants, t.last_message_at, t.message_count, t.status, t.assignee_id,
             exists (select 1 from mail_messages u where u.thread_id = t.id and u.direction = 'in' and not ('seen' = any(u.flags))),
             coalesce((select l.snippet from mail_messages l where l.thread_id = t.id order by l.sent_at desc limit 1), '')
      from mail_threads t""";

  private static ThreadRow thread(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    return new ThreadRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), list(rs, 4), rs.getObject(5, OffsetDateTime.class),
        rs.getInt(6), rs.getString(7), rs.getObject(8, UUID.class), rs.getBoolean(9), rs.getString(10));
  }

  /** Threads of one mailbox. `folder` is a role (inbox, sent, archive, trash, ...) or "all"; `q` searches subject, text and sender. */
  public List<ThreadRow> threads(UUID mailboxId, @Nullable String folder, @Nullable String q, @Nullable String status, int limit, @Nullable OffsetDateTime before) {
    if (!mailboxes.canOpen(mailboxId, me())) throw ApiException.notFound("That mailbox doesn't exist.");
    String role = folder == null || folder.isBlank() ? "inbox" : folder;
    String query = q == null || q.isBlank() ? null : q.strip();
    return jdbc.sql(THREAD + """
         \s where t.mailbox_id = :b
           and (:role = 'all' or exists (select 1 from mail_messages m join mail_folders f on f.id = m.folder_id where m.thread_id = t.id and f.role = :role))
           and (cast(:q as text) is null or exists (select 1 from mail_messages s where s.thread_id = t.id and s.search @@ plainto_tsquery('simple', cast(:q as text))))
           and (cast(:status as text) is null or t.status = cast(:status as text))
           and (cast(:before as timestamptz) is null or t.last_message_at < cast(:before as timestamptz))
         order by t.last_message_at desc limit :lim""")
        .param("b", mailboxId).param("role", role).param("q", query).param("status", status).param("before", before).param("lim", Math.max(1, Math.min(100, limit)))
        .query(MailInbox::thread).list();
  }

  public ThreadDetail thread(UUID id) {
    var row = jdbc.sql(THREAD + " where t.id = :id").param("id", id).query(MailInbox::thread).optional()
        .orElseThrow(() -> ApiException.notFound("That conversation doesn't exist."));
    if (!mailboxes.canOpen(row.mailboxId(), me())) throw ApiException.notFound("That conversation doesn't exist.");
    var messages = jdbc.sql("""
        select id, from_addr, from_name, to_addrs, cc_addrs, subject, sent_at, body_text, has_html, body_html, flags, direction
        from mail_messages where thread_id = :t order by sent_at""").param("t", id)
        .query((rs, n) -> new MailMessageView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), list(rs, 4), list(rs, 5), rs.getString(6),
            rs.getObject(7, OffsetDateTime.class), rs.getString(8), rs.getBoolean(9), rs.getString(10), list(rs, 11), rs.getString(12), List.of()))
        .list().stream().map(m -> new MailMessageView(m.id(), m.fromAddr(), m.fromName(), m.to(), m.cc(), m.subject(), m.sentAt(), m.body(), m.hasHtml(), m.html(), m.flags(),
            m.direction(), jdbc.sql("select id, file_name, content_type, size_bytes, scan_status, content_id from mail_attachments where message_id = :m order by file_name").param("m", m.id())
                .query((rs, n) -> new AttachmentView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getLong(4), rs.getString(5), rs.getString(6))).list())).toList();
    return new ThreadDetail(row, messages);
  }
}
