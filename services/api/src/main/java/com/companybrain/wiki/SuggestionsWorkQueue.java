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

/**
 * Open edit suggestions on pages the person owns: the wiki's review requests, for the Inbox and
 * Reviews (ADR 0038). Owners are the people a suggestion notifies; any editor may still decide.
 * A page the person can no longer open is left out.
 */
@Component
class SuggestionsWorkQueue implements WorkQueueSource {
  private static final int SCAN = 200;

  private final JdbcClient jdbc;
  private final WikiAccess access;

  SuggestionsWorkQueue(JdbcClient jdbc, WikiAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  private record Row(UUID id, UUID pageId, String title, String author, OffsetDateTime at) {}

  private List<WorkItem> open(UUID me) {
    return jdbc.sql("""
            select s.id, s.page_id, p.title, au.name, s.created_at
            from wiki_suggestions s join wiki_pages p on p.id = s.page_id
            join memberships am on am.id = s.author_id join users au on au.id = am.user_id
            where s.status = 'open' and s.author_id <> :me and p.archived_at is null
              and exists (select 1 from resource_grants g where g.resource_type = 'page' and g.resource_id = s.page_id
                          and g.subject_type = 'membership' and g.subject_id = :me and g.relation = 'owner')
            order by s.created_at desc limit :lim""")
        .param("me", me).param("lim", SCAN)
        .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
            rs.getObject(5, OffsetDateTime.class)))
        .list().stream()
        .filter(r -> access.of(r.pageId(), me).isPresent())
        .map(r -> new WorkItem(WorkItem.REVIEW, "wiki_suggestion", r.id(), "Review a suggested edit to “" + WikiSharing.display(r.title()) + "”",
            "Suggested by " + r.author(), "/knowledge/wiki/" + r.pageId(), r.at().toInstant(), null))
        .toList();
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    return open(CurrentUser.require().membershipId()).stream().limit(limit).toList();
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    return Map.of(WorkItem.REVIEW, open(CurrentUser.require().membershipId()).size());
  }
}
