package com.companybrain.wiki;

import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * What AI actions need from Knowledge (AA-1): finding pages the person can open, and creating a page
 * as their draft through {@link WikiPages#create}, as them. The page's text is kept as Markdown until
 * the page is first opened, when the editor makes it the page's content; until then it reads as plain text.
 */
@Service
@Transactional
public class WikiForAi {
  public record Made(UUID id, String link) {}

  static final int MAX_TEXT = 20_000;

  private final WikiPages pages;
  private final WikiAccess access;
  private final JdbcClient jdbc;
  private final SearchIndex search;
  private final JsonMapper json;

  WikiForAi(WikiPages pages, WikiAccess access, JdbcClient jdbc, SearchIndex search, JsonMapper json) {
    this.pages = pages;
    this.access = access;
    this.jdbc = jdbc;
    this.search = search;
    this.json = json;
  }

  /** Pages the signed-in person can open whose title has these words. */
  @Transactional(readOnly = true)
  public String findPages(String words) {
    String w = words == null ? "" : words.strip().toLowerCase(Locale.ROOT);
    var found = pages.tree().stream().filter(p -> w.isEmpty() || p.title().toLowerCase(Locale.ROOT).contains(w)).limit(10)
        .map(p -> (p.title().isBlank() ? "Untitled" : p.title()) + " id " + p.id()).toList();
    return found.isEmpty() ? "No page you can open matches." : String.join("\n", found);
  }

  /** Refuses unless the signed-in person could add a page here by hand: under a page they can edit, or at the top as a member. */
  @Transactional(readOnly = true)
  public void requireCanAdd(@Nullable UUID parentId) {
    UUID me = CurrentUser.require().membershipId();
    if (parentId != null) access.require(parentId, me, WikiAccess.EDITOR, false);
    else if (!access.isMember(me)) throw ApiException.forbidden("Guests can't create pages. Ask a member to share one with you.");
  }

  /** The page's title as the signed-in person sees it; not found if they can't open it. */
  @Transactional(readOnly = true)
  public String label(UUID pageId) {
    access.require(pageId, CurrentUser.require().membershipId(), WikiAccess.VIEWER, false);
    String t = jdbc.sql("select title from wiki_pages where id = ?").param(pageId).query(String.class).single();
    return t.isBlank() ? "Untitled" : t;
  }

  @Transactional(readOnly = true)
  public boolean canOpen(@Nullable UUID pageId, UUID membershipId) {
    return pageId == null || access.of(pageId, membershipId).isPresent();
  }

  /** The page's owners now: people granted owner, directly, while they are active members. */
  @Transactional(readOnly = true)
  public List<UUID> owners(UUID pageId) {
    return jdbc.sql("""
            select g.subject_id from resource_grants g join memberships m on m.id = g.subject_id
            where g.resource_type = 'page' and g.resource_id = ? and g.relation = 'owner' and g.subject_type = 'membership' and m.status = 'active'""")
        .param(pageId).query(UUID.class).list();
  }

  /** A new page, as the person's draft that only they see until they publish it, with this text waiting for the editor. */
  public Made createDraft(@Nullable UUID parentId, String title, String markdown) {
    requireCanAdd(parentId);
    if (markdown.length() > MAX_TEXT) throw ApiException.badRequest("too_long", "Keep the page under " + MAX_TEXT + " characters.");
    var node = pages.create(parentId, title, true);
    var content = new LinkedHashMap<String, Object>();
    content.put("type", "doc");
    content.put("content", paragraphs(markdown));
    content.put("seed", markdown);
    jdbc.sql("update wiki_pages set content = cast(? as jsonb), content_text = ? where id = ?")
        .params(json.writeValueAsString(content), plain(markdown), node.id()).update();
    search.refreshPage(node.id());
    return new Made(node.id(), "/knowledge/wiki/" + node.id());
  }

  /** Plain paragraphs, so the page reads and searches sensibly before the editor turns the Markdown into formatted content. */
  private static List<Map<String, Object>> paragraphs(String markdown) {
    var out = new ArrayList<Map<String, Object>>();
    for (String block : plain(markdown).split("\\n\\s*\\n")) {
      if (block.isBlank()) continue;
      out.add(Map.of("type", "paragraph", "content", List.of(Map.of("type", "text", "text", block.strip()))));
    }
    return out;
  }

  private static String plain(String markdown) {
    return markdown.replaceAll("(?m)^#{1,6}\\s+", "").replaceAll("(?m)^\\s*[-*]\\s+", "• ").replace("**", "").strip();
  }
}
