package com.companybrain.notifications;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import com.companybrain.shared.CurrentUser;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Unread mentions for the Inbox (ADR 0038): chat mentions and direct messages, and shared-inbox
 * assignments and notes. They come from the person's own notifications, so marking one read
 * (POST /notifications/{id}/read) also clears it here.
 */
@Component
class MentionsWorkQueue implements WorkQueueSource {
  static final List<String> TYPES = List.of(NotificationType.CHAT_MENTION.key, NotificationType.MAIL_ASSIGNED.key);

  private final JdbcClient jdbc;

  MentionsWorkQueue(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    UUID me = CurrentUser.require().membershipId();
    return jdbc.sql("""
            select n.id, n.title, coalesce(u.name, ''), coalesce(n.link, '/'), n.created_at
            from notifications n left join memberships m on m.id = n.actor_id left join users u on u.id = m.user_id
            where n.recipient_id = :me and n.read_at is null and n.type in (:types)
            order by n.created_at desc limit :lim""")
        .param("me", me).param("types", TYPES).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.MENTION, "mention", rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
            rs.getString(4), rs.getObject(5, OffsetDateTime.class).toInstant(), null))
        .list();
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    UUID me = CurrentUser.require().membershipId();
    int n = jdbc.sql("select count(*) from notifications where recipient_id = :me and read_at is null and type in (:types)")
        .param("me", me).param("types", TYPES).query(Integer.class).single();
    return Map.of(WorkItem.MENTION, n);
  }
}
