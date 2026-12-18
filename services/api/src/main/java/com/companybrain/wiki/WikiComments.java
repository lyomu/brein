package com.companybrain.wiki;

import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** WikiComment threads on a page: a comment, optionally on quoted text, with replies; resolvable. */
@Service
@Transactional
public class WikiComments {
  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final Outbox outbox;
  private final Notifications notifications;
  private final WikiExtras extras;

  WikiComments(JdbcClient jdbc, WikiAccess access, Outbox outbox, Notifications notifications, WikiExtras extras) {
    this.extras = extras;
    this.jdbc = jdbc;
    this.access = access;
    this.outbox = outbox;
    this.notifications = notifications;
  }

  public record WikiComment(
      UUID id,
      @Nullable UUID parentId,
      UUID authorId,
      String authorName,
      String body,
      @Nullable String quote,
      Instant createdAt,
      @Nullable Instant resolvedAt,
      @Nullable String resolvedBy) {}

  @Transactional(readOnly = true)
  public List<WikiComment> list(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    return jdbc.sql("""
            select c.id, c.parent_id, c.author_id, au.name, c.body, c.quote, c.created_at, c.resolved_at, ru.name
            from wiki_comments c
            join memberships am on am.id = c.author_id join users au on au.id = am.user_id
            left join memberships rm on rm.id = c.resolved_by left join users ru on ru.id = rm.user_id
            where c.page_id = ? order by c.created_at""")
        .param(pageId)
        .query((rs, n) -> new WikiComment(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
            rs.getString(4), rs.getString(5), rs.getString(6), rs.getObject(7, OffsetDateTime.class).toInstant(),
            instant(rs.getObject(8, OffsetDateTime.class)), rs.getString(9)))
        .list();
  }

  /**
   * Adds a comment or a reply. The page's owners and everyone already in the thread are told,
   * if they can still open the page.
   */
  public WikiComment add(UUID pageId, String body, @Nullable String quote, @Nullable UUID parentId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.COMMENTER, false);
    String text = body == null ? "" : body.strip();
    if (text.isEmpty() || text.length() > 4000) throw ApiException.badRequest("bad_comment", "Write a comment under 4,000 characters.");
    String quoted = quote == null || quote.isBlank() ? null : quote.strip();
    if (quoted != null && quoted.length() > 500) quoted = quoted.substring(0, 500);
    if (parentId != null) {
      boolean ok = jdbc.sql("select count(*) from wiki_comments where id = ? and page_id = ? and parent_id is null")
          .params(parentId, pageId).query(Integer.class).single() > 0;
      if (!ok) throw ApiException.notFound("That comment doesn't exist.");
      quoted = null;
    }
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into wiki_comments (id, tenant_id, page_id, parent_id, author_id, body, quote)
            values (?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), pageId, parentId, me.membershipId(), text, quoted).update();

    var recipients = new LinkedHashSet<UUID>(jdbc.sql("""
            select subject_id from resource_grants
            where resource_type = 'page' and resource_id = ? and subject_type = 'membership' and relation = 'owner'""")
        .param(pageId).query(UUID.class).list());
    if (parentId != null) {
      recipients.addAll(jdbc.sql("select distinct author_id from wiki_comments where id = ? or parent_id = ?")
          .params(parentId, parentId).query(UUID.class).list());
    }
    recipients.addAll(extras.followers(pageId));
    recipients.removeAll(extras.muted(pageId, recipients));
    recipients.removeIf(r -> access.of(pageId, r).isEmpty());
    String title = WikiSharing.display(jdbc.sql("select title from wiki_pages where id = ?").param(pageId).query(String.class).single());
    notifications.notify(recipients, NotificationType.WIKI_COMMENT,
        me.name() + (parentId == null ? " commented on “" : " replied on “") + title + "”",
        text.length() > 140 ? text.substring(0, 140) + "…" : text, "/knowledge/wiki/" + pageId, me.membershipId());
    outbox.publish("wiki.comments_changed", Map.of("pageId", pageId));
    return list(pageId).stream().filter(c -> c.id().equals(id)).findFirst().orElseThrow();
  }

  public void resolve(UUID commentId, boolean resolved) {
    var me = CurrentUser.require();
    UUID pageId = pageOf(commentId, true);
    access.require(pageId, me.membershipId(), WikiAccess.COMMENTER, false);
    jdbc.sql("update wiki_comments set resolved_at = ?, resolved_by = ? where id = ?")
        .params(resolved ? OffsetDateTime.now() : null, resolved ? me.membershipId() : null, commentId).update();
    outbox.publish("wiki.comments_changed", Map.of("pageId", pageId));
  }

  /** Authors can delete their own comments; page owners can delete any. Replies go with their thread. */
  public void delete(UUID commentId) {
    var me = CurrentUser.require();
    UUID pageId = pageOf(commentId, false);
    String relation = access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    UUID author = jdbc.sql("select author_id from wiki_comments where id = ?").param(commentId).query(UUID.class).single();
    if (!author.equals(me.membershipId()) && !WikiAccess.OWNER.equals(relation)) {
      throw ApiException.forbidden("You can only delete your own comments.");
    }
    jdbc.sql("delete from wiki_comments where id = ?").param(commentId).update();
    outbox.publish("wiki.comments_changed", Map.of("pageId", pageId));
  }

  private UUID pageOf(UUID commentId, boolean threadsOnly) {
    return jdbc.sql("select page_id from wiki_comments where id = ?" + (threadsOnly ? " and parent_id is null" : ""))
        .param(commentId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That comment doesn't exist."));
  }

  private static Instant instant(OffsetDateTime t) {
    return t == null ? null : t.toInstant();
  }
}
