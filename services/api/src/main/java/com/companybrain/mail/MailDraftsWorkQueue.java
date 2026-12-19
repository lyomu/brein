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
 * Unsent drafts, as synced from the Drafts folder, for Drafts (ADR 0038): those in the person's own
 * connected mailbox, and team drafts in a shared inbox they belong to. A synced draft carries only
 * the shared address, not who wrote it, so every member of the inbox sees it (they can already open
 * that folder). Guests have no mail, so they never match.
 */
@Component
class MailDraftsWorkQueue implements WorkQueueSource {
  private static final String FROM = """
       from mail_messages m join mail_folders f on f.id = m.folder_id join mailboxes b on b.id = m.mailbox_id
       where f.role = 'drafts' and b.disconnected_at is null
         and exists (select 1 from memberships me where me.id = :me and me.kind = 'member' and me.status = 'active')
         and ((b.kind = 'personal' and b.owner_id = :me)
           or (b.kind = 'shared' and exists (select 1 from mailbox_members mm where mm.mailbox_id = b.id and mm.membership_id = :me)))""";

  private final JdbcClient jdbc;

  MailDraftsWorkQueue(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    UUID me = CurrentUser.require().membershipId();
    return jdbc.sql("select m.id, m.subject, b.address, b.id, m.sent_at, b.kind " + FROM + " order by m.sent_at desc limit :lim")
        .param("me", me).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.DRAFT, "mail_draft", rs.getObject(1, UUID.class),
            rs.getString(2).isBlank() ? "(no subject)" : rs.getString(2),
            ("shared".equals(rs.getString(6)) ? "Team draft in " : "Mail draft in ") + rs.getString(3),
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
