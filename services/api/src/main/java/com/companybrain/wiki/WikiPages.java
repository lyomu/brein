package com.companybrain.wiki;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Pages and where they sit: the tree, creating, opening, renaming, moving, the trash. */
@Service
@Transactional
public class WikiPages {
  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final AuditLog audit;
  private final Outbox outbox;
  private final SearchIndex search;
  private final WikiExtras extras;

  WikiPages(JdbcClient jdbc, WikiAccess access, AuditLog audit, Outbox outbox, SearchIndex search, WikiExtras extras) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
    this.extras = extras;
  }

  /** A page in the tree. A page whose parent you can't see appears at the top level. */
  public record WikiPageNode(
      UUID id,
      @Nullable UUID parentId,
      String title,
      double position,
      @Schema(allowableValues = {"workspace", "private"}) String visibility,
      Instant updatedAt,
      boolean draft) {}

  public record WikiCrumb(UUID id, String title) {}

  public record WikiUpdate(long seq, String data) {}

  public record WikiPage(
      UUID id,
      String title,
      @Nullable UUID parentId,
      List<WikiCrumb> path,
      @Schema(allowableValues = {"viewer", "commenter", "editor", "owner"}) String access,
      @Schema(allowableValues = {"none", "viewer", "commenter", "editor"}) String workspaceAccess,
      @Nullable String state,
      long stateSeq,
      List<WikiUpdate> updates,
      List<WikiPageNode> children,
      String createdBy,
      Instant createdAt,
      @Nullable String updatedBy,
      Instant updatedAt,
      boolean archived,
      boolean locked,
      @Nullable String lockedBy,
      boolean favourite,
      @Schema(allowableValues = {"comments", "all", "none"}) String notifyMode,
      boolean draft,
      @Nullable @Schema(description = "Markdown an approved AI action wrote for a page nobody has opened yet; the editor makes it the page's first content") String seed) {}

  @Transactional(readOnly = true)
  public List<WikiPageNode> tree() {
    var nodes = visible("p.archived_at is null", Map.of());
    var ids = new HashSet<UUID>();
    nodes.forEach(n -> ids.add(n.id()));
    return nodes.stream()
        .map(n -> n.parentId() != null && !ids.contains(n.parentId())
            ? new WikiPageNode(n.id(), null, n.title(), n.position(), n.visibility(), n.updatedAt(), n.draft()) : n)
        .toList();
  }

  /** Deleted pages you can see, newest first: the top of each deleted branch only. */
  @Transactional(readOnly = true)
  public List<WikiPageNode> trash() {
    return visible("""
        p.archived_at is not null
          and (p.parent_id is null or not exists
               (select 1 from wiki_pages up where up.id = p.parent_id and up.archived_at = p.archived_at))""", Map.of())
        .stream().sorted((a, b) -> b.updatedAt().compareTo(a.updatedAt())).limit(50).toList();
  }

  private List<WikiPageNode> visible(String where, Map<String, Object> params) {
    var me = CurrentUser.require();
    var all = new HashMap<String, Object>(params);
    all.put("me", me.membershipId());
    all.put("member", access.isMember(me.membershipId()));
    return jdbc.sql("""
            select p.id, p.parent_id, p.title, p.position, p.workspace_access, coalesce(p.archived_at, p.updated_at), p.draft
            from wiki_pages p where %s and %s
            order by p.position, lower(p.title)""".formatted(where, WikiAccess.visibleTo()))
        .params(all)
        .query((rs, n) -> new WikiPageNode(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
            rs.getDouble(4), "none".equals(rs.getString(5)) ? "private" : "workspace",
            rs.getObject(6, OffsetDateTime.class).toInstant(), rs.getBoolean(7)))
        .list();
  }

  /**
   * Creates a page. A subpage starts with its parent's access (workspace level and grants);
   * a top-level page is open to every member to edit. The creator always becomes an owner.
   */
  public WikiPageNode create(@Nullable UUID parentId, @Nullable String title) {
    return create(parentId, title, false);
  }

  /** As {@link #create(UUID, String)}; a draft stays the creator's alone until published. A subpage of a draft is a draft. */
  public WikiPageNode create(@Nullable UUID parentId, @Nullable String title, boolean asDraft) {
    var me = CurrentUser.require();
    String workspaceAccess = "editor";
    boolean draft = asDraft;
    if (parentId != null) {
      access.require(parentId, me.membershipId(), WikiAccess.EDITOR, false);
      workspaceAccess = jdbc.sql("select workspace_access from wiki_pages where id = ?").param(parentId)
          .query(String.class).single();
      draft = draft || jdbc.sql("select draft from wiki_pages where id = ?").param(parentId).query(Boolean.class).single();
    } else if (!access.isMember(me.membershipId())) {
      throw ApiException.forbidden("Guests can't create pages. Ask a member to share one with you.");
    }
    String clean = clean(title);
    UUID id = UUID.randomUUID();
    double position = jdbc.sql("select coalesce(max(position), 0) + 1 from wiki_pages where parent_id is not distinct from ?")
        .param(parentId).query(Double.class).single();
    jdbc.sql("""
            insert into wiki_pages (id, tenant_id, parent_id, title, position, workspace_access, created_by, updated_by, draft)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), parentId, clean, position, workspaceAccess, me.membershipId(), me.membershipId(), draft)
        .update();
    if (parentId != null) {
      jdbc.sql("""
              insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
              select gen_random_uuid(), tenant_id, subject_type, subject_id, relation, resource_type, ?
              from resource_grants where resource_type = 'page' and resource_id = ?""")
          .params(id, parentId).update();
    }
    grantOwner(id, me.membershipId());
    audit.record("wiki.page_created", "page", id, Map.of("title", clean));
    outbox.publish("wiki.page_created", Map.of("pageId", id));
    search.refreshPage(id);
    return new WikiPageNode(id, parentId, clean, position, "none".equals(workspaceAccess) ? "private" : "workspace", Instant.now(), draft);
  }

  void grantOwner(UUID pageId, UUID membershipId) {
    jdbc.sql("""
            insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
            values (?, ?, 'membership', ?, 'owner', 'page', ?)
            on conflict (subject_type, subject_id, resource_type, resource_id) do update set relation = 'owner'""")
        .params(UUID.randomUUID(), TenantContext.require(), membershipId, pageId).update();
  }

  @Transactional(readOnly = true)
  public WikiPage get(UUID id) {
    var me = CurrentUser.require();
    String relation = access.require(id, me.membershipId(), WikiAccess.VIEWER, true);
    record Row(String title, UUID parentId, String workspace, byte[] state, long stateSeq, String createdBy,
        Instant createdAt, String updatedBy, Instant updatedAt, boolean archived, boolean locked, String lockedBy,
        boolean favourite, boolean draft, String seed) {}
    var row = jdbc.sql("""
            select p.title, p.parent_id, p.workspace_access, p.state, p.state_seq, cu.name, p.created_at, uu.name,
                   p.updated_at, p.archived_at is not null, p.locked_at is not null, lu.name,
                   exists (select 1 from wiki_favourites f where f.page_id = p.id and f.membership_id = ?), p.draft,
                   case when p.state is null then p.content ->> 'seed' end
            from wiki_pages p
            join memberships cm on cm.id = p.created_by join users cu on cu.id = cm.user_id
            left join memberships um on um.id = p.updated_by left join users uu on uu.id = um.user_id
            left join memberships lm on lm.id = p.locked_by left join users lu on lu.id = lm.user_id
            where p.id = ?""")
        .params(me.membershipId(), id)
        .query((rs, n) -> new Row(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getBytes(4),
            rs.getLong(5), rs.getString(6), rs.getObject(7, OffsetDateTime.class).toInstant(), rs.getString(8),
            rs.getObject(9, OffsetDateTime.class).toInstant(), rs.getBoolean(10), rs.getBoolean(11), rs.getString(12),
            rs.getBoolean(13), rs.getBoolean(14), rs.getString(15)))
        .single();
    var children = visible("p.archived_at is null and p.parent_id = :page", Map.of("page", id));
    return new WikiPage(id, row.title(), row.parentId(), path(row.parentId(), me.membershipId()), relation, row.workspace(),
        row.state() == null ? null : Base64.getEncoder().encodeToString(row.state()), row.stateSeq(),
        updatesAfter(id, row.stateSeq()), children, row.createdBy(), row.createdAt(), row.updatedBy(), row.updatedAt(),
        row.archived(), row.locked(), row.lockedBy(), row.favourite(), extras.modeOf(id, me.membershipId()), row.draft(),
        row.seed() == null || row.stateSeq() > 0 || !"editor".equals(relation) && !"owner".equals(relation) ? null : row.seed());
  }

  /**
   * The signed-in person's level on a live (not deleted) page, for the live channel token. A
   * locked page is read-only for everyone, so nobody gets an editing token.
   */
  @Transactional(readOnly = true)
  public String liveAccess(UUID id) {
    String relation = access.require(id, CurrentUser.require().membershipId(), WikiAccess.VIEWER, false);
    boolean locked = jdbc.sql("select locked_at is not null from wiki_pages where id = ?").param(id).query(Boolean.class).single();
    return locked && com.companybrain.access.PermissionEvaluator.rank(relation)
        >= com.companybrain.access.PermissionEvaluator.rank(WikiAccess.EDITOR) ? WikiAccess.COMMENTER : relation;
  }

  /** A copy of the page next to the original, with its content and access settings. You own the copy. */
  public WikiPageNode duplicate(UUID id) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), WikiAccess.VIEWER, false);
    record Source(UUID parentId, String title, String workspace, boolean draft) {}
    var src = jdbc.sql("select parent_id, title, workspace_access, draft from wiki_pages where id = ?").param(id)
        .query((rs, n) -> new Source(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getBoolean(4))).single();
    if (src.parentId() != null) {
      access.require(src.parentId(), me.membershipId(), WikiAccess.EDITOR, false);
    } else if (!access.isMember(me.membershipId())) {
      throw ApiException.forbidden("Guests can't create pages. Ask a member to share one with you.");
    }
    String base = src.title().isBlank() ? "" : src.title();
    String title = base.isEmpty() ? "" : (base.length() > 292 ? base.substring(0, 292) : base) + " (copy)";
    UUID copy = UUID.randomUUID();
    double position = jdbc.sql("select coalesce(max(position), 0) + 1 from wiki_pages where parent_id is not distinct from ?")
        .param(src.parentId()).query(Double.class).single();
    // Copy the stored state and the edits after it as they are, so the copy is exact.
    jdbc.sql("""
            insert into wiki_pages (id, tenant_id, parent_id, title, position, workspace_access, state, state_seq,
                                    last_seq, content, content_text, created_by, updated_by, draft)
            select ?, tenant_id, parent_id, ?, ?, workspace_access, state, state_seq, last_seq, content, content_text, ?, ?, draft
            from wiki_pages where id = ?""")
        .params(copy, title, position, me.membershipId(), me.membershipId(), id).update();
    jdbc.sql("""
            insert into wiki_page_updates (tenant_id, page_id, seq, data, author_id)
            select tenant_id, ?, seq, data, ? from wiki_page_updates where page_id = ?""")
        .params(copy, me.membershipId(), id).update();
    jdbc.sql("""
            insert into resource_grants (id, tenant_id, subject_type, subject_id, relation, resource_type, resource_id)
            select gen_random_uuid(), tenant_id, subject_type, subject_id, relation, resource_type, ?
            from resource_grants where resource_type = 'page' and resource_id = ?""")
        .params(copy, id).update();
    grantOwner(copy, me.membershipId());
    audit.record("wiki.page_duplicated", "page", copy, Map.of("from", id));
    outbox.publish("wiki.page_created", Map.of("pageId", copy));
    search.refreshPage(copy);
    return new WikiPageNode(copy, src.parentId(), title, position, "none".equals(src.workspace()) ? "private" : "workspace", Instant.now(), src.draft());
  }

  /** The pages the signed-in person starred, that they can still open. */
  @Transactional(readOnly = true)
  public List<WikiPageNode> favourites() {
    return visible("p.archived_at is null and exists (select 1 from wiki_favourites f where f.page_id = p.id and f.membership_id = :me)",
        Map.of());
  }

  public void favourite(UUID id, boolean on) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), WikiAccess.VIEWER, false);
    if (on) {
      jdbc.sql("""
              insert into wiki_favourites (tenant_id, membership_id, page_id) values (?, ?, ?)
              on conflict do nothing""")
          .params(TenantContext.require(), me.membershipId(), id).update();
    } else {
      jdbc.sql("delete from wiki_favourites where membership_id = ? and page_id = ?").params(me.membershipId(), id).update();
    }
  }

  List<WikiUpdate> updatesAfter(UUID pageId, long after) {
    return jdbc.sql("select seq, data from wiki_page_updates where page_id = ? and seq > ? order by seq")
        .params(pageId, after)
        .query((rs, n) -> new WikiUpdate(rs.getLong(1), Base64.getEncoder().encodeToString(rs.getBytes(2))))
        .list();
  }

  /** Ancestors from the top down, stopping above the first one the person can't see. */
  private List<WikiCrumb> path(@Nullable UUID parentId, UUID membershipId) {
    var crumbs = new ArrayList<WikiCrumb>();
    UUID current = parentId;
    for (int depth = 0; current != null && depth < 50; depth++) {
      if (access.of(current, membershipId).isEmpty()) break;
      UUID at = current;
      record Row(String title, UUID parent) {}
      var row = jdbc.sql("select title, parent_id from wiki_pages where id = ?").param(at)
          .query((rs, n) -> new Row(rs.getString(1), rs.getObject(2, UUID.class))).single();
      crumbs.addFirst(new WikiCrumb(at, row.title()));
      current = row.parent();
    }
    return crumbs;
  }

  public void rename(UUID id, String title) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), WikiAccess.EDITOR, false);
    extras.requireUnlocked(id);
    String clean = clean(title);
    jdbc.sql("update wiki_pages set title = ?, updated_by = ?, updated_at = now() where id = ?")
        .params(clean, me.membershipId(), id).update();
    audit.record("wiki.page_renamed", "page", id, Map.of("title", clean));
    outbox.publish("wiki.page_changed", Map.of("pageId", id));
    search.refreshPage(id);
    // Subpages show their parent's title as context in search.
    jdbc.sql("select id from wiki_pages where parent_id = ? and archived_at is null").param(id).query(UUID.class).list()
        .forEach(search::refreshPage);
  }

  /** Moves a page under another (or to the top level). Needs edit rights on both ends. */
  public void move(UUID id, @Nullable UUID parentId, @Nullable Double position) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), WikiAccess.EDITOR, false);
    extras.requireUnlocked(id);
    if (parentId != null) {
      access.require(parentId, me.membershipId(), WikiAccess.EDITOR, false);
      boolean intoItself = jdbc.sql("""
              with recursive up(id, parent_id) as (
                select id, parent_id from wiki_pages where id = ?
                union all
                select p.id, p.parent_id from wiki_pages p join up on p.id = up.parent_id)
              select count(*) from up where id = ?""")
          .params(parentId, id).query(Integer.class).single() > 0;
      if (intoItself) throw ApiException.badRequest("move_into_itself", "A page can't move inside itself.");
    } else if (!access.isMember(me.membershipId())) {
      throw ApiException.forbidden("Guests can't move pages to the top level.");
    }
    double at = position != null ? position
        : jdbc.sql("select coalesce(max(position), 0) + 1 from wiki_pages where parent_id is not distinct from ? and id <> ?")
            .params(parentId, id).query(Double.class).single();
    jdbc.sql("update wiki_pages set parent_id = ?, position = ?, updated_by = ?, updated_at = now() where id = ?")
        .params(parentId, at, me.membershipId(), id).update();
    var details = new HashMap<String, Object>();
    details.put("parentId", parentId == null ? "top" : parentId);
    audit.record("wiki.page_moved", "page", id, details);
    outbox.publish("wiki.page_changed", Map.of("pageId", id));
    search.refreshPage(id);
  }

  /**
   * Publishes a draft (its creator only): it becomes visible to whoever it is shared with, as a page
   * would have been, and it is searchable. Subpages that are drafts because this page was go with it.
   */
  public void publish(UUID id) {
    setDraft(id, false);
  }

  /** Takes a published page back to a draft that only its creator can see. */
  public void unpublish(UUID id) {
    setDraft(id, true);
  }

  private void setDraft(UUID id, boolean draft) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), WikiAccess.EDITOR, false);
    UUID creator = jdbc.sql("select created_by from wiki_pages where id = ?").param(id).query(UUID.class).single();
    if (!creator.equals(me.membershipId())) throw ApiException.forbidden("Only the person who created a page can publish it or move it back to drafts.");
    var ids = jdbc.sql("""
            with recursive down(id) as (
              select id from wiki_pages where id = ?
              union all
              select p.id from wiki_pages p join down on p.parent_id = down.id where p.archived_at is null and p.draft = ? and p.created_by = ?)
            update wiki_pages set draft = ?, updated_at = now() where id in (select id from down) and draft <> ?
            returning id""")
        .params(id, !draft, me.membershipId(), draft, draft).query(UUID.class).list();
    audit.record(draft ? "wiki.unpublished" : "wiki.published", "page", id, Map.of("pages", ids.size()));
    outbox.publish("wiki.page_changed", Map.of("pageId", id));
    ids.forEach(search::refreshPage);
  }

  /** Moves a page and everything under it to the trash. */
  public void archive(UUID id) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), WikiAccess.EDITOR, false);
    extras.requireUnlocked(id);
    var ids = jdbc.sql("""
            with recursive down(id) as (
              select id from wiki_pages where id = ?
              union all
              select p.id from wiki_pages p join down on p.parent_id = down.id where p.archived_at is null)
            update wiki_pages set archived_at = now(), archived_by = ? where id in (select id from down)
            returning id""")
        .params(id, me.membershipId()).query(UUID.class).list();
    audit.record("wiki.page_deleted", "page", id, Map.of("pages", ids.size()));
    outbox.publish("wiki.page_changed", Map.of("pageId", id));
    ids.forEach(search::refreshPage);
  }

  /** Brings a page back, with the subpages deleted along with it; to the top if its parent is gone. */
  public void restore(UUID id) {
    var me = CurrentUser.require();
    access.require(id, me.membershipId(), WikiAccess.EDITOR, true);
    var ids = jdbc.sql("""
            with recursive down(id, archived_at) as (
              select id, archived_at from wiki_pages where id = ? and archived_at is not null
              union all
              select p.id, p.archived_at from wiki_pages p join down on p.parent_id = down.id
              where p.archived_at = down.archived_at)
            update wiki_pages set archived_at = null, archived_by = null where id in (select id from down)
            returning id""")
        .param(id).query(UUID.class).list();
    if (ids.isEmpty()) return;
    jdbc.sql("""
            update wiki_pages set parent_id = null
            where id = ? and parent_id in (select id from wiki_pages where archived_at is not null)""")
        .param(id).update();
    audit.record("wiki.page_restored", "page", id, Map.of("pages", ids.size()));
    outbox.publish("wiki.page_changed", Map.of("pageId", id));
    ids.forEach(search::refreshPage);
  }

  private static String clean(@Nullable String title) {
    String t = title == null ? "" : title.strip();
    if (t.length() > 300) throw ApiException.badRequest("title_too_long", "Keep the title under 300 characters.");
    return t;
  }
}
