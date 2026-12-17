package com.companybrain.search;

import com.companybrain.shared.TenantContext;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Adds a vector to every document that lacks a current one for the connected model. Does nothing
 * until a {@link TextEmbedder} exists. The model is called outside any transaction; a document that
 * changes meanwhile gets a stale hash and is picked up again on the next round.
 */
@Component
class SearchEmbeddings {
  private static final Logger log = LoggerFactory.getLogger(SearchEmbeddings.class);
  static final int BATCH = 32;
  private static final int MAX_ROUNDS = 100;

  private final JdbcClient jdbc;
  private final ObjectProvider<TextEmbedder> embedder;
  private final TransactionTemplate tx;

  SearchEmbeddings(JdbcClient jdbc, ObjectProvider<TextEmbedder> embedder, PlatformTransactionManager tx) {
    this.jdbc = jdbc;
    this.embedder = embedder;
    this.tx = new TransactionTemplate(tx);
  }

  record Due(UUID id, String hash, String text) {}

  @Scheduled(fixedDelayString = "${cb.search.embed-poll-millis:30000}", initialDelayString = "${cb.search.embed-poll-millis:30000}")
  void embedDue() {
    TextEmbedder model = embedder.getIfAvailable();
    if (model == null) return;
    var tenants = jdbc.sql("select * from cb_search_embedding_due(?)").param(model.model()).query(UUID.class).list();
    for (UUID tenant : tenants) {
      try {
        TenantContext.callAs(tenant, () -> embedWorkspace(model));
      } catch (RuntimeException e) {
        log.warn("Embedding failed for workspace {}: {}", tenant, e.getMessage());
      }
    }
  }

  /** Embeds the current workspace's due documents; returns how many vectors were written. */
  int embedWorkspace(TextEmbedder model) {
    int written = 0;
    for (int round = 0; round < MAX_ROUNDS; round++) {
      List<Due> due = tx.execute(status -> jdbc.sql("""
              select d.id, d.content_hash, d.title || chr(10) || coalesce(d.subtitle, '') || chr(10) || d.body
              from search_documents d
              where not exists (select 1 from search_embeddings e
                                where e.document_id = d.id and e.model = ? and e.content_hash = d.content_hash)
              order by d.updated_at limit ?""")
          .params(model.model(), BATCH)
          .query((rs, n) -> new Due(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3)))
          .list());
      if (due == null || due.isEmpty()) break;
      List<float[]> vectors = model.embed(due.stream().map(Due::text).toList());
      if (vectors.size() != due.size()) throw new IllegalStateException("Embedder returned " + vectors.size() + " vectors for " + due.size() + " texts");
      written += tx.execute(status -> {
        int n = 0;
        for (int i = 0; i < due.size(); i++) {
          // Skips documents deleted since they were read.
          n += jdbc.sql("""
                  insert into search_embeddings (tenant_id, document_id, model, content_hash, embedding)
                  select d.tenant_id, d.id, ?, ?, cast(? as vector) from search_documents d where d.id = ?
                  on conflict (document_id, model) do update
                    set content_hash = excluded.content_hash, embedding = excluded.embedding, created_at = now()""")
              .params(model.model(), due.get(i).hash(), Search.vectorLiteral(vectors.get(i)), due.get(i).id())
              .update();
        }
        return n;
      });
    }
    return written;
  }
}
