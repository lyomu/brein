package com.companybrain.wiki;

import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * What a page's blocks mean beyond their text (ADR 0046). Each snapshot's readable content is read for
 * mentions of people (told once, and only when they can open the page) and dates with a reminder (kept
 * in step with the page, sent by {@link WikiReminderWorker}). A synced block is read from its source
 * page for anyone who can open that page.
 */
@Service
@Transactional
class WikiBlocks {
  static final int MAX_MENTIONS = 50;
  static final int MAX_REMINDERS = 50;
  private static final Pattern NODE_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final Notifications notifications;
  private final JsonMapper json;

  WikiBlocks(JdbcClient jdbc, WikiAccess access, Notifications notifications, JsonMapper json) {
    this.jdbc = jdbc;
    this.access = access;
    this.notifications = notifications;
    this.json = json;
  }

  /** A person mentioned in the page, with the block they are in (for the link). */
  record Mention(UUID membershipId, String blockId) {}

  /** A date in the page with "Remind me" on: who set it, when, and what the line says. */
  record Reminder(String nodeId, UUID membershipId, Instant remindAt, String label) {}

  record Found(List<Mention> mentions, List<Reminder> reminders) {}

  /** Walks the page's content for mentions and reminders. Anything malformed is skipped. */
  static Found read(JsonNode doc) {
    var mentions = new LinkedHashMap<UUID, Mention>();
    var reminders = new LinkedHashMap<String, Reminder>();
    walk(doc, "", "", mentions, reminders);
    return new Found(List.copyOf(mentions.values()), List.copyOf(reminders.values()));
  }

  private static void walk(JsonNode node, String blockId, String blockText, Map<UUID, Mention> mentions,
      Map<String, Reminder> reminders) {
    if (node == null || !node.isObject()) return;
    String type = node.path("type").asString("");
    JsonNode attrs = node.path("attrs");
    String ownId = attrs.path("blockId").asString("");
    if (!ownId.isEmpty() && NODE_ID.matcher(ownId).matches()) {
      blockId = ownId;
      blockText = text(node);
    }
    if ("mention".equals(type) && mentions.size() < MAX_MENTIONS) {
      UUID id = uuid(attrs.path("id").asString(""));
      if (id != null) mentions.putIfAbsent(id, new Mention(id, blockId));
    }
    if ("dateChip".equals(type) && attrs.path("reminder").asBoolean(false) && reminders.size() < MAX_REMINDERS) {
      String nodeId = attrs.path("nodeId").asString("");
      UUID who = uuid(attrs.path("remindWho").asString(""));
      Instant at = instant(attrs.path("remindAt").asString(""));
      if (NODE_ID.matcher(nodeId).matches() && who != null && at != null) {
        String label = blockText.isBlank() ? "A reminder on this page" : blockText;
        reminders.putIfAbsent(nodeId, new Reminder(nodeId, who, at, label.length() > 200 ? label.substring(0, 199) + "…" : label));
      }
    }
    JsonNode content = node.path("content");
    if (content.isArray()) {
      for (JsonNode child : content) walk(child, blockId, blockText, mentions, reminders);
    }
  }

  /** The plain text of a block, for a reminder's label. */
  private static String text(JsonNode node) {
    var out = new StringBuilder();
    collect(node, out);
    return out.toString().replaceAll("\\s+", " ").strip();
  }

  private static void collect(JsonNode node, StringBuilder out) {
    if (out.length() > 400 || node == null) return;
    String type = node.path("type").asString("");
    if ("text".equals(type)) out.append(node.path("text").asString(""));
    else if ("mention".equals(type)) out.append('@').append(node.path("attrs").path("label").asString(""));
    JsonNode content = node.path("content");
    if (content.isArray()) {
      for (JsonNode child : content) collect(child, out);
      if (!"paragraph".equals(type)) out.append(' ');
    }
  }

