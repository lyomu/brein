package com.companybrain.mail;

import com.companybrain.business.CustomerMail;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Conversations with a customer's people, from the mailboxes the person asking can open. */
@Component
class CustomerConversations implements CustomerMail {
  private final JdbcClient jdbc;

  CustomerConversations(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public List<Conversation> with(List<String> addresses, UUID membershipId, int limit) {
    String[] wanted = addresses.stream().filter(a -> !a.isBlank()).map(a -> a.strip().toLowerCase(Locale.ROOT)).distinct().toArray(String[]::new);
    if (wanted.length == 0) return List.of();
    return jdbc.sql("""
            select t.id, t.mailbox_id, t.subject, coalesce((select m.snippet from mail_messages m where m.thread_id = t.id order by m.sent_at desc limit 1), ''),
                   t.message_count, t.last_message_at
            from mail_threads t join mailboxes b on b.id = t.mailbox_id
            where b.disconnected_at is null
              and (b.owner_id = :me or (b.kind = 'shared' and exists (select 1 from mailbox_members mm where mm.mailbox_id = b.id and mm.membership_id = :me)))
              and exists (select 1 from unnest(t.participants) p where lower(p) = any(:wanted))
            order by t.last_message_at desc limit :n""")
        .param("me", membershipId).param("wanted", wanted).param("n", limit)
        .query((rs, n) -> new Conversation(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getInt(5),
            rs.getObject(6, OffsetDateTime.class).toInstant())).list();
  }
}
