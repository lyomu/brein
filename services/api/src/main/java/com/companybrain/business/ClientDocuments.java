package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The company's document templates and the client documents made from them (ADR 0055). A template is the
 * company's own wording with {{fields}}; a document fills them for one client, and anything not given
 * stays visibly "to be confirmed". A template can also make a draft contract, and set response targets
 * that start applying only when a person marks that contract active.
 */
@Service
@Transactional
public class ClientDocuments {
  public record TemplateView(UUID id, String name, String description, String body, boolean makesContract, boolean setsResponseTargets, int version,
      List<String> fields, boolean archived, String updatedByName, Instant updatedAt) {}

  public record TemplateInput(String name, @Nullable String description, String body, boolean makesContract, boolean setsResponseTargets,
      @Nullable Integer version) {}

  public record DocumentView(UUID id, UUID customerId, @Nullable UUID templateId, @Nullable String templateName, String title, String body,
      @Nullable UUID contractId, @Nullable String contractStatus, String createdByName, Instant createdAt, boolean canDelete,
      @Nullable ResponseTargets.View targets) {}

  /** What a template that sets response targets needs. */
  public record Targets(int firstResponseMinutes, @Nullable Integer resolutionMinutes, SupportHours hours, LocalDate startsOn, @Nullable LocalDate endsOn) {}

  /** A document as it will be saved, before anything is written. */
  public record Draft(String title, String body, List<String> missing) {}

