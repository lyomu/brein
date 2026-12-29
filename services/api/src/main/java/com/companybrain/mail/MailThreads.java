package com.companybrain.mail;

import com.companybrain.audit.AuditLog;
import com.companybrain.business.CrmLookup;
import com.companybrain.business.ResponseTargets;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.wiki.WikiLookup;
import com.companybrain.work.Tasks;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Working a conversation together (ADR 0037): who it is assigned to, its status, internal notes
 * that are never sent, who else is looking at or answering it, and links to tasks, wiki pages and
 * CRM contacts. Everything starts by checking the person may open the conversation's mailbox.
 */
@Service
@Transactional
public class MailThreads {
  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final AuditLog audit;
  private final Notifications notifications;
  private final Tasks tasks;
  private final WikiLookup wiki;
  private final CrmLookup crm;
  private final ResponseTargets targets;
  private final StringRedisTemplate redis;

  MailThreads(JdbcClient jdbc, Mailboxes mailboxes, AuditLog audit, Notifications notifications, Tasks tasks, WikiLookup wiki, CrmLookup crm,
      StringRedisTemplate redis, ResponseTargets targets) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.audit = audit;
    this.notifications = notifications;
    this.tasks = tasks;
    this.wiki = wiki;
    this.crm = crm;
    this.redis = redis;
    this.targets = targets;
  }

  public record Note(UUID id, UUID authorId, String authorName, String body, OffsetDateTime createdAt) {}

  public record LinkView(UUID id, @Schema(allowableValues = {"contact", "deal", "task", "ticket", "page", "customer"}) String type, UUID entityId, @Nullable String label,
      @Schema(allowableValues = {"auto", "manual"}) String source, boolean visible) {}

  public record Presence(UUID membershipId, String name, @Schema(allowableValues = {"viewing", "replying"}) String mode) {}

  private UUID me() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Mail is for workspace members.");
    return me.membershipId();
  }

  private record Box(UUID id, String kind, String address, String subject) {}

  private Box box(UUID threadId) {
    var b = jdbc.sql("select t.mailbox_id, m.kind, m.address, t.subject from mail_threads t join mailboxes m on m.id = t.mailbox_id where t.id = :id").param("id", threadId)
        .query((rs, n) -> new Box(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4))).optional()
        .orElseThrow(() -> ApiException.notFound("That conversation doesn't exist."));
    if (!mailboxes.canOpen(b.id(), me())) throw ApiException.notFound("That conversation doesn't exist.");
    return b;
  }

  private String nameOf(UUID membership) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = :id").param("id", membership).query(String.class).optional().orElse("Someone");
  }

  // ---- Assignment and status (shared inboxes) -------------------------------------------------

  public void assign(UUID threadId, @Nullable UUID assignee) {
    UUID me = me();
    var b = box(threadId);
    if (!"shared".equals(b.kind())) throw ApiException.badRequest("not_shared", "Only conversations in a shared inbox are assigned.");
    if (assignee != null && !mailboxes.canOpen(b.id(), assignee) && !mailboxes.manager(assignee))
      throw ApiException.badRequest("not_a_member", "That person doesn't use this inbox.");
    jdbc.sql("update mail_threads set assignee_id = :a where id = :id").param("a", assignee).param("id", threadId).update();
    audit.record("mail.assigned", "mail_thread", threadId, Map.of("assignee", assignee == null ? "" : assignee.toString()));
    if (assignee != null && !assignee.equals(me))
      notifications.notify(assignee, NotificationType.MAIL_ASSIGNED, nameOf(me) + " assigned you a conversation", b.subject(), "/mail?thread=" + threadId, me);
  }

  public void setStatus(UUID threadId, String status) {
    box(threadId);
    if (!List.of("open", "waiting", "closed").contains(status)) throw ApiException.badRequest("invalid_status", "A conversation is open, waiting or closed.");
    String from = jdbc.sql("select status from mail_threads where id = :id").param("id", threadId).query(String.class).single();
    if ("waiting".equals(from) && !"waiting".equals(status)) resumeClock(threadId);
    jdbc.sql("update mail_threads set status = :s, waiting_since = case when :s = 'waiting' then coalesce(waiting_since, now()) else waiting_since end where id = :id")
        .param("s", status).param("id", threadId).update();
    audit.record("mail.status", "mail_thread", threadId, Map.of("status", status));
  }

  // ---- Client reply clock (ADR 0055) ---------------------------------------------------------

  /**
   * A new client message in a shared inbox starts the reply clock, once per conversation, when a linked
   * client has response targets that apply. Our own reply stops it. Waiting for the client pauses it.
   */
  void clock(UUID threadId, UUID mailboxId, Instant at, boolean out) {
    if (out) {
      jdbc.sql("update mail_threads set first_responded_at = coalesce(first_responded_at, :at) where id = :t and first_response_due_at is not null")
          .param("at", OffsetDateTime.ofInstant(at, ZoneOffset.UTC)).param("t", threadId).update();
      return;
    }
    boolean shared = jdbc.sql("select kind = 'shared' from mailboxes where id = :b").param("b", mailboxId).query(Boolean.class).optional().orElse(false);
    if (!shared) return;
    boolean started = jdbc.sql("select first_response_due_at is not null or first_responded_at is not null from mail_threads where id = :t")
        .param("t", threadId).query(Boolean.class).single();
    if (started) return;
    var customers = jdbc.sql("select entity_id from mail_entity_links where thread_id = :t and entity_type = 'customer'").param("t", threadId).query(UUID.class).list();
    customers.stream().map(c -> targets.firstResponseDue(c, at)).flatMap(Optional::stream).min(Comparator.comparing(ResponseTargets.Due::at))
        .ifPresent(due -> jdbc.sql("update mail_threads set customer_id = :c, first_response_due_at = :d where id = :t")
            .param("c", due.customerId()).param("d", OffsetDateTime.ofInstant(due.at(), ZoneOffset.UTC)).param("t", threadId).update());
  }

  /** Leaving "waiting" adds the time spent waiting to the reply time, so waiting for the client never counts against it. */
  void resumeClock(UUID threadId) {
    jdbc.sql("""
        update mail_threads set first_response_due_at = case when first_responded_at is null and first_response_due_at is not null
                 then first_response_due_at + (now() - waiting_since) else first_response_due_at end, waiting_since = null
        where id = :t and waiting_since is not null""").param("t", threadId).update();
  }

  /**
   * Warns once when four fifths of a client's reply time has passed with no reply: the person the
   * conversation is assigned to, or else the shared inbox's members.
   */
  void warnRepliesDue() {
    var due = jdbc.sql("""
        select t.id, t.mailbox_id, t.assignee_id, t.subject, b.address, t.first_response_due_at
        from mail_threads t join mailboxes b on b.id = t.mailbox_id
        where t.first_response_due_at is not null and t.first_responded_at is null and t.response_warned_at is null and t.waiting_since is null
          and t.status <> 'closed'
          and now() >= t.first_response_due_at - (t.first_response_due_at - (select min(m.sent_at) from mail_messages m where m.thread_id = t.id and m.direction = 'in')) / 5
        limit 200""").query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4),
            rs.getString(5), rs.getObject(6, OffsetDateTime.class)}).list();
    for (var r : due) {
      UUID thread = (UUID) r[0];
      var people = r[2] != null ? List.of((UUID) r[2])
          : jdbc.sql("select membership_id from mailbox_members where mailbox_id = :b").param("b", r[1]).query(UUID.class).list();
      var when = (OffsetDateTime) r[5];
      String title = when.toInstant().isBefore(Instant.now()) ? "A client reply is overdue" : "A client reply is nearly due";
      if (!people.isEmpty()) {
        notifications.notify(people, NotificationType.MAIL_REPLY_DUE, title, "\"" + (r[3] == null || r[3].toString().isBlank() ? "(no subject)" : r[3]) + "\" in "
            + r[4] + " needs a reply.", "/mail?thread=" + thread, null);
      }
      jdbc.sql("update mail_threads set response_warned_at = now() where id = :t").param("t", thread).update();
    }
  }

  // ---- Internal notes -------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Note> notes(UUID threadId) {
    box(threadId);
    return jdbc.sql("select n.id, n.author_id, u.name, n.body, n.created_at from mail_thread_notes n join memberships m on m.id = n.author_id join users u on u.id = m.user_id where n.thread_id = :t order by n.created_at")
        .param("t", threadId).query((rs, n) -> new Note(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class))).list();
  }

  /** Adds a note nobody outside the workspace will ever see. People mentioned are told, if they can open the inbox. */
  public Note addNote(UUID threadId, String body, @Nullable List<UUID> mentions) {
    UUID me = me();
    var b = box(threadId);
    if (body == null || body.isBlank() || body.length() > 5000) throw ApiException.badRequest("invalid_note", "Write a note of up to 5000 characters.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into mail_thread_notes (id, tenant_id, thread_id, author_id, body) values (:id, cb_current_tenant(), :t, :a, :b)").param("id", id).param("t", threadId).param("a", me).param("b", body.strip()).update();
    if (mentions != null) {
      for (UUID m : mentions.stream().distinct().toList()) {
        if (!m.equals(me) && mailboxes.canOpen(b.id(), m))
          notifications.notify(m, NotificationType.MAIL_ASSIGNED, nameOf(me) + " mentioned you in a note", b.subject(), "/mail?thread=" + threadId, me);
      }
    }
    return notes(threadId).stream().filter(n -> n.id().equals(id)).findFirst().orElseThrow();
  }

  // ---- Links ----------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<LinkView> links(UUID threadId) {
    UUID me = me();
    box(threadId);
    return jdbc.sql("select id, entity_type, entity_id, source from mail_entity_links where thread_id = :t order by created_at").param("t", threadId)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4)}).list().stream()
        .map(r -> view((UUID) r[0], (String) r[1], (UUID) r[2], (String) r[3], me)).toList();
  }

  /** The label shows only if the viewer may open the thing; otherwise the link is listed without a name. */
  private LinkView view(UUID id, String type, UUID entity, String source, UUID me) {
    String label = switch (type) {
      case "task" -> tasks.find(entity).map(t -> t.key() + " " + t.title()).orElse(null);
      case "page" -> wiki.openable(entity, me).map(WikiLookup.PageRef::title).orElse(null);
      case "contact" -> crm.openable(entity, me).map(l -> l.name() + (l.company().isBlank() ? "" : " (" + l.company() + ")")).orElse(null);
      case "customer" -> crm.openableCustomer(entity, me).map(CrmLookup.CustomerRef::name).orElse(null);
      default -> null;
    };
    return new LinkView(id, type, entity, label, source, label != null);
  }

  public LinkView addLink(UUID threadId, String type, UUID entityId) {
    UUID me = me();
    box(threadId);
    boolean ok = switch (type) {
      case "task" -> tasks.find(entityId).isPresent();
      case "page" -> wiki.openable(entityId, me).isPresent();
      case "contact" -> crm.openable(entityId, me).isPresent();
      case "customer" -> crm.openableCustomer(entityId, me).isPresent();
      default -> throw ApiException.badRequest("invalid_type", "Link a task, a wiki page, a CRM contact or a customer.");
    };
    if (!ok) throw ApiException.notFound("You can't open that, so it can't be linked.");
    UUID id = UUID.randomUUID();
    int n = jdbc.sql("insert into mail_entity_links (id, tenant_id, thread_id, entity_type, entity_id, source, created_by) values (:id, cb_current_tenant(), :t, :ty, :e, 'manual', :me) on conflict do nothing")
        .param("id", id).param("t", threadId).param("ty", type).param("e", entityId).param("me", me).update();
    if (n == 0) {
      // already linked (perhaps automatically): make it a person's choice so removing the auto one doesn't matter
      jdbc.sql("update mail_entity_links set source = 'manual' where thread_id = :t and entity_type = :ty and entity_id = :e").param("t", threadId).param("ty", type).param("e", entityId).update();
    }
    audit.record("mail.linked", "mail_thread", threadId, Map.of("type", type, "entityId", entityId.toString()));
    return links(threadId).stream().filter(l -> l.entityId().equals(entityId) && l.type().equals(type)).findFirst().orElseThrow();
  }

  public void removeLink(UUID linkId) {
    var thread = jdbc.sql("select thread_id from mail_entity_links where id = :id").param("id", linkId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That link doesn't exist."));
    box(thread);
    jdbc.sql("delete from mail_entity_links where id = :id").param("id", linkId).update();
    audit.record("mail.unlinked", "mail_thread", thread, Map.of());
  }

  /** One click: a task in a project the person can edit, with a link back to the conversation. */
  public LinkView toTask(UUID threadId, UUID projectId, @Nullable String title) {
    box(threadId);
    var row = jdbc.sql("select t.subject, coalesce((select l.snippet from mail_messages l where l.thread_id = t.id order by l.sent_at desc limit 1), '') from mail_threads t where t.id = :id")
        .param("id", threadId).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).single();
    String name = title == null || title.isBlank() ? row[0] : title.strip();
    if (name.isBlank()) name = "(no subject)";
    var task = tasks.create(projectId, name.length() > 300 ? name.substring(0, 300) : name, null,
        "From an email conversation: " + row[1] + "\n\nOpen the conversation: /mail?thread=" + threadId, null, null, null, null, null, null);
    audit.record("mail.to_task", "mail_thread", threadId, Map.of("taskId", task.id().toString()));
    return addLink(threadId, "task", task.id());
  }

  /** Links a conversation to the CRM lead, and the customers, of any outside person on it. Runs while mail is stored; shows nothing to anyone. */
  void autoLink(UUID threadId, String mailboxAddress, List<String> participants) {
    for (String p : participants) {
      if (p.equalsIgnoreCase(mailboxAddress)) continue;
      crm.leadByEmail(p).ifPresent(lead -> jdbc.sql("insert into mail_entity_links (id, tenant_id, thread_id, entity_type, entity_id, source) values (:id, cb_current_tenant(), :t, 'contact', :e, 'auto') on conflict do nothing")
          .param("id", UUID.randomUUID()).param("t", threadId).param("e", lead.id()).update());
      for (var customer : crm.customersByContactEmail(p)) {
        jdbc.sql("insert into mail_entity_links (id, tenant_id, thread_id, entity_type, entity_id, source) values (:id, cb_current_tenant(), :t, 'customer', :e, 'auto') on conflict do nothing")
            .param("id", UUID.randomUUID()).param("t", threadId).param("e", customer.id()).update();
      }
    }
  }

  // ---- Who else is here -----------------------------------------------------------------------

  private String key(UUID threadId) {
    return "mail:presence:" + TenantContext.require() + ":" + threadId;
  }

  /** "I'm looking at this" or "I'm answering this", good for 30 seconds. Returns the others, so a collision shows at once. */
  public List<Presence> present(UUID threadId, String mode) {
    UUID me = me();
    box(threadId);
    if (!List.of("viewing", "replying").contains(mode)) throw ApiException.badRequest("invalid_mode", "Viewing or replying.");
    try {
      redis.opsForHash().put(key(threadId), me.toString(), mode + "|" + System.currentTimeMillis());
      redis.expire(key(threadId), Duration.ofSeconds(60));
    } catch (RuntimeException e) {
      return List.of();
    }
    return others(threadId, me);
  }

  @Transactional(readOnly = true)
  public List<Presence> others(UUID threadId) {
    UUID me = me();
    box(threadId);
    return others(threadId, me);
  }

  private List<Presence> others(UUID threadId, UUID me) {
    var out = new ArrayList<Presence>();
    try {
      for (var e : redis.opsForHash().entries(key(threadId)).entrySet()) {
        String who = String.valueOf(e.getKey());
        String[] v = String.valueOf(e.getValue()).split("\\|");
        if (who.equals(me.toString()) || v.length < 2 || System.currentTimeMillis() - Long.parseLong(v[1]) > 30_000) continue;
        out.add(new Presence(UUID.fromString(who), nameOf(UUID.fromString(who)), v[0]));
      }
    } catch (RuntimeException e) {
      return List.of();
    }
    return out;
  }
}
