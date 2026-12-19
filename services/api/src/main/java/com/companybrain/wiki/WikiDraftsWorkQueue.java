package com.companybrain.wiki;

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

/** The person's own unpublished wiki pages, for Drafts (ADR 0038). A draft is visible to its creator only. */
@Component
class WikiDraftsWorkQueue implements WorkQueueSource {
  private static final String FROM = " from wiki_pages p where p.draft and p.archived_at is null and p.created_by = :me";

  private final JdbcClient jdbc;

  WikiDraftsWorkQueue(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    UUID me = CurrentUser.require().membershipId();
    return jdbc.sql("select p.id, p.title, p.updated_at" + FROM + " order by p.updated_at desc limit :lim")
        .param("me", me).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.DRAFT, "wiki_draft", rs.getObject(1, UUID.class), WikiSharing.display(rs.getString(2)),
            "Wiki page, not published", "/knowledge/wiki/" + rs.getObject(1, UUID.class), rs.getObject(3, OffsetDateTime.class).toInstant(), null))
        .list();
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    UUID me = CurrentUser.require().membershipId();
    return Map.of(WorkItem.DRAFT, jdbc.sql("select count(*)" + FROM).param("me", me).query(Integer.class).single());
  }
}
