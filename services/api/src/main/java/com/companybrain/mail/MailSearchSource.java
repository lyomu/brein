package com.companybrain.mail;

import com.companybrain.search.LiveSearchSource;
import com.companybrain.search.Search;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Conversations in workspace search (ADR 0037). Searched live, never copied into the shared index,
 * and only in mailboxes the person can open: their own and shared inboxes they belong to (the same
 * rule as {@link Mailboxes#canOpen}). Search keeps these out of AI answers.
 */
@Component
class MailSearchSource implements LiveSearchSource {
  private final JdbcClient jdbc;

  MailSearchSource(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public String type() {
    return "mail";
  }

  @Override
  @Transactional(readOnly = true)
  public List<Search.SearchResult> find(UUID membershipId, String query, int limit) {
    return jdbc.sql("""
        select t.id, t.subject, b.address, b.id,
               (select coalesce(nullif(l.from_name, ''), l.from_addr) from mail_messages l where l.thread_id = t.id order by l.sent_at desc limit 1)
        from mail_threads t join mailboxes b on b.id = t.mailbox_id
        where b.disconnected_at is null
          and exists (select 1 from memberships me where me.id = :me and me.kind = 'member' and me.status = 'active')
          and (b.owner_id = :me or (b.kind = 'shared' and exists (select 1 from mailbox_members mm where mm.mailbox_id = b.id and mm.membership_id = :me)))
          and exists (select 1 from mail_messages m join mail_folders f on f.id = m.folder_id
                      where m.thread_id = t.id and f.role not in ('junk', 'trash') and m.search @@ plainto_tsquery('simple', :q))
        order by t.last_message_at desc limit :lim""")
        .param("me", membershipId).param("q", query).param("lim", Math.max(1, limit))
        .query((rs, n) -> new Search.SearchResult(rs.getObject(1, UUID.class), "mail", rs.getString(2).isBlank() ? "(no subject)" : rs.getString(2),
            (rs.getString(5) == null ? "" : rs.getString(5) + " · ") + rs.getString(3),
            "/mail?mailbox=" + rs.getObject(4, UUID.class) + "&thread=" + rs.getObject(1, UUID.class)))
        .list();
  }
}
