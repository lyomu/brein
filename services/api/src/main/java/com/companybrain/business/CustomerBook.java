package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.work.Tasks;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * One customer's own page (ADR 0040): the people there, what was said and when, and what to do next.
 * Mail is read from the mail module at the moment of asking, so it follows that person's own mailbox
 * access. A follow-up is an ordinary task, so it follows its project's access too.
 */
@Service
@Transactional
public class CustomerBook {
  private static final int HISTORY = 100;
  private final JdbcClient jdbc;
  private final Access access;
  private final AuditLog audit;
  private final Tasks tasks;
  private final CustomerMail mail;
  private final Crm crm;

  CustomerBook(JdbcClient jdbc, Access access, AuditLog audit, Tasks tasks, CustomerMail mail, Crm crm) {
    this.crm = crm;
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.tasks = tasks;
    this.mail = mail;
  }

  public record CrmContact(UUID id, String name, String email, String phone, String jobTitle, boolean main) {}

  public record HistoryItem(UUID id, @Schema(allowableValues = {"note", "call", "meeting", "email", "mail"}) String kind, String title, String body,
      @Nullable String contactName, @Nullable String authorName, Instant happenedAt, @Nullable String link, boolean canDelete) {}

  public record FollowUp(UUID taskId, String key, String title, String projectName, String statusName, boolean done, @Nullable String assigneeName, @Nullable LocalDate dueDate) {}

  /** A lead with the mail exchanged with its address, from mailboxes the person can open. */
  public record LeadDetail(Crm.Lead lead, List<HistoryItem> mail) {}

  /** hidden: follow-ups in projects this person can't open. */
  public record FollowUps(List<FollowUp> items, int hidden) {}

  private UUID guard(UUID customerId) {
    UUID me = access.me();
    access.require(me, Permissions.CRM_MANAGE);
    if (jdbc.sql("select count(*) from crm_customers where id = ?").param(customerId).query(Integer.class).single() == 0) throw ApiException.notFound("That customer doesn't exist.");
    return me;
  }

