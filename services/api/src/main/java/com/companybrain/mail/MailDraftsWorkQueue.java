package com.companybrain.mail;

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
 * Unsent drafts in the person's own connected mailbox, as synced from its Drafts folder, for
 * Drafts (ADR 0038). Drafts in a shared inbox belong to whoever wrote them and are left out.
 * Guests have no mail, so they never match.
 */
@Component
class MailDraftsWorkQueue implements WorkQueueSource {
  private static final String FROM = """
       from mail_messages m join mail_folders f on f.id = m.folder_id join mailboxes b on b.id = m.mailbox_id
       join memberships ms on ms.id = b.owner_id
       where f.role = 'drafts' and b.kind = 'personal' and b.owner_id = :me and b.disconnected_at is null
         and ms.kind = 'member' and ms.status = 'active'""";

  private final JdbcClient jdbc;

  MailDraftsWorkQueue(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    UUID me = CurrentUser.require().membershipId();
    return jdbc.sql("select m.id, m.subject, b.address, b.id, m.sent_at " + FROM + " order by m.sent_at desc limit :lim")
        .param("me", me).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.DRAFT, "mail_draft", rs.getObject(1, UUID.class),
            rs.getString(2).isBlank() ? "(no subject)" : rs.getString(2), "Mail draft in " + rs.getString(3),
            "/mail?mailbox=" + rs.getObject(4, UUID.class) + "&folder=drafts", rs.getObject(5, OffsetDateTime.class).toInstant(), null))
        .list();
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    UUID me = CurrentUser.require().membershipId();
    int n = jdbc.sql("select count(*) " + FROM).param("me", me).query(Integer.class).single();
    return Map.of(WorkItem.DRAFT, n);
  }
}
