package com.companybrain.wiki;

import com.companybrain.events.LiveEvents;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * A page's content as a Yjs document, which the API stores without interpreting (ADR 0012).
 * Edits are numbered per page and relayed to everyone with the page open; a snapshot from an
 * editor replaces the edits it covers and carries readable JSON and plain text for search,
 * versions and AI.
 */
@Service
@Transactional
public class WikiDocuments {
  static final int MAX_UPDATE_BYTES = 512 * 1024;
  static final int MAX_STATE_BYTES = 8 * 1024 * 1024;
  static final int MAX_TEXT = 500_000;
  /** A snapshot becomes a version when the last one is older than this. */
  static final Duration VERSION_EVERY = Duration.ofMinutes(10);

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final WikiPages pages;
  private final LiveEvents live;
  private final SearchIndex search;
  private final JsonMapper json;
  private final WikiExtras extras;
  private final Notifications notifications;
  private final WikiBlocks blocks;

  WikiDocuments(JdbcClient jdbc, WikiAccess access, WikiPages pages, LiveEvents live, SearchIndex search, JsonMapper json,
      WikiExtras extras, Notifications notifications, WikiBlocks blocks) {
    this.blocks = blocks;
    this.extras = extras;
    this.notifications = notifications;
    this.jdbc = jdbc;
    this.access = access;
    this.pages = pages;
    this.live = live;
    this.search = search;
    this.json = json;
  }

  public record WikiVersionSummary(UUID id, String title, String createdBy, Instant createdAt) {}

  public record WikiVersion(UUID id, String title, String content, String createdBy, Instant createdAt) {}

