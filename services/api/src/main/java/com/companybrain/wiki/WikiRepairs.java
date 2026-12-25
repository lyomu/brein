package com.companybrain.wiki;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.Repaired;
import com.companybrain.shared.SupportContext;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * The wiki repairs a workspace can let support make (ADR 0045): bring back a deleted page and change a page's workspace-wide access.
 * Only on pages shared with the workspace and not drafts, and only from a support session the workspace allowed the repair for.
 */
@Service
public class WikiRepairs {
  public record RepairPage(UUID id, String title, OffsetDateTime deletedAt) {}

  public record RepairSharedPage(UUID id, String title, String workspaceAccess) {}

  private final JdbcClient jdbc;
  private final AuditLog audit;
  private final SearchIndex search;
  private final Outbox outbox;

  WikiRepairs(JdbcClient jdbc, AuditLog audit, SearchIndex search, Outbox outbox) {
    this.jdbc = jdbc;
    this.audit = audit;
    this.search = search;
    this.outbox = outbox;
  }

  private static void requireRepair(String repair) {
    if (!SupportContext.current().map(s -> s.mayRepair(repair)).orElse(false)) {
      throw ApiException.forbidden("The workspace hasn't allowed this repair.");
    }
  }

  private record Page(String title, String access, boolean archived) {}

  private Page visible(UUID id) {
    var p = jdbc.sql("select title, workspace_access, archived_at is not null, draft from wiki_pages where id = ?").param(id)
        .query((rs, n) -> rs.getBoolean(4) ? null : new Page(rs.getString(1), rs.getString(2), rs.getBoolean(3))).optional()
        .orElse(null);
    if (p == null || "none".equals(p.access())) throw ApiException.notFound("That page doesn't exist.");
    return p;
  }

  /** Deleted pages, newest first; subpages deleted with a page come back with it, so only the top of each deletion is listed. */
  public List<RepairPage> deletedPages() {
    requireRepair("restore");
    return jdbc.sql("""
            select p.id, p.title, p.archived_at from wiki_pages p
            where p.archived_at is not null and p.workspace_access <> 'none' and not p.draft
              and not exists (select 1 from wiki_pages up where up.id = p.parent_id and up.archived_at = p.archived_at)
            order by p.archived_at desc limit 200""")
        .query((rs, n) -> new RepairPage(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, OffsetDateTime.class))).list();
  }

  public List<RepairSharedPage> sharedPages() {
    requireRepair("sharing");
    return jdbc.sql("""
            select id, title, workspace_access from wiki_pages where workspace_access <> 'none' and not draft and archived_at is null
            order by lower(title) limit 500""")
        .query((rs, n) -> new RepairSharedPage(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list();
  }

  public Repaired restorePage(UUID id) {
    requireRepair("restore");
    var p = visible(id);
    if (!p.archived()) throw ApiException.conflict("not_deleted", "This page isn't deleted.");
    var ids = jdbc.sql("""
            with recursive down(id, archived_at) as (
              select id, archived_at from wiki_pages where id = ? and archived_at is not null
              union all
              select c.id, c.archived_at from wiki_pages c join down on c.parent_id = down.id
              where c.archived_at = down.archived_at)
            update wiki_pages set archived_at = null, archived_by = null where id in (select id from down)
            returning id""")
        .param(id).query(UUID.class).list();
    jdbc.sql("update wiki_pages set parent_id = null where id = ? and parent_id in (select id from wiki_pages where archived_at is not null)")
        .param(id).update();
    audit.record("wiki.page_restored", "page", id, Map.of("pages", ids.size(), "by", "support"));
    outbox.publish("wiki.page_changed", Map.of("pageId", id));
    ids.forEach(search::refreshPage);
    return new Repaired("page", id, "Restored the wiki page " + p.title() + (ids.size() > 1 ? " and " + (ids.size() - 1) + " subpages" : ""),
        Map.of("deleted", true), Map.of("deleted", false));
  }

  public Repaired pageAccess(UUID id, @Nullable String level) {
    requireRepair("sharing");
    if (level == null || !WikiSharing.WORKSPACE_LEVELS.contains(level)) throw ApiException.badRequest("bad_access", "Choose none, viewer, commenter or editor.");
    var p = visible(id);
    if (p.archived()) throw ApiException.conflict("deleted", "Restore the page first.");
    if (p.access().equals(level)) throw ApiException.conflict("unchanged", "The page already has that access.");
    jdbc.sql("update wiki_pages set workspace_access = ?, updated_at = now() where id = ?").params(level, id).update();
    audit.record("wiki.page_shared", "page", id, Map.of("workspaceAccess", level, "by", "support"));
    outbox.publish("wiki.page_changed", Map.of("pageId", id));
    search.refreshPage(id);
    return new Repaired("page", id, "Changed who in the workspace can see the wiki page " + p.title(),
        Map.of("workspaceAccess", p.access()), Map.of("workspaceAccess", level));
  }
}
