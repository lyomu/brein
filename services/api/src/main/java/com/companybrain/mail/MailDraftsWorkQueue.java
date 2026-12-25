package com.companybrain.mail;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import com.companybrain.shared.CurrentUser;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * The person's own unsent mail for Drafts (ADR 0038): drafts synced from the Drafts folder of their
 * own connected mailbox, and reply drafts they saved in Brain's composer (also in a shared inbox
 * they belong to). A draft synced from a shared inbox carries only the shared address, not who wrote
 * it, so it is not listed as anyone's. Guests have no mail, so they never match.
 */
@Component
class MailDraftsWorkQueue implements WorkQueueSource {
  private static final String ACTIVE = "exists (select 1 from memberships me where me.id = :me and me.kind = 'member' and me.status = 'active')";
  private static final String SYNCED = """
       from mail_messages m join mail_folders f on f.id = m.folder_id join mailboxes b on b.id = m.mailbox_id
       where f.role = 'drafts' and b.disconnected_at is null and b.kind = 'personal' and b.owner_id = :me and\s""" + ACTIVE;
  private static final String AUTHORED = """
       from mail_reply_drafts d join mailboxes b on b.id = d.mailbox_id
       where d.author_id = :me and b.disconnected_at is null and\s""" + ACTIVE + """
         and (b.owner_id = :me or exists (select 1 from mailbox_members mm where mm.mailbox_id = b.id and mm.membership_id = :me))""";

  private final JdbcClient jdbc;

  MailDraftsWorkQueue(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    UUID me = CurrentUser.require().membershipId();
    var all = new ArrayList<WorkItem>(jdbc.sql("select m.id, m.subject, b.address, b.id, m.sent_at " + SYNCED + " order by m.sent_at desc limit :lim")
        .param("me", me).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.DRAFT, "mail_draft", rs.getObject(1, UUID.class),
            rs.getString(2).isBlank() ? "(no subject)" : rs.getString(2), "Mail draft in " + rs.getString(3),
            "/mail?mailbox=" + rs.getObject(4, UUID.class) + "&folder=drafts", rs.getObject(5, OffsetDateTime.class).toInstant(), null))
        .list());
    all.addAll(jdbc.sql("select d.id, d.subject, b.address, b.id, d.thread_id, d.updated_at " + AUTHORED + " order by d.updated_at desc limit :lim")
        .param("me", me).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.DRAFT, "mail_reply_draft", rs.getObject(1, UUID.class),
            rs.getString(2).isBlank() ? "(no subject)" : rs.getString(2), (rs.getObject(5) == null ? "Draft in " : "Reply draft in ") + rs.getString(3),
            "/mail?mailbox=" + rs.getObject(4, UUID.class) + (rs.getObject(5) == null ? "&draft=" + rs.getObject(1, UUID.class) : "&thread=" + rs.getObject(5, UUID.class)),
            rs.getObject(6, OffsetDateTime.class).toInstant(), null))
        .list());
    all.sort(Comparator.comparing(WorkItem::at).reversed());
    return all.size() > limit ? all.subList(0, limit) : all;
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    UUID me = CurrentUser.require().membershipId();
    int n = jdbc.sql("select count(*) " + SYNCED).param("me", me).query(Integer.class).single()
        + jdbc.sql("select count(*) " + AUTHORED).param("me", me).query(Integer.class).single();
    return Map.of(WorkItem.DRAFT, n);
  }
}