  private static @Nullable UUID uuid(String s) {
    try {
      return s.isEmpty() ? null : UUID.fromString(s);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  private static @Nullable Instant instant(String s) {
    try {
      return s.isEmpty() ? null : OffsetDateTime.parse(s).toInstant();
    } catch (DateTimeParseException e) {
      try {
        return Instant.parse(s);
      } catch (DateTimeParseException e2) {
        return null;
      }
    }
  }

  /**
   * Called inside the snapshot's transaction. Newly mentioned people who can open the page are told;
   * reminders follow the page. A new reminder may only be for the person saving (you remind yourself).
   */
  void sync(UUID pageId, JsonNode content, SessionUser me) {
    var found = read(content);
    UUID tenant = TenantContext.require();
    String title = WikiSharing.display(jdbc.sql("select title from wiki_pages where id = ?").param(pageId).query(String.class).single());

    // mentions: forget people no longer mentioned, so mentioning them again tells them again
    var ids = found.mentions().stream().map(Mention::membershipId).toList();
    if (ids.isEmpty()) {
      jdbc.sql("delete from wiki_mentions where page_id = ?").param(pageId).update();
    } else {
      jdbc.sql("delete from wiki_mentions where page_id = ? and membership_id <> all(?)").params(pageId, ids.toArray(UUID[]::new)).update();
    }
    for (var m : found.mentions()) {
      if (m.membershipId().equals(me.membershipId())) continue;
      if (access.of(pageId, m.membershipId()).isEmpty()) continue;
      int added = jdbc.sql("""
              insert into wiki_mentions (tenant_id, page_id, membership_id, block_id)
              select ?, ?, ?, ? where exists (select 1 from memberships where id = ? and status = 'active')
              on conflict do nothing""")
          .params(tenant, pageId, m.membershipId(), m.blockId(), m.membershipId()).update();
      if (added == 1) {
        String link = "/knowledge/wiki/" + pageId + (m.blockId().isEmpty() ? "" : "#block-" + m.blockId());
        notifications.notify(List.of(m.membershipId()), NotificationType.WIKI_MENTION,
            me.name() + " mentioned you in “" + title + "”", null, link, me.membershipId());
      }
    }

    // reminders: the page is the source of truth
    var keep = new HashSet<String>();
    var existing = new LinkedHashMap<String, UUID>();
    jdbc.sql("select node_id, membership_id from wiki_reminders where page_id = ?").param(pageId)
        .query((rs, n) -> existing.put(rs.getString(1), rs.getObject(2, UUID.class))).list();
    for (var r : found.reminders()) {
      UUID owner = existing.get(r.nodeId());
      if (owner == null && !r.membershipId().equals(me.membershipId())) continue; // can't set reminders for others
      if (owner != null && !owner.equals(r.membershipId())) continue;
      keep.add(r.nodeId());
      jdbc.sql("""
              insert into wiki_reminders (id, tenant_id, page_id, node_id, membership_id, remind_at, label)
              values (?, ?, ?, ?, ?, ?, ?)
              on conflict (tenant_id, page_id, node_id) do update
                set remind_at = excluded.remind_at, label = excluded.label,
                    sent_at = case when wiki_reminders.remind_at = excluded.remind_at then wiki_reminders.sent_at end""")
          .params(UUID.randomUUID(), tenant, pageId, r.nodeId(), r.membershipId(),
              OffsetDateTime.ofInstant(r.remindAt(), java.time.ZoneId.of("UTC")), r.label())
          .update();
    }
    for (String nodeId : existing.keySet()) {
      if (!keep.contains(nodeId)) jdbc.sql("delete from wiki_reminders where page_id = ? and node_id = ?").params(pageId, nodeId).update();
    }
  }

  record DueReminder(UUID id, UUID pageId, UUID membershipId, String label) {}

  /** Sends the reminders now due in the current workspace, each once. Returns how many were sent. */
  int sendDue() {
    var due = jdbc.sql("""
            select id, page_id, membership_id, label from wiki_reminders
            where sent_at is null and remind_at <= now() order by remind_at limit 200 for update skip locked""")
        .query((rs, n) -> new DueReminder(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4)))
        .list();
    int sent = 0;
    for (var r : due) {
      jdbc.sql("update wiki_reminders set sent_at = now() where id = ?").param(r.id()).update();
      if (access.of(r.pageId(), r.membershipId()).isEmpty()) continue;
      String title = WikiSharing.display(jdbc.sql("select title from wiki_pages where id = ?").param(r.pageId()).query(String.class).single());
      notifications.notify(List.of(r.membershipId()), NotificationType.WIKI_REMINDER, "Reminder: " + r.label(),
          "In “" + title + "”", "/knowledge/wiki/" + r.pageId(), null);
      sent++;
    }
    return sent;
  }

  /** A synced block as its source page holds it now (the last saved snapshot). */
  public record WikiBlock(UUID pageId, String pageTitle, String blockId, String content, boolean canEdit) {}

  @Transactional(readOnly = true)
  public WikiBlock block(UUID pageId, String blockId) {
    var me = CurrentUser.require();
    if (!NODE_ID.matcher(blockId).matches()) throw ApiException.notFound("That block doesn't exist.");
    access.require(pageId, me.membershipId(), WikiAccess.VIEWER, false);
    record Row(String title, @Nullable String content) {}
    var row = jdbc.sql("select title, content::text from wiki_pages where id = ?").param(pageId)
        .query((rs, n) -> new Row(rs.getString(1), rs.getString(2))).optional()
        .orElseThrow(() -> ApiException.notFound("That page doesn't exist."));
    JsonNode found = null;
    if (row.content() != null) {
      try {
        found = find(json.readTree(row.content()), blockId);
      } catch (JacksonException e) {
        found = null;
      }
    }
    if (found == null) throw ApiException.notFound("That synced block was removed from its page.");
    boolean canEdit = access.of(pageId, me.membershipId())
        .map(a -> !a.archived() && com.companybrain.access.PermissionEvaluator.rank(a.relation())
            >= com.companybrain.access.PermissionEvaluator.rank(WikiAccess.EDITOR))
        .orElse(false);
    return new WikiBlock(pageId, WikiSharing.display(row.title()), blockId, found.toString(), canEdit);
  }

  private static @Nullable JsonNode find(JsonNode node, String blockId) {
    if (node == null || !node.isObject()) return null;
    if (blockId.equals(node.path("attrs").path("blockId").asString(""))) return node;
    JsonNode content = node.path("content");
    if (content.isArray()) {
      for (JsonNode child : content) {
        JsonNode hit = find(child, blockId);
        if (hit != null) return hit;
      }
    }
    return null;
  }

  /** Whether someone could open the page, so an editor who mentions them can offer to share it. */
  public record WikiAccessCheck(UUID membershipId, boolean canOpen) {}

  @Transactional(readOnly = true)
  public List<WikiAccessCheck> accessCheck(UUID pageId, List<UUID> membershipIds) {
    var me = CurrentUser.require();
    access.require(pageId, me.membershipId(), WikiAccess.EDITOR, false);
    var out = new ArrayList<WikiAccessCheck>();
    for (UUID id : new HashSet<>(membershipIds.size() > 50 ? membershipIds.subList(0, 50) : membershipIds)) {
      out.add(new WikiAccessCheck(id, access.of(pageId, id).isPresent()));
    }
    return out;
  }
}
