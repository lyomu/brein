package com.companybrain.wiki;

import com.companybrain.access.PermissionEvaluator;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Who has access to a page: every member at one level, plus people and teams with their own. */
@Service
@Transactional
public class WikiSharing {
  static final Set<String> WORKSPACE_LEVELS = Set.of("none", "viewer", "commenter", "editor");

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final AuditLog audit;
  private final Outbox outbox;
  private final SearchIndex search;
  private final Notifications notifications;

  WikiSharing(JdbcClient jdbc, WikiAccess access, AuditLog audit, Outbox outbox, SearchIndex search,
      Notifications notifications) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
    this.notifications = notifications;
  }

  public record WikiGrant(
      @Schema(allowableValues = {"membership", "team"}) String subjectType,
      UUID subjectId,
      String name,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String relation) {}

  public record WikiPageSharing(
      @Schema(allowableValues = {"none", "viewer", "commenter", "editor"}) String workspaceAccess,
      List<WikiGrant> grants,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String access) {}

  public record WikiGrantRequest(
      @Schema(allowableValues = {"membership", "team"}) String subjectType,
      UUID subjectId,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String relation) {}

  @Transactional(readOnly = true)
  public WikiPageSharing get(UUID pageId) {
    var me = CurrentUser.require();
    String mine = access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    String workspace = jdbc.sql("select workspace_access from wiki_pages where id = ?").param(pageId)
        .query(String.class).single();
    return new WikiPageSharing(workspace, grants(pageId), mine);
  }

  private List<WikiGrant> grants(UUID pageId) {
    return jdbc.sql("""
            select g.subject_type, g.subject_id, coalesce(u.name, t.name, 'Removed'), g.relation
            from resource_grants g
            left join memberships m on g.subject_type = 'membership' and m.id = g.subject_id
            left join users u on u.id = m.user_id
            left join teams t on g.subject_type = 'team' and t.id = g.subject_id
            where g.resource_type = 'page' and g.resource_id = ?
            order by case g.relation when 'owner' then 0 when 'editor' then 1 when 'commenter' then 2 else 3 end,
                     g.subject_type, lower(coalesce(u.name, t.name))""")
        .param(pageId)
        .query((rs, n) -> new WikiGrant(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)))
        .list();
  }

  /**
   * Replaces who has access, on this page and (if asked) every page under it. Only owners can do
   * this, and at least one active person must stay an owner.
   */
  public WikiPageSharing put(UUID pageId, String workspaceAccess, List<WikiGrantRequest> wanted, boolean includeSubpages) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.OWNER, false);
    if (!WORKSPACE_LEVELS.contains(workspaceAccess)) throw ApiException.badRequest("bad_access", "Unknown access level.");
    var seen = new HashSet<String>();
    boolean anOwner = false;
    for (var g : wanted) {
      if (g.subjectId() == null || !Set.of("membership", "team").contains(g.subjectType())
          || !PermissionEvaluator.RELATIONS.contains(g.relation())) {
        throw ApiException.badRequest("bad_grant", "Each person or team needs a valid access level.");
      }
      if (!seen.add(g.subjectType() + ":" + g.subjectId())) throw ApiException.badRequest("duplicate_grant", "Someone is listed twice.");
      boolean exists = "membership".equals(g.subjectType())
          ? jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(g.subjectId()).query(Integer.class).single() > 0
          : jdbc.sql("select count(*) from teams where id = ?").param(g.subjectId()).query(Integer.class).single() > 0;
      if (!exists) throw ApiException.badRequest("unknown_subject", "That person or team isn't in this workspace.");
      if ("membership".equals(g.subjectType()) && WikiAccess.OWNER.equals(g.relation())) anOwner = true;
    }
    if (!anOwner) throw ApiException.badRequest("needs_owner", "Keep at least one person as an owner.");

    var before = new HashSet<UUID>();
    grants(pageId).stream().filter(g -> "membership".equals(g.subjectType())).forEach(g -> before.add(g.subjectId()));

    List<UUID> targets = includeSubpages
        ? jdbc.sql("""
              with recursive down(id) as (
                select id from wiki_pages where id = ?
                union all
                select p.id from wiki_pages p join down on p.parent_id = down.id)
              select id from down""").param(pageId).query(UUID.class).list()
        : List.of(pageId);
    for (UUID target : targets) {
      jdbc.sql("update wiki_pages set workspace_access = ? where id = ?").params(workspaceAccess, target).update();
      jdbc.sql("delete from resource_grants where resource_type = 'page' and resource_id = ?").param(target).update();
      for (var g : wanted) {
        jdbc.sql("""
                insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
                values (?, ?, ?, ?, ?, 'page', ?)""")
            .params(UUID.randomUUID(), TenantContext.require(), g.subjectType(), g.subjectId(), g.relation(), target)
            .update();
      }
      search.refreshPage(target);
    }

    var added = new ArrayList<UUID>();
    wanted.stream().filter(g -> "membership".equals(g.subjectType()) && !before.contains(g.subjectId()))
        .forEach(g -> added.add(g.subjectId()));
    String title = jdbc.sql("select title from wiki_pages where id = ?").param(pageId).query(String.class).single();
    notifications.notify(added, NotificationType.WIKI_SHARED, me.name() + " shared “" + display(title) + "” with you",
        null, "/knowledge/wiki/" + pageId, me.membershipId());
    audit.record("wiki.page_shared", "page", pageId, Map.of("workspaceAccess", workspaceAccess, "grants", wanted.size(),
        "pages", targets.size()));
    outbox.publish("wiki.page_changed", Map.of("pageId", pageId));
    return get(pageId);
  }

  static String display(String title) {
    return title == null || title.isBlank() ? "Untitled" : title;
  }
}
