package com.companybrain.search;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Principal;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Finds what the viewers may see. The permission filter is part of every query, so nothing a viewer
 * can't open is ever ranked, counted or returned. Several viewers (an AI agent and the person it
 * acts for) see only what every one of them may see.
 */
@Service
public class Search {
  private static final Logger log = LoggerFactory.getLogger(Search.class);
  static final Set<String> TYPES =
      Set.of(SearchIndex.PERSON, SearchIndex.TEAM, SearchIndex.DEPARTMENT, SearchIndex.LOCATION, SearchIndex.PAGE, SearchIndex.PROJECT,
          SearchIndex.TASK);
  static final int MAX_LIMIT = 50;
  /** Texts up to this long are returned whole as passages. */
  static final int WHOLE_TEXT_CHARS = 6_000;
  /** Cosine distance beyond which a vector match is too weak to show (similarity under 0.3). */
  static final double MAX_DISTANCE = 0.7;

  public record SearchResult(
      UUID id,
      @Schema(allowableValues = {"person", "team", "department", "location", "page", "project", "task", "mail", "customer"}) String type,
      String title,
      @Nullable String subtitle,
      String link) {}

  public record SearchResults(String query, List<SearchResult> results, boolean semantic) {}

  /** A result with the part of its text that best matches the question, for answering from. */
  public record Passage(SearchResult result, String text) {}

  private record Found(String query, List<SearchResult> results, boolean semantic, Map<UUID, String> excerpts) {}

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final ObjectProvider<TextEmbedder> embedder;
  private final TransactionTemplate readOnly;
  private final List<LiveSearchSource> live;

  Search(JdbcClient jdbc, PermissionService permissions, ObjectProvider<TextEmbedder> embedder,
      PlatformTransactionManager tx, List<LiveSearchSource> live) {
    this.live = live;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.embedder = embedder;
    this.readOnly = new TransactionTemplate(tx);
    this.readOnly.setReadOnly(true);
  }

  public SearchResults search(List<Principal> viewers, String query, @Nullable Collection<String> types, int limit) {
    var found = find(viewers, query, types, limit, false, 0);
    // Live sources answer a single person only (never an agent acting with them), after the index.
    if (viewers.size() != 1 || viewers.get(0).type() != Principal.Type.MEMBERSHIP || query == null || query.isBlank()) {
      return new SearchResults(found.query(), found.results(), found.semantic());
    }
    var results = new java.util.ArrayList<>(found.results());
    int max = Math.max(1, Math.min(limit, MAX_LIMIT));
    for (var source : live) {
      if (types != null && !types.isEmpty() && !types.contains(source.type())) continue;
      try {
        results.addAll(source.find(viewers.get(0).id(), query.strip(), Math.min(10, max)));
      } catch (RuntimeException e) {
        log.warn("A live search source failed: {}", e.toString());
      }
    }
    return new SearchResults(found.query(), results, found.semantic());
  }

  /**
   * What the viewers may read that bears on a question, with the matching text, for an assistant to
   * answer from. Same permission filter as {@link #search}: text a viewer can't open is never read
   * here, so it can never reach a prompt. Any meaningful word of the question may match.
   */
  public List<Passage> passages(List<Principal> viewers, String question, int limit) {
    var found = find(viewers, question, null, limit, true, 90);
    return found.results().stream()
        .map(r -> new Passage(r, found.excerpts().getOrDefault(r.id(), "")))
        .toList();
  }

  private Found find(List<Principal> viewers, String query, @Nullable Collection<String> types, int limit, boolean question,
      int excerptWords) {
    if (viewers.isEmpty()) throw new IllegalArgumentException("Search needs at least one viewer");
    String text = query == null ? "" : query.strip();
    String tsquery = question ? QueryText.tsqueryAny(text) : QueryText.tsquery(text);
    if (tsquery.isEmpty()) return new Found(text, List.of(), false, Map.of());
    int max = Math.max(1, Math.min(limit, MAX_LIMIT));
    // No types asked for means every type, including ones added later; unknown types are ignored.
    Set<String> wanted = types == null || types.isEmpty() ? null
        : types.stream().filter(TYPES::contains).collect(Collectors.toSet());
    if (wanted != null && wanted.isEmpty()) return new Found(text, List.of(), false, Map.of());
    String byType = wanted == null ? "" : " and d.source_type in (:types)";

    // Embed the question before opening a transaction: it may call an outside model.
    TextEmbedder model = embedder.getIfAvailable();
    float[] vector = null;
    if (model != null) {
      try {
        vector = model.embedQuery(text);
      } catch (RuntimeException e) {
        log.warn("Query embedding failed, using full-text only: {}", e.getMessage());
      }
    }
    float[] queryVector = vector;

    return readOnly.execute(status -> {
      var params = new HashMap<String, Object>();
      params.put("q", tsquery);
      params.put("raw", String.join(" ", QueryText.words(text)));
      params.put("prefix", String.join(" ", QueryText.words(text)) + "%");
      if (wanted != null) params.put("types", wanted);
      String visible = visibility(viewers, params);
      List<UUID> fullText = jdbc.sql("""
              select d.id from search_documents d, to_tsquery('simple', :q) q
              where d.document @@ q%s and %s
              order by ts_rank_cd(d.document, q)
                       + case when lower(d.title) = :raw then 1 when lower(d.title) like :prefix then 0.5 else 0 end desc,
                       lower(d.title)
              limit 50""".formatted(byType, visible))
          .params(params).query(UUID.class).list();

      List<UUID> ids = fullText;
      boolean semantic = false;
      if (queryVector != null) {
        params.put("model", model.model());
        params.put("vector", vectorLiteral(queryVector));
        params.put("maxDistance", MAX_DISTANCE);
        List<UUID> nearest = jdbc.sql("""
                select d.id from search_embeddings e join search_documents d on d.id = e.document_id
                where e.model = :model and e.content_hash = d.content_hash%s and %s
                  and (e.embedding <=> cast(:vector as vector)) < :maxDistance
                order by e.embedding <=> cast(:vector as vector)
                limit 50""".formatted(byType, visible))
            .params(params).query(UUID.class).list();
        ids = RankFusion.fuse(MAX_LIMIT, fullText, nearest);
        semantic = true;
      }
      ids = ids.subList(0, Math.min(max, ids.size()));
      var results = load(ids);
      return new Found(text, results, semantic, excerptWords > 0 ? excerpts(results, tsquery, excerptWords) : Map.of());
    });
  }

