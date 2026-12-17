package com.companybrain.search;

import com.companybrain.shared.TenantContext;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * On start-up, rebuilds the index of every workspace whose index is older than
 * {@link SearchIndex#VERSION}: workspaces from before search existed, and after a change to what
 * documents hold. Each workspace is rebuilt in its own transaction, so one failure stops no other.
 */
@Component
class SearchRebuild {
  private static final Logger log = LoggerFactory.getLogger(SearchRebuild.class);

  private final JdbcClient jdbc;
  private final SearchIndex index;
  private final TransactionTemplate tx;

  SearchRebuild(JdbcClient jdbc, SearchIndex index, PlatformTransactionManager tx) {
    this.jdbc = jdbc;
    this.index = index;
    this.tx = new TransactionTemplate(tx);
  }

  @EventListener(ApplicationReadyEvent.class)
  void rebuildOutdated() {
    var due = jdbc.sql("select * from cb_search_rebuild_due(?)").param(SearchIndex.VERSION).query(UUID.class).list();
    for (UUID tenant : due) {
      try {
        TenantContext.callAs(tenant, () -> tx.execute(status -> {
          index.rebuild();
          return null;
        }));
      } catch (RuntimeException e) {
        log.warn("Search index rebuild failed for workspace {}: {}", tenant, e.getMessage());
      }
    }
    if (!due.isEmpty()) log.info("Rebuilt the search index for {} workspace(s)", due.size());
  }
}
