package com.companybrain.work;

import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.wiki.WikiLookup;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Wiki pages attached to a project, and the projects a page belongs to (p2-07). Each side only
 * shows what the asker may open: a page they can't read is left out of a project's list, and a
 * project they can't see is left out of a page's list.
 */
@Service
@Transactional
public class ProjectDocuments {
  public record Document(UUID pageId, String title) {}

  public record LinkedProject(UUID projectId, String key, String name) {}

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final WikiLookup wiki;
  private final Outbox outbox;

  ProjectDocuments(JdbcClient jdbc, ProjectAccess access, WikiLookup wiki, Outbox outbox) {
    this.jdbc = jdbc;
    this.access = access;
    this.wiki = wiki;
    this.outbox = outbox;
  }

  /** The project's pages that the asker can open, in the order they were attached. */
  @Transactional(readOnly = true)
  public List<Document> list(UUID projectId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.VIEWER, true);
    var ids = jdbc.sql("select page_id from project_documents where project_id = ? order by created_at").param(projectId)
        .query(UUID.class).list();
    return ids.stream().map(id -> wiki.openable(id, me.membershipId())).flatMap(java.util.Optional::stream)
        .map(p -> new Document(p.id(), p.title())).toList();
  }

  /** Attaches a page. Needs edit rights on the project and the right to open the page. */
  public Document add(UUID projectId, UUID pageId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    var page = wiki.openable(pageId, me.membershipId()).orElseThrow(() -> ApiException.notFound("That page doesn't exist."));
    jdbc.sql("""
            insert into project_documents (tenant_id, project_id, page_id, added_by) values (?, ?, ?, ?)
            on conflict (project_id, page_id) do nothing""")
        .params(TenantContext.require(), projectId, pageId, me.membershipId()).update();
    outbox.publish("work.project_changed", Map.of("projectId", projectId));
    return new Document(page.id(), page.title());
  }

  public void remove(UUID projectId, UUID pageId) {
    var me = CurrentUser.require();
    access.require(projectId, me.membershipId(), ProjectAccess.EDITOR, false);
    jdbc.sql("delete from project_documents where project_id = ? and page_id = ?").params(projectId, pageId).update();
    outbox.publish("work.project_changed", Map.of("projectId", projectId));
  }

  /** The projects this page is attached to that the asker can open. The page must be openable too. */
  @Transactional(readOnly = true)
  public List<LinkedProject> projectsOf(UUID pageId) {
    var me = CurrentUser.require();
    wiki.openable(pageId, me.membershipId()).orElseThrow(() -> ApiException.notFound("That page doesn't exist."));
    var rows = jdbc.sql("""
            select p.id, p.key, p.name from project_documents d join projects p on p.id = d.project_id
            where d.page_id = ? and p.archived_at is null order by p.name""").param(pageId)
        .query((rs, n) -> new LinkedProject(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list();
    return rows.stream().filter(p -> access.of(p.projectId(), me.membershipId()).isPresent()).toList();
  }
}