  // ---- Contacts -----------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<CrmContact> contacts(UUID customerId) {
    guard(customerId);
    return jdbc.sql("select id, name, email, phone, job_title, is_main from crm_contacts where customer_id = ? order by is_main desc, lower(name)").param(customerId)
        .query((rs, n) -> new CrmContact(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getBoolean(6))).list();
  }

  /** Adds a contact, or changes the one with this id. Making someone the main contact replaces the last one. */
  public List<CrmContact> saveContact(UUID customerId, @Nullable UUID id, String name, @Nullable String email, @Nullable String phone, @Nullable String jobTitle, boolean main) {
    guard(customerId);
    String n = Text.required(name, 120, "bad_contact", "Give the contact a name under 120 characters.");
    String e = Text.email(email);
    String p = Text.optional(phone, 40, "Keep the phone number under 40 characters.");
    String j = Text.optional(jobTitle, 120, "Keep the job title under 120 characters.");
    if (main) jdbc.sql("update crm_contacts set is_main = false where customer_id = ? and is_main").param(customerId).update();
    if (id == null) {
      jdbc.sql("insert into crm_contacts (id, tenant_id, customer_id, name, email, phone, job_title, is_main) values (?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), customerId, n, e, p, j, main).update();
    } else if (jdbc.sql("update crm_contacts set name = ?, email = ?, phone = ?, job_title = ?, is_main = ? where id = ? and customer_id = ?").params(n, e, p, j, main, id, customerId).update() == 0) {
      throw ApiException.notFound("That contact doesn't exist.");
    }
    return contacts(customerId);
  }

  public List<CrmContact> deleteContact(UUID customerId, UUID id) {
    guard(customerId);
    if (jdbc.sql("delete from crm_contacts where id = ? and customer_id = ?").params(id, customerId).update() == 0) throw ApiException.notFound("That contact doesn't exist.");
    audit.record("contact.deleted", "crm_customer", customerId, Map.of("contact", id.toString()));
    return contacts(customerId);
  }

  // ---- History --------------------------------------------------------------------------------------

  /** What people wrote down and the mail this person can see, newest first. */
  @Transactional(readOnly = true)
  public LeadDetail lead(UUID id) {
    var lead = crm.lead(id);
    UUID me = access.me();
    var items = new ArrayList<HistoryItem>();
    if (!lead.email().isBlank()) {
      for (var t : mail.with(List.of(lead.email()), me, HISTORY)) {
        items.add(new HistoryItem(t.threadId(), "mail", t.subject(), t.snippet(), null, null, t.lastMessageAt(), "/mail?mailbox=" + t.mailboxId() + "&folder=all&thread=" + t.threadId(), false));
      }
    }
    items.sort(Comparator.comparing(HistoryItem::happenedAt).reversed());
    return new LeadDetail(lead, items);
  }

  @Transactional(readOnly = true)
  public List<HistoryItem> history(UUID customerId) {
    UUID me = guard(customerId);
    var items = new ArrayList<>(jdbc.sql("""
            select a.id, a.kind, a.body, c.name, u.name, a.happened_at, a.author_id
            from crm_activities a left join crm_contacts c on c.id = a.contact_id join memberships m on m.id = a.author_id join users u on u.id = m.user_id
            where a.customer_id = ? order by a.happened_at desc, a.id limit ?""").params(customerId, HISTORY)
        .query((rs, n) -> new HistoryItem(rs.getObject(1, UUID.class), rs.getString(2), "", rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class).toInstant(), null, me.equals(rs.getObject(7, UUID.class)))).list());
    var addresses = jdbc.sql("select email from crm_contacts where customer_id = ? and email <> '' union select email from crm_leads where customer_id = ? and email <> ''")
        .params(customerId, customerId).query(String.class).list();
    for (var t : mail.with(addresses, me, HISTORY)) {
      items.add(new HistoryItem(t.threadId(), "mail", t.subject(), t.snippet(), null, null, t.lastMessageAt(), "/mail?mailbox=" + t.mailboxId() + "&folder=all&thread=" + t.threadId(), false));
    }
    items.sort(Comparator.comparing(HistoryItem::happenedAt).reversed());
    return items.stream().limit(HISTORY).toList();
  }

  public List<HistoryItem> addHistory(UUID customerId, String kind, String body, @Nullable UUID contactId, @Nullable Instant happenedAt) {
    UUID me = guard(customerId);
    if (!List.of("note", "call", "meeting", "email").contains(kind)) throw ApiException.badRequest("bad_kind", "Choose a note, call, meeting or email.");
    String text = Text.required(body, 5000, "bad_body", "Write what happened, in under 5,000 characters.");
    if (contactId != null && contacts(customerId).stream().noneMatch(c -> c.id().equals(contactId))) throw ApiException.badRequest("bad_contact", "Choose one of this customer's contacts.");
    Instant when = happenedAt == null ? Instant.now() : happenedAt;
    if (when.isAfter(Instant.now().plusSeconds(86_400))) throw ApiException.badRequest("bad_date", "History is for what has already happened. Add a follow-up instead.");
    jdbc.sql("insert into crm_activities (id, tenant_id, customer_id, contact_id, kind, body, happened_at, author_id) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), customerId, contactId, kind, text, when.atOffset(ZoneOffset.UTC), me).update();
    return history(customerId);
  }

  /** People may take back only what they wrote. */
  public List<HistoryItem> deleteHistory(UUID customerId, UUID id) {
    UUID me = guard(customerId);
    if (jdbc.sql("delete from crm_activities where id = ? and customer_id = ? and author_id = ?").params(id, customerId, me).update() == 0) throw ApiException.notFound("That note doesn't exist, or someone else wrote it.");
    audit.record("customer_history.deleted", "crm_customer", customerId, Map.of("item", id.toString()));
    return history(customerId);
  }

  // ---- Follow-ups ------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public FollowUps followUps(UUID customerId) {
    guard(customerId);
    var ids = jdbc.sql("select f.task_id from crm_followups f join tasks t on t.id = f.task_id where f.customer_id = ? order by t.completed_at nulls first, t.due_date nulls last, f.created_at")
        .param(customerId).query(UUID.class).list();
    var items = ids.stream().map(tasks::find).flatMap(java.util.Optional::stream)
        .map(t -> new FollowUp(t.id(), t.key(), t.title(), t.projectName(), t.statusName(), t.completedAt() != null || "canceled".equals(t.statusKind()), t.assigneeName(), t.dueDate())).toList();
    return new FollowUps(items, ids.size() - items.size());
  }

  public FollowUps addFollowUp(UUID customerId, UUID projectId, String title, @Nullable UUID assigneeId, LocalDate dueDate) {
    UUID me = guard(customerId);
    String customer = jdbc.sql("select name from crm_customers where id = ?").param(customerId).query(String.class).single();
    var task = tasks.create(projectId, title, null, "Follow-up for " + customer + ".", null, null, assigneeId == null ? me : assigneeId, dueDate, null, null);
    jdbc.sql("insert into crm_followups (tenant_id, customer_id, task_id, created_by) values (?, ?, ?, ?)").params(TenantContext.require(), customerId, task.id(), me).update();
    return followUps(customerId);
  }
}
