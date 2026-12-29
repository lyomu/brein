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
      @Schema(allowableValues = {"open", "waiting", "closed"}) String status, @Nullable UUID assigneeId, boolean unread, String snippet, String fromName,
      boolean starred, boolean hasAttachments, @Nullable OffsetDateTime replyDueAt) {}

  public record AttachmentView(UUID id, String fileName, String contentType, long sizeBytes,
      @Schema(allowableValues = {"pending", "clean", "infected", "skipped"}) String scanStatus,
      @Nullable String contentId) {}

  public record MailMessageView(UUID id, String fromAddr, String fromName, List<String> to, List<String> cc, String subject, OffsetDateTime sentAt,
      String body, boolean hasHtml, @Nullable String html, List<String> flags, @Schema(allowableValues = {"in", "out"}) String direction, List<AttachmentView> attachments) {}

  /** A reply written in Brain that the mail host hasn't given back yet: waiting, sending, refused, or just sent. */
  public record PendingSend(UUID id, List<String> to, List<String> cc, String subject, String body, @Nullable String bodyHtml,
      @Schema(allowableValues = {"queued", "sending", "sent", "failed", "cancelled"}) String status, @Nullable String lastError, OffsetDateTime createdAt,
      OffsetDateTime sendAfter) {}

  public record ThreadDetail(ThreadRow thread, List<MailMessageView> messages, List<PendingSend> outgoing) {}

  public record Contact(String address, String name) {}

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
             coalesce((select l.snippet from mail_messages l where l.thread_id = t.id order by l.sent_at desc limit 1), ''),
             coalesce((select coalesce(nullif(l.from_name, ''), l.from_addr) from mail_messages l where l.thread_id = t.id order by l.sent_at desc limit 1), ''),
             exists (select 1 from mail_messages u where u.thread_id = t.id and 'flagged' = any(u.flags)),
             exists (select 1 from mail_messages u join mail_attachments a on a.message_id = u.id where u.thread_id = t.id and a.content_id is null),
             case when t.first_responded_at is null and t.waiting_since is null and t.status <> 'closed' then t.first_response_due_at end
      from mail_threads t""";

  private static ThreadRow thread(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    return new ThreadRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), list(rs, 4), rs.getObject(5, OffsetDateTime.class),
        rs.getInt(6), rs.getString(7), rs.getObject(8, UUID.class), rs.getBoolean(9), rs.getString(10), rs.getString(11), rs.getBoolean(12), rs.getBoolean(13),
        rs.getObject(14, OffsetDateTime.class));
  }

  /**
   * Threads of one mailbox. `folder` is a role (inbox, sent, drafts, archive, junk, trash), "starred",
   * or "all" (everything but Junk and Trash); `q` searches subject, text and sender. `unread` and
   * `attachments` narrow the list further.
   */
  public List<ThreadRow> threads(UUID mailboxId, @Nullable String folder, @Nullable String q, @Nullable String status, int limit, @Nullable OffsetDateTime before,
      boolean unread, boolean attachments) {
    if (!mailboxes.canOpen(mailboxId, me())) throw ApiException.notFound("That mailbox doesn't exist.");
    String role = folder == null || folder.isBlank() ? "inbox" : folder;
    String query = q == null || q.isBlank() ? null : q.strip();
    return jdbc.sql(THREAD + """
         \s where t.mailbox_id = :b
           and (case :role
                  when 'all' then exists (select 1 from mail_messages m join mail_folders f on f.id = m.folder_id where m.thread_id = t.id and f.role not in ('junk', 'trash'))
                  when 'starred' then exists (select 1 from mail_messages m join mail_folders f on f.id = m.folder_id
                                              where m.thread_id = t.id and 'flagged' = any(m.flags) and f.role not in ('junk', 'trash'))
                  else exists (select 1 from mail_messages m join mail_folders f on f.id = m.folder_id where m.thread_id = t.id and f.role = :role) end)
           and (cast(:q as text) is null or exists (select 1 from mail_messages s where s.thread_id = t.id and s.search @@ plainto_tsquery('simple', cast(:q as text))))
           and (cast(:status as text) is null or t.status = cast(:status as text))
           and (cast(:before as timestamptz) is null or t.last_message_at < cast(:before as timestamptz))
           and (not :unread or exists (select 1 from mail_messages u where u.thread_id = t.id and u.direction = 'in' and not ('seen' = any(u.flags))))
           and (not :att or exists (select 1 from mail_messages u join mail_attachments a on a.message_id = u.id where u.thread_id = t.id and a.content_id is null))
         order by t.last_message_at desc limit :lim""")
        .param("b", mailboxId).param("role", role).param("q", query).param("status", status).param("before", before).param("lim", Math.max(1, Math.min(100, limit)))
        .param("unread", unread).param("att", attachments)
        .query(MailInbox::thread).list();
  }

  /** Unread conversations per folder, plus starred ones and the person's own drafts, for the folder list. */
  public java.util.Map<String, Integer> counts(UUID mailboxId) {
    UUID me = me();
    if (!mailboxes.canOpen(mailboxId, me)) throw ApiException.notFound("That mailbox doesn't exist.");
    var out = new java.util.LinkedHashMap<String, Integer>();
    jdbc.sql("""
        select f.role, count(distinct m.thread_id) from mail_messages m join mail_folders f on f.id = m.folder_id
        where m.mailbox_id = :b and m.direction = 'in' and not ('seen' = any(m.flags)) group by f.role""").param("b", mailboxId)
        .query((rs, n) -> out.put(rs.getString(1), rs.getInt(2))).list();
    out.put("starred", jdbc.sql("""
        select count(distinct m.thread_id) from mail_messages m join mail_folders f on f.id = m.folder_id
        where m.mailbox_id = :b and 'flagged' = any(m.flags) and f.role not in ('junk', 'trash')""").param("b", mailboxId).query(Integer.class).single());
    out.put("drafts", jdbc.sql("select count(*) from mail_reply_drafts where mailbox_id = :b and author_id = :me").param("b", mailboxId).param("me", me)
        .query(Integer.class).single());
    out.put("outgoing", jdbc.sql("select count(*) from mail_outbound where mailbox_id = :b and status in ('queued', 'sending', 'failed') and created_at > now() - interval '7 days'")
        .param("b", mailboxId).query(Integer.class).single());
    return out;
  }

  /**
   * Addresses to suggest while writing: active workspace members, then people in mail the person can
   * open. Matches the start of an address or name; at most 8.
   */
  public List<Contact> contacts(@Nullable String q) {
    UUID me = me();
    String like = (q == null ? "" : q.strip().toLowerCase(java.util.Locale.ROOT).replace("\\", "").replace("%", "").replace("_", "\\_")) + "%";
    if (like.length() < 2) return List.of();
    var out = new java.util.LinkedHashMap<String, Contact>();
    jdbc.sql("""
        select lower(u.email), u.name from memberships ms join users u on u.id = ms.user_id
        where ms.status = 'active' and ms.kind = 'member' and (lower(u.email) like :q or lower(u.name) like :q or lower(u.name) like '% ' || :q)
        order by u.name limit 8""").param("q", like)
        .query((rs, n) -> out.putIfAbsent(rs.getString(1), new Contact(rs.getString(1), rs.getString(2)))).list();
    if (out.size() < 8) jdbc.sql("""
        select lower(m.from_addr), max(m.from_name) from mail_messages m join mailboxes b on b.id = m.mailbox_id
        where b.disconnected_at is null and (b.owner_id = :me or (b.kind = 'shared' and exists (select 1 from mailbox_members mm where mm.mailbox_id = b.id and mm.membership_id = :me)))
          and m.direction = 'in' and (lower(m.from_addr) like :q or lower(m.from_name) like :q)
        group by lower(m.from_addr) order by max(m.sent_at) desc limit 8""").param("q", like).param("me", me)
        .query((rs, n) -> out.putIfAbsent(rs.getString(1), new Contact(rs.getString(1), rs.getString(2) == null ? "" : rs.getString(2)))).list();
    return out.values().stream().limit(8).toList();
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
    // replies written in Brain stay visible until the copy comes back from the mail host
    var outgoing = jdbc.sql("""
        select o.id, o.to_addrs, o.cc_addrs, o.subject, o.body_text, o.body_html, o.status, o.last_error, o.created_at, o.send_after
        from mail_outbound o where o.thread_id = :t and (o.status in ('queued', 'sending', 'failed')
          or (o.status = 'sent' and o.created_at > now() - interval '1 hour'
              and not exists (select 1 from mail_messages m where m.thread_id = :t and m.message_id like '<' || o.id || '@%')))
        order by o.created_at""").param("t", id)
        .query((rs, n) -> new PendingSend(rs.getObject(1, UUID.class), list(rs, 2), list(rs, 3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
            rs.getString(8), rs.getObject(9, OffsetDateTime.class), rs.getObject(10, OffsetDateTime.class))).list();
    return new ThreadDetail(row, messages, outgoing);
  }
}
