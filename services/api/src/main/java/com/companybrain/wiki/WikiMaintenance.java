package com.companybrain.wiki;

import com.companybrain.access.PermissionEvaluator;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeping the wiki true (ADR 0030): which pages have gone stale, which look like copies of each
 * other, who has reviewed what, and a gentle prompt to the page's creator. Plain rules and word
 * matching, no model, so nothing here reaches an AI. Every list is limited to pages the signed-in
 * person can open, and only editors can mark a page reviewed.
 */
@Service
@Transactional
public class WikiMaintenance {
  public static final int DEFAULT_REVIEW_DAYS = 180;
  static final int MAX_PAGES_COMPARED = 300;
  static final int MIN_TEXT = 80;

  /** A page that has not been edited or reviewed within its review period. */
  public record StalePage(UUID id, String title, OffsetDateTime lastTouched, int daysSince, int reviewEveryDays, @Nullable String lastReviewedBy,
      String creatorName, boolean canReview) {}

  /** Two pages whose text overlaps a lot. */
  public record DuplicatePair(UUID firstId, String firstTitle, UUID secondId, String secondTitle, double similarity, String reason) {}

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final AuditLog audit;
  private final Notifications notifications;

  WikiMaintenance(JdbcClient jdbc, WikiAccess access, AuditLog audit, Notifications notifications) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.notifications = notifications;
  }

  private UUID member() {
    UUID me = CurrentUser.require().membershipId();
    if (!access.isMember(me)) throw ApiException.forbidden("Knowledge maintenance is for workspace members.");
    return me;
  }

  private record Row(UUID id, String title, OffsetDateTime touched, int every, @Nullable String reviewer, String creator, UUID creatorId) {}

  private List<Row> staleRows(int defaultDays, boolean onlyUnprompted) {
    return jdbc.sql("""
            select * from (
              select p.id, p.title, greatest(p.updated_at, coalesce(r.reviewed_at, p.updated_at)) as touched,
                     coalesce(r.review_every_days, :days) as every, ru.name as reviewer, cu.name as creator, p.created_by, r.prompted_at
              from wiki_pages p
              left join wiki_reviews r on r.page_id = p.id
              left join memberships rm on rm.id = r.reviewed_by left join users ru on ru.id = rm.user_id
              join memberships cm on cm.id = p.created_by join users cu on cu.id = cm.user_id
              where p.archived_at is null and not p.draft and length(p.content_text) >= :min) t
            where touched < now() - make_interval(days => every) and (not :unprompted or prompted_at is null or prompted_at < touched)
            order by touched limit 500""").param("days", defaultDays).param("min", MIN_TEXT).param("unprompted", onlyUnprompted)
        .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, OffsetDateTime.class), rs.getInt(4), rs.getString(5), rs.getString(6),
            rs.getObject(7, UUID.class))).list();
  }

  /** Pages the signed-in person can open that are overdue for review, oldest first. */
  @Transactional(readOnly = true)
  public List<StalePage> stale(@Nullable Integer days) {
    UUID me = member();
    int limit = days == null ? DEFAULT_REVIEW_DAYS : Math.max(7, Math.min(days, 1825));
    var out = new ArrayList<StalePage>();
    for (var r : staleRows(limit, false)) {
      var level = access.of(r.id(), me);
      if (level.isEmpty() || level.get().archived()) continue;
      boolean edit = PermissionEvaluator.rank(level.get().relation()) >= PermissionEvaluator.rank(WikiAccess.EDITOR);
      int since = (int) java.time.Duration.between(r.touched(), OffsetDateTime.now()).toDays();
      out.add(new StalePage(r.id(), r.title().isBlank() ? "Untitled" : r.title(), r.touched(), since, r.every(), r.reviewer(), r.creator(), edit));
      if (out.size() >= 100) break;
    }
    return out;
  }

  /** Says a person has read the page and it is still right. Restarts its review clock; optionally changes how often it should be reviewed. */
  public void review(UUID pageId, @Nullable Integer everyDays) {
    UUID me = member();
    access.require(pageId, me, WikiAccess.EDITOR, false);
    if (everyDays != null && (everyDays < 7 || everyDays > 1825)) throw ApiException.badRequest("bad_period", "Review every 7 to 1825 days.");
    jdbc.sql("""
         insert into wiki_reviews (tenant_id, page_id, reviewed_by, reviewed_at, review_every_days) values (?, ?, ?, now(), ?)
         on conflict (tenant_id, page_id) do update set reviewed_by = excluded.reviewed_by, reviewed_at = now(),
           review_every_days = coalesce(excluded.review_every_days, wiki_reviews.review_every_days)""")
        .params(TenantContext.require(), pageId, me, everyDays).update();
    audit.record("wiki.page_reviewed", "wiki_page", pageId, Map.of());
  }

  /** Pairs of pages the signed-in person can open whose text overlaps by at least the threshold (0.3 to 1). */
  @Transactional(readOnly = true)
  public List<DuplicatePair> duplicates(@Nullable Double threshold) {
    UUID me = member();
    double min = threshold == null ? 0.6 : Math.max(0.3, Math.min(threshold, 1.0));
    record Page(UUID id, String title, Set<String> shingles) {}
    var pages = new ArrayList<Page>();
    var rows = jdbc.sql("select id, title, content_text from wiki_pages where archived_at is null and not draft and length(content_text) >= ? order by updated_at desc limit ?")
        .params(MIN_TEXT, MAX_PAGES_COMPARED * 2).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3)}).list();
    for (var r : rows) {
      if (pages.size() >= MAX_PAGES_COMPARED) break;
      var level = access.of((UUID) r[0], me);
      if (level.isEmpty() || level.get().archived()) continue;
      pages.add(new Page((UUID) r[0], (String) r[1], shingles((String) r[2])));
    }
    var pairs = new ArrayList<DuplicatePair>();
    for (int i = 0; i < pages.size(); i++) {
      for (int j = i + 1; j < pages.size(); j++) {
        var a = pages.get(i);
        var b = pages.get(j);
        double sim = jaccard(a.shingles(), b.shingles());
        boolean sameTitle = !a.title().isBlank() && a.title().strip().equalsIgnoreCase(b.title().strip());
        if (sim >= min || (sameTitle && sim >= 0.3)) {
          pairs.add(new DuplicatePair(a.id(), label(a.title()), b.id(), label(b.title()), Math.round(sim * 100) / 100.0,
              sameTitle ? "Same title and overlapping text" : "Much of the text is the same"));
        }
      }
    }
    pairs.sort(Comparator.comparingDouble(DuplicatePair::similarity).reversed());
    return pairs.size() > 30 ? pairs.subList(0, 30) : pairs;
  }

  /** Tells each stale page's creator once per stale spell, if they can still open it. Run once a day per workspace. Returns how many prompts were sent. */
  public int promptStale() {
    int sent = 0;
    for (var r : staleRows(DEFAULT_REVIEW_DAYS, true)) {
      if (access.of(r.id(), r.creatorId()).isEmpty()) continue;
      jdbc.sql("""
           insert into wiki_reviews (tenant_id, page_id, prompted_at) values (?, ?, now())
           on conflict (tenant_id, page_id) do update set prompted_at = now()""").params(TenantContext.require(), r.id()).update();
      notifications.notify(r.creatorId(), NotificationType.KNOWLEDGE_REVIEW, "Is this page still right? " + label(r.title()), "Nobody has edited or reviewed it for a while.",
          "/knowledge/maintenance", null);
      sent++;
    }
    return sent;
  }

  private static String label(String title) {
    return title == null || title.isBlank() ? "Untitled" : title;
  }

  static Set<String> shingles(String text) {
    String[] w = text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+");
    var out = new HashSet<String>();
    for (int i = 0; i + 2 < w.length; i++) out.add(w[i] + " " + w[i + 1] + " " + w[i + 2]);
    return out;
  }

  static double jaccard(Set<String> a, Set<String> b) {
    if (a.isEmpty() || b.isEmpty()) return 0;
    int common = 0;
    for (String s : a) if (b.contains(s)) common++;
    return (double) common / (a.size() + b.size() - common);
  }
}