  /**
   * SQL that is true when every viewer may see document d: through a workspace permission they all
   * hold (for documents open to it), or through a resource grant each one has (directly or via a
   * team).
   */
  private String visibility(List<Principal> viewers, Map<String, Object> params) {
    Set<String> shared = null;
    var grants = new ArrayList<String>();
    for (int i = 0; i < viewers.size(); i++) {
      Principal viewer = viewers.get(i);
      Set<String> held = new HashSet<>(permissions.tenantPermissions(viewer));
      if (shared == null) shared = held;
      else shared.retainAll(held);
      String p = "v" + i;
      params.put(p, viewer.id());
      String subject = viewer.type() == Principal.Type.AGENT
          ? "g.subject_type = 'agent' and g.subject_id = :" + p
          : "(g.subject_type = 'membership' and g.subject_id = :" + p + ")"
            + " or (g.subject_type = 'team' and g.subject_id in"
            + " (select tm.team_id from team_members tm where tm.membership_id = :" + p + "))";
      // A grant on the record itself opens it; a task is also opened by a grant on its project.
      grants.add("exists (select 1 from resource_grants g where ((g.resource_type = d.source_type"
          + " and g.resource_id = d.source_id) or (d.source_type = 'task' and g.resource_type = 'project'"
          + " and g.resource_id = (select t.project_id from tasks t where t.id = d.source_id)))"
          + " and (" + subject + "))");
    }
    String byPermission = "false";
    if (shared != null && !shared.isEmpty()) {
      params.put("perms", shared);
      byPermission = "(d.access = 'permission' and d.required_permission in (:perms))";
    }
    // A grant opens a document whatever its access mode (a guest given one workspace page).
    return "(" + byPermission + " or (" + String.join(" and ", grants) + "))";
  }

  private List<SearchResult> load(List<UUID> ids) {
    if (ids.isEmpty()) return List.of();
    Map<UUID, SearchResult> byId = jdbc.sql("""
            select id, source_id, source_type, title, subtitle, link from search_documents where id in (:ids)""")
        .param("ids", ids)
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), new SearchResult(rs.getObject(2, UUID.class),
            rs.getString(3), rs.getString(4), blankToNull(rs.getString(5)), rs.getString(6))))
        .list().stream().collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    return ids.stream().map(byId::get).filter(java.util.Objects::nonNull).toList();
  }

  /** The best-matching stretch of each result's text, by source id. Falls back to the start of the text. */
  private Map<UUID, String> excerpts(List<SearchResult> results, String tsquery, int words) {
    if (results.isEmpty()) return Map.of();
    String options = "MaxFragments=2, MaxWords=" + words + ", MinWords=" + Math.max(10, words / 3) + ", FragmentDelimiter=\" … \", StartSel=\"\", StopSel=\"\"";
    // A short text is given whole; only a long one is cut down to the stretches that match.
    return jdbc.sql("select source_id, case when length(body) <= :whole then body "
            + "else ts_headline('simple', body, to_tsquery('simple', :q), :options) end from search_documents "
            + "where source_id in (:ids)")
        .param("whole", WHOLE_TEXT_CHARS).param("q", tsquery).param("options", options).param("ids", results.stream().map(SearchResult::id).toList())
        .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2) == null ? "" : rs.getString(2).strip()))
        .list().stream().collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue, (a, b) -> a));
  }

  static String vectorLiteral(float[] v) {
    var sb = new StringBuilder("[");
    for (int i = 0; i < v.length; i++) {
      if (i > 0) sb.append(',');
      sb.append(v[i]);
    }
    return sb.append(']').toString();
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s;
  }
}
