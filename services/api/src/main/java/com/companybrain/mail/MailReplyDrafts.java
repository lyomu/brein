package com.companybrain.mail;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Drafts saved from Brain's own composer (ADR 0037, ADR 0038): replies to a conversation (one per
 * person per conversation) and new messages (any number). A draft is its author's alone, in a shared
 * inbox too, and only while the author can still open the mailbox. Nothing is written to the mail
 * server; sending removes the draft (see {@link MailOutbox#queue}).
 */
@Service
@Transactional
public class MailReplyDrafts {
  public record Draft(UUID id, UUID mailboxId, @Nullable UUID threadId, @Nullable UUID replyToMessageId, @Nullable UUID forwardOf, List<String> to, List<String> cc,
      List<String> bcc, String subject, String body, @Nullable String bodyHtml, List<MailUploads.Upload> uploads, OffsetDateTime updatedAt) {}

  /** What the composer sends to save a draft. Every field may be empty. */
  public record Content(@Nullable List<String> to, @Nullable List<String> cc, @Nullable List<String> bcc, @Nullable String subject, @Nullable String body,
      @Nullable String bodyHtml, @Nullable UUID replyToMessageId, @Nullable UUID forwardOf, @Nullable List<UUID> uploadIds) {}

  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;

  MailReplyDrafts(JdbcClient jdbc, Mailboxes mailboxes) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
  }

  private UUID me() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Mail is for workspace members.");
    return me.membershipId();
  }

  private UUID openableMailbox(UUID threadId, UUID me) {
    UUID box = jdbc.sql("select mailbox_id from mail_threads where id = :id").param("id", threadId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That conversation doesn't exist."));
    if (!mailboxes.canOpen(box, me)) throw ApiException.notFound("That conversation doesn't exist.");
    return box;
  }

  private static String[] addresses(@Nullable List<String> in) {
    var out = new ArrayList<String>();
    if (in != null) for (String a : in) if (a != null && !a.isBlank() && out.size() < 50) out.add(a.strip().toLowerCase(Locale.ROOT));
    return out.toArray(new String[0]);
  }

  private static void check(Content c) {
    String s = c.subject() == null ? "" : c.subject().strip();
    String b = c.body() == null ? "" : c.body();
    if (s.length() > 300) throw ApiException.badRequest("invalid_subject", "Keep the subject under 300 characters.");
    if (b.length() > 200_000) throw ApiException.badRequest("invalid_body", "Keep the message under 200,000 characters.");
    if (c.bodyHtml() != null && c.bodyHtml().length() > 500_000) throw ApiException.badRequest("invalid_body", "This message is too long to save.");
    boolean hasRecipients = (c.to() != null && !c.to().isEmpty()) || (c.cc() != null && !c.cc().isEmpty()) || (c.bcc() != null && !c.bcc().isEmpty());
    boolean hasFiles = c.uploadIds() != null && !c.uploadIds().isEmpty();
    if (b.isBlank() && s.isBlank() && !hasRecipients && !hasFiles) throw ApiException.badRequest("empty_draft", "Write something to save.");
  }

  private static final String SELECT = """
      select d.id, d.mailbox_id, d.thread_id, d.reply_to_message_id, d.forward_of, d.to_addrs, d.cc_addrs, d.bcc_addrs, d.subject, d.body, d.body_html,
             d.upload_ids, d.updated_at
      from mail_reply_drafts d""";

  private Draft row(java.sql.ResultSet rs) throws java.sql.SQLException {
    UUID[] ids = (UUID[]) rs.getArray(12).getArray();
    List<MailUploads.Upload> files = ids.length == 0 ? List.of() : jdbc.sql("""
        select id, file_name, content_type, size_bytes from mail_uploads where id in (:ids) and outbound_id is null order by created_at""")
        .param("ids", List.of(ids)).query((r, n) -> new MailUploads.Upload(r.getObject(1, UUID.class), r.getString(2), r.getString(3), r.getLong(4))).list();
    return new Draft(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getObject(4, UUID.class), rs.getObject(5, UUID.class),
        List.of((String[]) rs.getArray(6).getArray()), List.of((String[]) rs.getArray(7).getArray()), List.of((String[]) rs.getArray(8).getArray()),
        rs.getString(9), rs.getString(10), rs.getString(11), files, rs.getObject(13, OffsetDateTime.class));
  }

  private UUID[] uploads(@Nullable List<UUID> ids, UUID mailboxId, UUID me) {
    if (ids == null || ids.isEmpty()) return new UUID[0];
    // only the person's own unsent files in this mailbox; anything else is silently left out
    return jdbc.sql("select id from mail_uploads where id in (:ids) and mailbox_id = :b and uploaded_by = :me and outbound_id is null")
        .param("ids", ids.stream().limit(MailUploads.MAX_FILES).toList()).param("b", mailboxId).param("me", me).query(UUID.class).list().toArray(new UUID[0]);
  }

  /** Saves (or replaces) the person's draft reply to a conversation. */
  public Draft save(UUID threadId, Content c) {
    UUID me = me();
    UUID box = openableMailbox(threadId, me);
    check(c);
    jdbc.sql("""
        insert into mail_reply_drafts (id, tenant_id, mailbox_id, thread_id, author_id, reply_to_message_id, forward_of, to_addrs, cc_addrs, bcc_addrs, subject, body, body_html, upload_ids)
        values (:id, cb_current_tenant(), :box, :t, :me, :rt, :fw, cast(:to as text[]), cast(:cc as text[]), cast(:bcc as text[]), :s, :b, :h, cast(:u as uuid[]))
        on conflict (thread_id, author_id) do update set reply_to_message_id = excluded.reply_to_message_id, forward_of = excluded.forward_of,
          to_addrs = excluded.to_addrs, cc_addrs = excluded.cc_addrs, bcc_addrs = excluded.bcc_addrs, subject = excluded.subject, body = excluded.body,
          body_html = excluded.body_html, upload_ids = excluded.upload_ids, updated_at = now()""")
        .param("id", UUID.randomUUID()).param("box", box).param("t", threadId).param("me", me).param("rt", c.replyToMessageId()).param("fw", c.forwardOf())
        .param("to", addresses(c.to())).param("cc", addresses(c.cc())).param("bcc", addresses(c.bcc()))
        .param("s", c.subject() == null ? "" : c.subject().strip()).param("b", c.body() == null ? "" : c.body()).param("h", c.bodyHtml())
        .param("u", uploads(c.uploadIds(), box, me)).update();
    return mine(threadId);
  }

  /** Saves a new-message draft under an id the composer chose, so autosave can repeat safely. */
  public Draft saveNew(UUID id, UUID mailboxId, Content c) {
    UUID me = me();
    if (!mailboxes.canOpen(mailboxId, me)) throw ApiException.notFound("That mailbox doesn't exist.");
    check(c);
    var owner = jdbc.sql("select author_id, mailbox_id, thread_id from mail_reply_drafts where id = :id").param("id", id)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)}).optional();
    if (owner.isPresent() && (!me.equals(owner.get()[0]) || !mailboxId.equals(owner.get()[1]) || owner.get()[2] != null))
      throw ApiException.notFound("That draft doesn't exist.");
    jdbc.sql("""
        insert into mail_reply_drafts (id, tenant_id, mailbox_id, thread_id, author_id, forward_of, to_addrs, cc_addrs, bcc_addrs, subject, body, body_html, upload_ids)
        values (:id, cb_current_tenant(), :box, null, :me, :fw, cast(:to as text[]), cast(:cc as text[]), cast(:bcc as text[]), :s, :b, :h, cast(:u as uuid[]))
        on conflict (id) do update set forward_of = excluded.forward_of, to_addrs = excluded.to_addrs, cc_addrs = excluded.cc_addrs,
          bcc_addrs = excluded.bcc_addrs, subject = excluded.subject, body = excluded.body, body_html = excluded.body_html,
          upload_ids = excluded.upload_ids, updated_at = now()""")
        .param("id", id).param("box", mailboxId).param("me", me).param("fw", c.forwardOf())
        .param("to", addresses(c.to())).param("cc", addresses(c.cc())).param("bcc", addresses(c.bcc()))
        .param("s", c.subject() == null ? "" : c.subject().strip()).param("b", c.body() == null ? "" : c.body()).param("h", c.bodyHtml())
        .param("u", uploads(c.uploadIds(), mailboxId, me)).update();
    return get(id);
  }

  /** The person's own draft for the conversation. */
  @Transactional(readOnly = true)
  public Draft mine(UUID threadId) {
    UUID me = me();
    openableMailbox(threadId, me);
    return jdbc.sql(SELECT + " where d.thread_id = :t and d.author_id = :me").param("t", threadId).param("me", me).query((rs, n) -> row(rs))
        .optional().orElseThrow(() -> ApiException.notFound("There is no draft for that conversation."));
  }

  /** One of the person's own drafts, while they can still open its mailbox. */
  @Transactional(readOnly = true)
  public Draft get(UUID id) {
    UUID me = me();
    var d = jdbc.sql(SELECT + " where d.id = :id and d.author_id = :me").param("id", id).param("me", me).query((rs, n) -> row(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("That draft doesn't exist."));
    if (!mailboxes.canOpen(d.mailboxId(), me)) throw ApiException.notFound("That draft doesn't exist.");
    return d;
  }

  /** The person's own drafts in a mailbox, newest first: new messages and replies. */
  @Transactional(readOnly = true)
  public List<Draft> list(UUID mailboxId) {
    UUID me = me();
    if (!mailboxes.canOpen(mailboxId, me)) throw ApiException.notFound("That mailbox doesn't exist.");
    return jdbc.sql(SELECT + " where d.mailbox_id = :b and d.author_id = :me order by d.updated_at desc limit 100").param("b", mailboxId).param("me", me)
        .query((rs, n) -> row(rs)).list();
  }

  public void discard(UUID threadId) {
    UUID me = me();
    openableMailbox(threadId, me);
    jdbc.sql("delete from mail_reply_drafts where thread_id = :t and author_id = :me").param("t", threadId).param("me", me).update();
  }

  public void discardById(UUID id) {
    get(id);
    jdbc.sql("delete from mail_reply_drafts where id = :id").param("id", id).update();
  }
}
