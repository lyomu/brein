package com.companybrain.wiki;

import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * What other modules may ask the wiki: whether a person can open a page, and its title. Always
 * answered with the page's own access rules, so a link never reveals a page its reader can't open.
 */
@Component
public class WikiLookup {
  public record PageRef(UUID id, String title) {}

  private final WikiAccess access;
  private final JdbcClient jdbc;

  WikiLookup(WikiAccess access, JdbcClient jdbc) {
    this.access = access;
    this.jdbc = jdbc;
  }

  /** The page, if it exists, isn't in the trash and the person can open it. */
  public Optional<PageRef> openable(UUID pageId, UUID membershipId) {
    var level = access.of(pageId, membershipId);
    if (level.isEmpty() || level.get().archived()) return Optional.empty();
    return jdbc.sql("select id, title from wiki_pages where id = ?").param(pageId)
        .query((rs, n) -> new PageRef(rs.getObject(1, UUID.class), rs.getString(2))).optional();
  }
}
