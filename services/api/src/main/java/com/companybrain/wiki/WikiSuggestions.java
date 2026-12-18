package com.companybrain.wiki;

import com.companybrain.audit.AuditLog;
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

/**
 * Suggested edits: someone who can comment proposes replacement text for a quote; an editor accepts
 * or rejects it. Suggesting changes nothing on the page, so it works on a locked page too. The
 * server only records the decision: the browser applies an accepted change through the editor, the
 * same way typing goes in, so live editing, permissions and locks still apply.
 */
@Service
@Transactional
public class WikiSuggestions {
  static final int MAX_ORIGINAL = 2_000;
  static final int MAX_PROPOSED = 4_000;
  static final int MAX_NOTE = 500;

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final WikiExtras extras;
  private final Outbox outbox;
  private final AuditLog audit;
  private final Notifications notifications;

  WikiSuggestions(JdbcClient jdbc, WikiAccess access, WikiExtras extras, Outbox outbox, AuditLog audit, Notifications notifications) {
    this.jdbc = jdbc;
    this.access = access;
    this.extras = extras;
    this.outbox = outbox;
    this.audit = audit;
    this.notifications = notifications;
  }

  public record WikiSuggestion(
      UUID id,
      UUID authorId,
      String authorName,
      String original,
      String proposed,
      @Nullable String note,
      String status,
      @Nullable String decidedBy,
      Instant createdAt) {}

  @Transactional(readOnly = true)
  public List<WikiSuggestion> list(UUID pageId) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    return jdbc.sql("""
            select s.id, s.author_id, au.name, s.original, s.proposed, s.note, s.status, du.name, s.created_at
            from wiki_suggestions s
            join memberships am on am.id = s.author_id join users au on au.id = am.user_id
            left join memberships dm on dm.id = s.decided_by left join users du on du.id = dm.user_id
            where s.page_id = ? order by s.created_at""")
        .param(pageId)
        .query((rs, n) -> new WikiSuggestion(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8), rs.getObject(9, OffsetDateTime.class).toInstant()))
        .list();
  }

  public WikiSuggestion add(UUID pageId, String original, String proposed, @Nullable String note) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.COMMENTER, false);
    String was = original == null ? "" : original.strip();
    String now = proposed == null ? "" : proposed.strip();
    String why = note == null || note.isBlank() ? null : note.strip();
    if (was.isEmpty() || was.length() > MAX_ORIGINAL) {
      throw ApiException.badRequest("bad_suggestion", "Select between 1 and " + MAX_ORIGINAL + " characters to suggest a change to.");
    }
    if (now.length() > MAX_PROPOSED) throw ApiException.badRequest("bad_suggestion", "Keep the suggestion under " + MAX_PROPOSED + " characters.");
    if (now.equals(was)) throw ApiException.badRequest("bad_suggestion", "That is the same as the current text.");
    if (why != null && why.length() > MAX_NOTE) why = why.substring(0, MAX_NOTE);

    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into wiki_suggestions (id, tenant_id, page_id, author_id, original, proposed, note)
            values (?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), pageId, me.membershipId(), was, now, why).update();

    var recipients = new LinkedHashSet<UUID>(jdbc.sql("""
            select subject_id from resource_grants
            where resource_type = 'page' and resource_id = ? and subject_type = 'membership' and relation = 'owner'""")
        .param(pageId).query(UUID.class).list());
    recipients.addAll(extras.followers(pageId));
    recipients.removeAll(extras.muted(pageId, recipients));
    recipients.removeIf(r -> access.of(pageId, r).isEmpty());
    notifications.notify(recipients, NotificationType.WIKI_COMMENT, me.name() + " suggested an edit to “" + title(pageId) + "”",
        now.length() > 140 ? now.substring(0, 140) + "…" : now, "/knowledge/wiki/" + pageId, me.membershipId());
    outbox.publish("wiki.suggestions_changed", Map.of("pageId", pageId));
    return list(pageId).stream().filter(s -> s.id().equals(id)).findFirst().orElseThrow();
  }

  /** An editor accepts or rejects an open suggestion. Accepting also needs the page unlocked. */
  public void decide(UUID suggestionId, boolean accept) {
    var me = CurrentUser.require();
    record Row(UUID pageId, UUID author, String status) {}
    var s = jdbc.sql("select page_id, author_id, status from wiki_suggestions where id = ?").param(suggestionId)
        .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3))).optional()
        .orElseThrow(() -> ApiException.notFound("That suggestion doesn't exist."));
    access.require(s.pageId(), me.membershipId(), WikiAccess.EDITOR, false);
    if (accept) extras.requireUnlocked(s.pageId());
    if (!"open".equals(s.status())) throw ApiException.conflict("already_decided", "Someone has already decided this suggestion.");
    jdbc.sql("update wiki_suggestions set status = ?, decided_by = ?, decided_at = now() where id = ?")
        .params(accept ? "accepted" : "rejected", me.membershipId(), suggestionId).update();
    audit.record(accept ? "wiki.suggestion_accepted" : "wiki.suggestion_rejected", "page", s.pageId(), Map.of("suggestionId", suggestionId));
    if (!s.author().equals(me.membershipId()) && access.of(s.pageId(), s.author()).isPresent()) {
      notifications.notify(List.of(s.author()), NotificationType.WIKI_COMMENT,
          me.name() + (accept ? " accepted" : " declined") + " your suggestion on “" + title(s.pageId()) + "”", "",
          "/knowledge/wiki/" + s.pageId(), me.membershipId());
    }
    outbox.publish("wiki.suggestions_changed", Map.of("pageId", s.pageId()));
  }

  /** The author may take back their own suggestion while it is open. */
  public void withdraw(UUID suggestionId) {
    var me = CurrentUser.require();
    UUID pageId = jdbc.sql("select page_id from wiki_suggestions where id = ? and author_id = ? and status = 'open'")
        .params(suggestionId, me.membershipId()).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That suggestion doesn't exist."));
    jdbc.sql("delete from wiki_suggestions where id = ?").param(suggestionId).update();
    outbox.publish("wiki.suggestions_changed", Map.of("pageId", pageId));
  }

  private String title(UUID pageId) {
    return WikiSharing.display(jdbc.sql("select title from wiki_pages where id = ?").param(pageId).query(String.class).single());
  }
}