  /** Fields that fill themselves in. */
  static final List<String> STANDARD = List.of("client", "company", "contact", "today");
  /** Fields a template that sets response targets fills from the targets. */
  static final List<String> TARGET_FIELDS = List.of("first_response", "resolution", "support_hours", "starts_on", "ends_on");
  private static final Pattern FIELD = Pattern.compile("\\{\\{\\s*([A-Za-z][A-Za-z0-9 _-]{0,40}?)\\s*}}");
  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH);

  private final JdbcClient jdbc;
  private final Access access;
  private final Crm crm;
  private final CustomerBook book;
  private final ResponseTargets targets;
  private final AuditLog audit;

  ClientDocuments(JdbcClient jdbc, Access access, Crm crm, CustomerBook book, ResponseTargets targets, AuditLog audit) {
    this.jdbc = jdbc;
    this.access = access;
    this.crm = crm;
    this.book = book;
    this.targets = targets;
    this.audit = audit;
  }

  private UUID guard() {
    UUID me = access.me();
    access.require(me, Permissions.CRM_MANAGE);
    return me;
  }

  static String key(String field) {
    return field.strip().toLowerCase(Locale.ROOT).replaceAll("[\\s-]+", "_");
  }

  /** Every {{field}} in the text, in order, once each. */
  static List<String> fieldsOf(String body) {
    var out = new LinkedHashSet<String>();
    Matcher m = FIELD.matcher(body);
    while (m.find()) out.add(key(m.group(1)));
    return List.copyOf(out);
  }

  /** The fields a person or the AI must give: not the standard ones, nor the targets' own. */
  public static List<String> ownFields(TemplateView t) {
    return t.fields().stream().filter(f -> !STANDARD.contains(f) && !(t.setsResponseTargets() && TARGET_FIELDS.contains(f))).toList();
  }

  // ---- Templates --------------------------------------------------------------------------------

  private static final String TEMPLATE_SELECT = """
      select t.id, t.name, t.description, t.body, t.makes_contract, t.sets_response_targets, t.version, t.archived_at is not null, u.name, t.updated_at
      from document_templates t join memberships m on m.id = t.updated_by join users u on u.id = m.user_id""";

  private static TemplateView templateRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    String body = rs.getString(4);
    return new TemplateView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), body, rs.getBoolean(5), rs.getBoolean(6), rs.getInt(7),
        fieldsOf(body), rs.getBoolean(8), rs.getString(9), rs.getObject(10, OffsetDateTime.class).toInstant());
  }

  @Transactional(readOnly = true)
  public List<TemplateView> templates(boolean archived) {
    guard();
    return jdbc.sql(TEMPLATE_SELECT + " where (t.archived_at is not null) = ? order by lower(t.name)").param(archived).query((rs, n) -> templateRow(rs)).list();
  }

  @Transactional(readOnly = true)
  public TemplateView template(UUID id) {
    guard();
    return jdbc.sql(TEMPLATE_SELECT + " where t.id = ?").param(id).query((rs, n) -> templateRow(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("That template doesn't exist."));
  }

  private static void check(TemplateInput in) {
    Text.required(in.name(), 120, "bad_name", "Give the template a name under 120 characters.");
    Text.optional(in.description(), 500, "Keep the description under 500 characters.");
    Text.required(in.body(), 50_000, "bad_body", "Write the template's text, in under 50,000 characters.");
    if (in.setsResponseTargets() && !in.makesContract()) throw ApiException.badRequest("targets_need_contract", "A template that sets response targets also makes a contract.");
  }

  private void requireFreeName(String name, @Nullable UUID except) {
    int n = jdbc.sql("select count(*) from document_templates where lower(name) = lower(?) and archived_at is null and id is distinct from ?")
        .params(name.strip(), except).query(Integer.class).single();
    if (n > 0) throw ApiException.conflict("template_exists", "A template with that name already exists.");
  }

  public TemplateView createTemplate(TemplateInput in) {
    UUID me = guard();
    check(in);
    requireFreeName(in.name(), null);
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into document_templates (id, tenant_id, name, description, body, makes_contract, sets_response_targets, created_by, updated_by)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), in.name().strip(), in.description() == null ? "" : in.description().strip(), in.body(), in.makesContract(),
            in.setsResponseTargets(), me, me).update();
    audit.record("document_template.created", "document_template", id, Map.of("name", in.name().strip()));
    return template(id);
  }

  /** Changes a template; {@code version} guards against overwriting someone else's change. Documents already made keep their text. */
  public TemplateView updateTemplate(UUID id, TemplateInput in) {
    UUID me = guard();
    check(in);
    var old = template(id);
    if (old.archived()) throw ApiException.conflict("archived", "Restore the template before changing it.");
    if (in.version() != null && in.version() != old.version()) throw ApiException.conflict("changed", "Someone changed this template. Look at it again.");
    requireFreeName(in.name(), id);
    jdbc.sql("""
            update document_templates set name = ?, description = ?, body = ?, makes_contract = ?, sets_response_targets = ?, version = version + 1,
              updated_by = ?, updated_at = now() where id = ?""")
        .params(in.name().strip(), in.description() == null ? "" : in.description().strip(), in.body(), in.makesContract(), in.setsResponseTargets(), me, id).update();
    audit.record("document_template.changed", "document_template", id, Map.of("name", in.name().strip(), "version", old.version() + 1,
        "textChanged", !old.body().equals(in.body())));
    return template(id);
  }

  public TemplateView archiveTemplate(UUID id, boolean archived) {
    UUID me = guard();
    var t = template(id);
    if (!archived) requireFreeName(t.name(), id);
    jdbc.sql("update document_templates set archived_at = case when ? then now() end, updated_by = ?, updated_at = now() where id = ?").params(archived, me, id).update();
    audit.record(archived ? "document_template.archived" : "document_template.restored", "document_template", id, Map.of("name", t.name()));
    return template(id);
  }

  // ---- Documents --------------------------------------------------------------------------------

  private String companyName() {
    return jdbc.sql("select name from tenants where id = ?").param(TenantContext.require()).query(String.class).optional().orElse("");
  }

  private static String tbc(String field) {
    return "[to be confirmed: " + field.replace('_', ' ') + "]";
  }

  /** The document as it will be saved: the template's text with every field filled, or marked to be confirmed. */
  @Transactional(readOnly = true)
  public Draft preview(UUID customerId, UUID templateId, @Nullable String title, Map<String, String> given, @Nullable Targets t) {
    guard();
    var customer = crm.customer(customerId);
    var template = template(templateId);
    if (template.archived()) throw ApiException.conflict("archived", "That template is archived.");
    if (template.setsResponseTargets() && t == null) {
      throw ApiException.badRequest("targets_needed", "This template sets response targets: give the first response time, the support hours and the start date.");
    }
    var values = new LinkedHashMap<String, String>();
    for (var e : given.entrySet()) {
      String v = e.getValue() == null ? "" : e.getValue().replace("{{", "").replace("}}", "").strip();
      if (v.length() > 5_000) throw ApiException.badRequest("too_long", "Keep each field under 5,000 characters.");
      if (!v.isEmpty()) values.put(key(e.getKey()), v);
    }
    values.put("client", customer.name());
    values.put("company", companyName());
    values.put("today", LocalDate.now().format(DAY));
    book.contacts(customerId).stream().filter(CustomerBook.CrmContact::main).findFirst().ifPresent(k -> values.putIfAbsent("contact", k.name()));
    if (t != null) {
      values.put("first_response", SupportHours.say(t.firstResponseMinutes()));
      if (t.resolutionMinutes() != null) values.put("resolution", SupportHours.say(t.resolutionMinutes()));
      values.put("support_hours", t.hours().describe());
      values.put("starts_on", t.startsOn().format(DAY));
      if (t.endsOn() != null) values.put("ends_on", t.endsOn().format(DAY));
    }
    var missing = new ArrayList<String>();
    Matcher m = FIELD.matcher(template.body());
    var sb = new StringBuilder();
    while (m.find()) {
      String k = key(m.group(1));
      String v = values.get(k);
      if (v == null && !missing.contains(k)) missing.add(k);
      m.appendReplacement(sb, Matcher.quoteReplacement(v == null ? tbc(k) : v));
    }
    m.appendTail(sb);
    String name = title == null || title.isBlank() ? template.name() + " for " + customer.name() : title.strip();
    if (name.length() > 160) name = name.substring(0, 160);
    return new Draft(name, sb.toString(), missing);
  }

  /** Saves the document on the client, with a draft contract and draft targets when the template makes them. */
  public DocumentView create(UUID customerId, UUID templateId, @Nullable String title, Map<String, String> given, @Nullable Targets t) {
    UUID me = guard();
    Crm.requireOpen(crm.customer(customerId));
    var draft = preview(customerId, templateId, title, given, t);
    var template = template(templateId);
    UUID contract = null;
    if (template.makesContract()) {
      var before = new HashSet<>(contractIds(customerId));
      crm.addContract(customerId, new Crm.ContractInput(draft.title(), 0, t == null ? null : t.startsOn(), t == null ? null : t.endsOn(),
          "Made from the template " + template.name() + ".", false, null));
      contract = contractIds(customerId).stream().filter(x -> !before.contains(x)).findFirst().orElseThrow();
    }
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into client_documents (id, tenant_id, customer_id, template_id, contract_id, title, body, created_by) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), customerId, templateId, contract, draft.title(), draft.body(), me).update();
    if (t != null && contract != null) {
      targets.addDraft(customerId, contract, id, t.firstResponseMinutes(), t.resolutionMinutes(), t.hours(), t.startsOn(), t.endsOn());
    }
    var details = new LinkedHashMap<String, Object>();
    details.put("template", template.name());
    details.put("templateVersion", template.version());
    details.put("toBeConfirmed", draft.missing().size());
    if (t != null) details.putAll(ResponseTargets.summary(t.firstResponseMinutes(), t.hours()));
    audit.record("client_document.created", "crm_customer", customerId, details);
    return document(id);
  }

  private List<UUID> contractIds(UUID customerId) {
    return jdbc.sql("select id from crm_contracts where customer_id = ?").param(customerId).query(UUID.class).list();
  }

  private static final String DOCUMENT_SELECT = """
      select d.id, d.customer_id, d.template_id, t.name, d.title, d.body, d.contract_id, k.status, u.name, d.created_at
      from client_documents d join memberships m on m.id = d.created_by join users u on u.id = m.user_id
      left join document_templates t on t.id = d.template_id left join crm_contracts k on k.id = d.contract_id""";

  private DocumentView documentRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    UUID id = rs.getObject(1, UUID.class);
    UUID contract = rs.getObject(7, UUID.class);
    String status = rs.getString(8);
    var set = targets.forCustomer(rs.getObject(2, UUID.class)).stream().filter(x -> id.equals(x.documentId())).findFirst().orElse(null);
    return new DocumentView(id, rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4), rs.getString(5), rs.getString(6), contract, status,
        rs.getString(9), rs.getObject(10, OffsetDateTime.class).toInstant(), contract == null || "draft".equals(status), set);
  }

  @Transactional(readOnly = true)
  public List<DocumentView> documents(UUID customerId) {
    guard();
    crm.customer(customerId);
    return jdbc.sql(DOCUMENT_SELECT + " where d.customer_id = ? order by d.created_at desc").param(customerId).query((rs, n) -> documentRow(rs)).list();
  }

  @Transactional(readOnly = true)
  public DocumentView document(UUID id) {
    guard();
    return jdbc.sql(DOCUMENT_SELECT + " where d.id = ?").param(id).query((rs, n) -> documentRow(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("That document doesn't exist."));
  }

  @Transactional(readOnly = true)
  public List<ResponseTargets.View> responseTargets(UUID customerId) {
    guard();
    crm.customer(customerId);
    return targets.forCustomer(customerId);
  }

  /** Removes a document while its contract is still a draft, with that contract and its targets. What was agreed stays on record. */
  public void delete(UUID id) {
    guard();
    var d = document(id);
    if (!d.canDelete()) throw ApiException.conflict("agreed", "This document's contract is no longer a draft, so it stays on record.");
    jdbc.sql("delete from client_documents where id = ?").param(id).update();
    if (d.contractId() != null) crm.deleteContract(d.contractId());
    audit.record("client_document.deleted", "crm_customer", d.customerId(), Map.of("title", d.title()));
  }

  /** For tools: the template's own fields, as a person would name them. */
  public static Set<String> names(List<String> fields) {
    var out = new LinkedHashSet<String>();
    for (String f : fields) out.add(f.replace('_', ' '));
    return out;
  }
}
