package com.companybrain.wiki;

import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Emoji reactions on a page or one of its comments. Anyone who can comment may react; anyone who
 * can open the page sees the counts. The emoji come from a fixed set.
 */
@Service
@Transactional
public class WikiReactions {
  /** The emoji people may use. */
  static final Set<String> ALLOWED = Set.of("👍", "❤️", "🎉", "😄", "😮", "🙏", "👀", "✅");

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final Outbox outbox;

  WikiReactions(JdbcClient jdbc, WikiAccess access, Outbox outbox) {
    this.jdbc = jdbc;
    this.access = access;
    this.outbox = outbox;
  }

  /** One emoji on one target: how many people used it, and whether the asker is one of them. */
  public record WikiReaction(@Nullable UUID commentId, String emoji, int count, boolean mine) {}

  @Transactional(readOnly = true)
  public List<WikiReaction> list(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    return jdbc.sql("""
            select comment_id, emoji, count(*), bool_or(member_id = ?)
            from wiki_reactions where page_id = ?
            group by comment_id, emoji order by min(created_at)""")
        .params(me.membershipId(), pageId)
        .query((rs, n) -> new WikiReaction(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3), rs.getBoolean(4))).list();
  }

  /** Adds the person's reaction; reacting twice with the same emoji changes nothing. */
  public void add(UUID pageId, String emoji, @Nullable UUID commentId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.COMMENTER, false);
    check(pageId, emoji, commentId);
    jdbc.sql("""
            insert into wiki_reactions (id, tenant_id, page_id, comment_id, member_id, emoji)
            values (?, ?, ?, ?, ?, ?) on conflict do nothing""")
        .params(UUID.randomUUID(), TenantContext.require(), pageId, commentId, me.membershipId(), emoji).update();
    outbox.publish("wiki.reactions_changed", Map.of("pageId", pageId));
  }

  /** Takes back the person's own reaction. */
  public void remove(UUID pageId, String emoji, @Nullable UUID commentId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.COMMENTER, false);
    check(pageId, emoji, commentId);
    jdbc.sql("""
            delete from wiki_reactions where page_id = ? and member_id = ? and emoji = ?
              and comment_id is not distinct from ?""")
        .params(pageId, me.membershipId(), emoji, commentId).update();
    outbox.publish("wiki.reactions_changed", Map.of("pageId", pageId));
  }

  private void check(UUID pageId, String emoji, @Nullable UUID commentId) {
    if (emoji == null || !ALLOWED.contains(emoji)) throw ApiException.badRequest("bad_emoji", "Choose one of the offered reactions.");
    if (commentId != null) {
      boolean onPage = jdbc.sql("select count(*) from wiki_comments where id = ? and page_id = ?").params(commentId, pageId)
          .query(Integer.class).single() > 0;
      if (!onPage) throw ApiException.notFound("That comment doesn't exist.");
    }
  }
}
