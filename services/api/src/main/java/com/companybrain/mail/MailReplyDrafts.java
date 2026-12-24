package com.companybrain.mail;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Reply drafts saved from Brain's own composer (ADR 0038). A draft is its author's alone, in a shared
 * inbox too, and only while the author can still open the mailbox. Nothing is written to the mail
 * server; sending the reply removes the draft (see {@link MailOutbox#queue}).
 */
@Service
@Transactional
public class MailReplyDrafts {
  public record ReplyDraft(UUID id, UUID threadId, @Nullable UUID replyToMessageId, List<String> to, String subject, String body, OffsetDateTime updatedAt) {}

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

  /** Saves (or replaces) the person's draft reply to a conversation. */
  public ReplyDraft save(UUID threadId, @Nullable UUID replyToMessageId, @Nullable List<String> to, @Nullable String subject, @Nullable String body) {
    UUID me = me();
    UUID box = openableMailbox(threadId, me);
    String s = subject == null ? "" : subject.strip();
    String b = body == null ? "" : body;
    if (s.length() > 300) throw ApiException.badRequest("invalid_subject", "Keep the subject under 300 characters.");
    if (b.length() > 200_000) throw ApiException.badRequest("invalid_body", "Keep the message under 200,000 characters.");
    if (b.isBlank() && s.isBlank()) throw ApiException.badRequest("empty_draft", "Write something to save.");
    var addresses = new ArrayList<String>();
    if (to != null) for (String a : to) if (a != null && !a.isBlank() && addresses.size() < 50) addresses.add(a.strip().toLowerCase(java.util.Locale.ROOT));
    jdbc.sql("""
        insert into mail_reply_drafts (id, tenant_id, mailbox_id, thread_id, author_id, reply_to_message_id, to_addrs, subject, body)
        values (:id, cb_current_tenant(), :box, :t, :me, :rt, cast(:to as text[]), :s, :b)
        on conflict (thread_id, author_id) do update set reply_to_message_id = excluded.reply_to_message_id, to_addrs = excluded.to_addrs,
          subject = excluded.subject, body = excluded.body, updated_at = now()""")
        .param("id", UUID.randomUUID()).param("box", box).param("t", threadId).param("me", me).param("rt", replyToMessageId)
        .param("to", addresses.toArray(new String[0])).param("s", s).param("b", b).update();
    return mine(threadId);
  }

  /** The person's own draft for the conversation. */
  @Transactional(readOnly = true)
  public ReplyDraft mine(UUID threadId) {
    UUID me = me();
    openableMailbox(threadId, me);
    return jdbc.sql("select id, thread_id, reply_to_message_id, to_addrs, subject, body, updated_at from mail_reply_drafts where thread_id = :t and author_id = :me")
        .param("t", threadId).param("me", me)
        .query((rs, n) -> new ReplyDraft(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
            List.of((String[]) rs.getArray(4).getArray()), rs.getString(5), rs.getString(6), rs.getObject(7, OffsetDateTime.class)))
        .optional().orElseThrow(() -> ApiException.notFound("There is no draft for that conversation."));
  }

  public void discard(UUID threadId) {
    UUID me = me();
    openableMailbox(threadId, me);
    jdbc.sql("delete from mail_reply_drafts where thread_id = :t and author_id = :me").param("t", threadId).param("me", me).update();
  }
}
