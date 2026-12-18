package com.companybrain.wiki;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Per-page extras: locking, "notify me", and who has been looking at and editing a page. */
@Service
@Transactional
public class WikiExtras {
  static final String COMMENTS = "comments";
  static final String ALL = "all";
  static final String NONE = "none";

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final AuditLog audit;
  private final Outbox outbox;

  WikiExtras(JdbcClient jdbc, WikiAccess access, AuditLog audit, Outbox outbox) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.outbox = outbox;
  }

  public record WikiNotifyMode(@Schema(allowableValues = {"comments", "all", "none"}) String mode) {}

  public record WikiPersonActivity(String name, @Nullable Integer views, Instant at) {}

  public record WikiAnalytics(
      long totalViews, long uniqueViewers, List<WikiPersonActivity> recentViewers, List<WikiPersonActivity> recentEditors) {}

  // ---- Locking ----------------------------------------------------------------------------

  /** Anyone who can edit may lock a page, so it can't be changed by accident. */
  public void lock(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.EDITOR, false);
    int changed = jdbc.sql("update wiki_pages set locked_at = now(), locked_by = ? where id = ? and locked_at is null")
        .params(me.membershipId(), pageId).update();
    if (changed == 0) return;
    audit.record("wiki.page_locked", "page", pageId, Map.of());
    outbox.publish("wiki.page_changed", Map.of("pageId", pageId));
  }

  /** Only the person who locked a page, or a page owner, can unlock it. */
  public void unlock(UUID pageId) {
    var me = CurrentUser.require();
    String relation = access.require(pageId, me.membershipId(), WikiAccess.EDITOR, false);
    UUID lockedBy = jdbc.sql("select locked_by from wiki_pages where id = ?").param(pageId).query(UUID.class).optional()
        .orElse(null);
    if (lockedBy == null) return;
    if (!lockedBy.equals(me.membershipId()) && !WikiAccess.OWNER.equals(relation)) {
      throw ApiException.forbidden("Only the person who locked this page, or a page owner, can unlock it.");
    }
    jdbc.sql("update wiki_pages set locked_at = null, locked_by = null where id = ?").param(pageId).update();
    audit.record("wiki.page_unlocked", "page", pageId, Map.of());
    outbox.publish("wiki.page_changed", Map.of("pageId", pageId));
  }

  /** Refuses changes to a locked page. */
  void requireUnlocked(UUID pageId) {
    boolean locked = jdbc.sql("select locked_at is not null from wiki_pages where id = ?").param(pageId)
        .query(Boolean.class).optional().orElse(false);
    if (locked) throw ApiException.conflict("page_locked", "This page is locked. Unlock it to make changes.");
  }

  // ---- Notify me --------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public WikiNotifyMode notifyMode(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    return new WikiNotifyMode(modeOf(pageId, me.membershipId()));
  }

  String modeOf(UUID pageId, UUID membershipId) {
    return jdbc.sql("select mode from wiki_subscriptions where page_id = ? and membership_id = ?")
        .params(pageId, membershipId).query(String.class).optional().orElse(COMMENTS);
  }

  public WikiNotifyMode setNotifyMode(UUID pageId, String mode) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    if (!List.of(COMMENTS, ALL, NONE).contains(mode)) {
      throw ApiException.badRequest("bad_mode", "Choose all changes, comments only, or nothing.");
    }
    if (COMMENTS.equals(mode)) {
      jdbc.sql("delete from wiki_subscriptions where page_id = ? and membership_id = ?").params(pageId, me.membershipId()).update();
    } else {
      jdbc.sql("""
              insert into wiki_subscriptions (tenant_id, membership_id, page_id, mode) values (?, ?, ?, ?)
              on conflict (membership_id, page_id) do update set mode = excluded.mode""")
          .params(TenantContext.require(), me.membershipId(), pageId, mode).update();
    }
    return new WikiNotifyMode(mode);
  }

  /** The people who asked to be told about every change to the page. */
  List<UUID> followers(UUID pageId) {
    return jdbc.sql("select membership_id from wiki_subscriptions where page_id = ? and mode = 'all'").param(pageId)
        .query(UUID.class).list();
  }

  /** Of these people, the ones who turned notifications off for the page. */
  java.util.Set<UUID> muted(UUID pageId, Collection<UUID> people) {
    if (people.isEmpty()) return java.util.Set.of();
    return new java.util.HashSet<>(jdbc.sql(
            "select membership_id from wiki_subscriptions where page_id = :page and mode = 'none' and membership_id in (:people)")
        .param("page", pageId).param("people", people).query(UUID.class).list());
  }

  // ---- Analytics --------------------------------------------------------------------------

  /** Counts one more time the signed-in person opened the page. */
  public void recordView(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    jdbc.sql("""
            insert into wiki_page_views (tenant_id, page_id, membership_id) values (?, ?, ?)
            on conflict (page_id, membership_id) do update
              set views = wiki_page_views.views + 1, last_viewed_at = now()""")
        .params(TenantContext.require(), pageId, me.membershipId()).update();
  }

  /** Who has been looking at and editing the page. Only people who can edit it may see this. */
  @Transactional(readOnly = true)
  public WikiAnalytics analytics(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.EDITOR, false);
    long total = jdbc.sql("select coalesce(sum(views), 0) from wiki_page_views where page_id = ?").param(pageId)
        .query(Long.class).single();
    long unique = jdbc.sql("select count(*) from wiki_page_views where page_id = ?").param(pageId).query(Long.class).single();
    var viewers = jdbc.sql("""
            select u.name, v.views, v.last_viewed_at from wiki_page_views v
            join memberships m on m.id = v.membership_id join users u on u.id = m.user_id
            where v.page_id = ? order by v.last_viewed_at desc limit 10""")
        .param(pageId)
        .query((rs, n) -> new WikiPersonActivity(rs.getString(1), rs.getInt(2), rs.getObject(3, OffsetDateTime.class).toInstant()))
        .list();
    var editors = jdbc.sql("""
            select u.name, max(e.at) from (
              select created_by as who, created_at as at from wiki_page_versions where page_id = ?
              union all
              select updated_by, updated_at from wiki_pages where id = ? and updated_by is not null) e
            join memberships m on m.id = e.who join users u on u.id = m.user_id
            group by u.name order by max(e.at) desc limit 10""")
        .params(pageId, pageId)
        .query((rs, n) -> new WikiPersonActivity(rs.getString(1), null, rs.getObject(2, OffsetDateTime.class).toInstant()))
        .list();
    return new WikiAnalytics(total, unique, viewers, editors);
  }
}