  /** Stores one edit and sends it to everyone with the page open; returns its number. */
  public long append(UUID pageId, String data) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.EDITOR, false);
    extras.requireUnlocked(pageId);
    byte[] bytes = decode(data, MAX_UPDATE_BYTES);
    long seq = jdbc.sql("""
            update wiki_pages set last_seq = last_seq + 1, updated_by = ?, updated_at = now()
            where id = ? returning last_seq""")
        .params(me.membershipId(), pageId).query(Long.class).single();
    jdbc.sql("insert into wiki_page_updates (tenant_id, page_id, seq, data, author_id) values (?, ?, ?, ?, ?)")
        .params(TenantContext.require(), pageId, seq, bytes, me.membershipId()).update();
    live.publishAfterCommit("wiki.update", Map.of("pageId", pageId, "seq", seq, "update", data, "by", me.membershipId()));
    return seq;
  }

  /** Edits after `after`, for a reader catching up. 409 when they were folded into a snapshot. */
  @Transactional(readOnly = true)
  public List<WikiPages.WikiUpdate> since(UUID pageId, long after) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, true);
    long stateSeq = jdbc.sql("select state_seq from wiki_pages where id = ?").param(pageId).query(Long.class).single();
    if (after < stateSeq) throw ApiException.conflict("compacted", "This page changed a lot; reload it.");
    return pages.updatesAfter(pageId, after);
  }

  /**
   * Saves an editor's merged state, covering every edit up to `upToSeq`, with the page's readable
   * content. A snapshot older than the stored one is refused, so no edit is ever dropped.
   */
  public long snapshot(UUID pageId, String state, long upToSeq, String content, String text) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.EDITOR, false);
    extras.requireUnlocked(pageId);
    byte[] bytes = decode(state, MAX_STATE_BYTES);
    if (text.length() > MAX_TEXT) throw ApiException.badRequest("too_long", "This page is too long to save.");
    tools.jackson.databind.JsonNode tree;
    try {
      tree = json.readTree(content);
      if (!tree.isObject()) throw new IllegalArgumentException();
    } catch (JacksonException | IllegalArgumentException e) {
      throw ApiException.badRequest("bad_content", "The page content isn't valid.");
    }
    record Seqs(long state, long last) {}
    var seqs = jdbc.sql("select state_seq, last_seq from wiki_pages where id = ? for update").param(pageId)
        .query((rs, n) -> new Seqs(rs.getLong(1), rs.getLong(2))).single();
    if (upToSeq > seqs.last()) throw ApiException.badRequest("bad_seq", "That snapshot covers edits that don't exist.");
    if (upToSeq < seqs.state()) throw ApiException.conflict("stale_snapshot", "A newer snapshot was already saved.");
    jdbc.sql("""
            update wiki_pages set state = ?, state_seq = ?, content = cast(? as jsonb), content_text = ?
            where id = ?""")
        .params(bytes, upToSeq, content, text, pageId).update();
    jdbc.sql("delete from wiki_page_updates where page_id = ? and seq <= ?").params(pageId, upToSeq).update();
    search.refreshPage(pageId);
    blocks.sync(pageId, tree, me);

    Instant last = jdbc.sql("select max(created_at) from wiki_page_versions where page_id = ?").param(pageId)
        .query(OffsetDateTime.class).optional().map(OffsetDateTime::toInstant).orElse(null);
    boolean hasText = !text.isBlank();
    if (hasText && (last == null || last.isBefore(Instant.now().minus(VERSION_EVERY)))) {
      saveVersion(pageId, me.membershipId());
      tellFollowers(pageId, me);
    }
    return upToSeq;
  }

  /** People who follow every change hear about an edit at most once per automatic version. */
  private void tellFollowers(UUID pageId, com.companybrain.shared.SessionUser me) {
    var followers = extras.followers(pageId);
    followers.removeIf(f -> f.equals(me.membershipId()) || access.of(pageId, f).isEmpty());
    if (followers.isEmpty()) return;
    String title = WikiSharing.display(jdbc.sql("select title from wiki_pages where id = ?").param(pageId).query(String.class).single());
    notifications.notify(followers, NotificationType.WIKI_UPDATED, me.name() + " edited “" + title + "”", null,
        "/knowledge/wiki/" + pageId, me.membershipId());
  }

  /** Saves the page's current content as a named point in its history. */
  public WikiVersionSummary saveVersion(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.EDITOR, false);
    boolean saved = jdbc.sql("select content is not null from wiki_pages where id = ?").param(pageId)
        .query(Boolean.class).single();
    if (!saved) throw ApiException.conflict("nothing_saved", "Write something on the page first.");
    UUID id = saveVersion(pageId, me.membershipId());
    return versions(pageId).stream().filter(v -> v.id().equals(id)).findFirst().orElseThrow();
  }

  private UUID saveVersion(UUID pageId, UUID by) {
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into wiki_page_versions (id, tenant_id, page_id, title, content, content_text, created_by)
            select ?, tenant_id, id, title, content, content_text, ? from wiki_pages where id = ?""")
        .params(id, by, pageId).update();
    return id;
  }

  @Transactional(readOnly = true)
  public List<WikiVersionSummary> versions(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, true);
    return jdbc.sql("""
            select v.id, v.title, u.name, v.created_at from wiki_page_versions v
            join memberships m on m.id = v.created_by join users u on u.id = m.user_id
            where v.page_id = ? order by v.created_at desc limit 100""")
        .param(pageId)
        .query((rs, n) -> new WikiVersionSummary(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
            rs.getObject(4, OffsetDateTime.class).toInstant()))
        .list();
  }

  @Transactional(readOnly = true)
  public WikiVersion version(UUID pageId, UUID versionId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, true);
    return jdbc.sql("""
            select v.id, v.title, v.content::text, u.name, v.created_at from wiki_page_versions v
            join memberships m on m.id = v.created_by join users u on u.id = m.user_id
            where v.page_id = ? and v.id = ?""")
        .params(pageId, versionId)
        .query((rs, n) -> new WikiVersion(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getObject(5, OffsetDateTime.class).toInstant()))
        .optional().orElseThrow(() -> ApiException.notFound("That version doesn't exist."));
  }

  private static byte[] decode(String base64, int max) {
    try {
      byte[] bytes = Base64.getDecoder().decode(base64 == null ? "" : base64);
      if (bytes.length == 0) throw new IllegalArgumentException();
      if (bytes.length > max) throw ApiException.badRequest("too_large", "That change is too large.");
      return bytes;
    } catch (IllegalArgumentException e) {
      throw ApiException.badRequest("bad_update", "That change isn't valid.");
    }
  }
}
