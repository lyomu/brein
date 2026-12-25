package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Csv;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.HashMap;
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
 * Moving CRM records in and out as CSV (ADR 0044). An import is first read without saving, so the person
 * sees what each row will do; saving then creates the good rows, skips ones already there and leaves out
 * ones with mistakes. Exports go through {@link Csv}, which stops spreadsheet formulas, and are audited.
 */
@Service
@Transactional
public class CrmCsv {
  static final int MAX_CHARS = 1_000_000;
  static final int MAX_ROWS = 2_000;
  private final JdbcClient jdbc;
  private final Access access;
  private final AuditLog audit;
  private final Crm crm;
  private final Quotes quotes;

  CrmCsv(JdbcClient jdbc, Access access, AuditLog audit, Crm crm, Quotes quotes) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.crm = crm;
    this.quotes = quotes;
  }

  /** line: the row's line in the file, the header being line 1. */
  public record ImportRow(int line, String label, @Schema(allowableValues = {"create", "skip", "error"}) String action, String message) {}

  public record ImportResult(@Schema(allowableValues = {"leads", "customers", "contacts"}) String kind, boolean saved, int created, int skipped, int errors, List<ImportRow> rows) {}

  /** Each field and the column names it is known by, compared without case, spaces or punctuation. */
  private static final Map<String, Map<String, List<String>>> COLUMNS = Map.of(
      "leads", Map.of("name", List.of("name", "fullname", "contact", "contactname", "lead", "leadname"), "company", List.of("company", "companyname", "organisation", "organization", "account"),
          "email", List.of("email", "emailaddress", "mail"), "source", List.of("source", "leadsource", "camefrom", "wheretheycamefrom", "channel")),
      "customers", Map.of("name", List.of("name", "customer", "customername", "company", "companyname", "organisation", "organization", "account"),
          "website", List.of("website", "web", "url", "site", "domain"), "notes", List.of("notes", "note", "description", "comments")),
      "contacts", Map.of("customer", List.of("customer", "customername", "company", "companyname", "organisation", "organization", "account"),
          "name", List.of("name", "fullname", "contact", "contactname"), "email", List.of("email", "emailaddress", "mail"),
          "phone", List.of("phone", "phonenumber", "telephone", "tel", "mobile"), "jobTitle", List.of("jobtitle", "title", "role", "position"),
          "main", List.of("main", "maincontact", "primary", "primarycontact")));

  private static final Map<String, List<String>> REQUIRED = Map.of("leads", List.of("name"), "customers", List.of("name"), "contacts", List.of("customer", "name"));

  private static String key(String header) {
    return header.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
  }

  /** Reads the file and, with save, creates the rows that can be. Without save nothing changes. */
  public ImportResult importCsv(String kind, @Nullable String text, boolean save) {
    UUID me = access.me();
    access.require(me, Permissions.CRM_MANAGE);
    var columns = COLUMNS.get(kind);
    if (columns == null) throw ApiException.notFound("You can import leads, customers or contacts.");
    if (text == null || text.isBlank()) throw ApiException.badRequest("empty_file", "The file is empty.");
    if (text.length() > MAX_CHARS) throw ApiException.badRequest("file_too_large", "Import files are up to 1 MB. Split it into smaller files.");
    var table = Csv.parse(text);
    if (table.isEmpty()) throw ApiException.badRequest("empty_file", "The file is empty.");
    if (table.size() - 1 > MAX_ROWS) throw ApiException.badRequest("too_many_rows", "Import up to " + MAX_ROWS + " rows at a time.");

    var at = new HashMap<String, Integer>();
    var header = table.get(0);
    for (int i = 0; i < header.size(); i++) {
      String h = key(header.get(i));
      for (var e : columns.entrySet()) if (e.getValue().contains(h)) at.putIfAbsent(e.getKey(), i);
    }
    for (String need : REQUIRED.get(kind)) {
      if (!at.containsKey(need)) throw ApiException.badRequest("missing_column", "The file needs a column called " + (need.equals("name") ? "Name" : "Customer") + " in its first row.");
    }

    var rows = new ArrayList<ImportRow>();
    int created = 0;
    int skipped = 0;
    int errors = 0;
    var seen = new HashSet<String>(); // what earlier rows in this file add, so a file can't add the same twice
    var mains = new HashSet<UUID>(); // customers given a main contact by this file
    UUID tenant = TenantContext.require();
    for (int r = 1; r < table.size(); r++) {
      var cells = table.get(r);
      Map<String, String> v = new HashMap<>();
      for (var e : at.entrySet()) v.put(e.getKey(), e.getValue() < cells.size() ? cells.get(e.getValue()).strip() : "");
      if (v.values().stream().allMatch(String::isEmpty)) continue;
      int line = r + 1;
      String label = v.getOrDefault("name", "");
      try {
        String skip = switch (kind) {
          case "leads" -> lead(v, seen, save, tenant, me);
          case "customers" -> customer(v, seen, save, tenant, me);
          default -> contact(v, seen, mains, save, tenant);
        };
        if (skip == null) {
          created++;
          rows.add(new ImportRow(line, label, "create", ""));
        } else {
          skipped++;
          rows.add(new ImportRow(line, label, "skip", skip));
        }
      } catch (ApiException e) {
        errors++;
        rows.add(new ImportRow(line, label, "error", e.getMessage()));
      }
    }
    if (save) audit.record("crm.imported", "crm_import", kind, Map.of("created", created, "skipped", skipped, "errors", errors));
    return new ImportResult(kind, save, created, skipped, errors, rows);
  }

  /** null when the row is (or would be) created; otherwise why it is skipped. */
  private @Nullable String lead(Map<String, String> v, Set<String> seen, boolean save, UUID tenant, UUID me) {
    String name = Text.required(v.get("name"), 120, "bad_lead", "Give the lead a name under 120 characters.");
    String company = Text.optional(v.get("company"), 120, "Keep the company under 120 characters.");
    String email = Text.email(v.get("email"));
    String source = Text.optional(v.get("source"), 60, "Keep the source under 60 characters.");
    if (!email.isEmpty()) {
      if (!seen.add(email.toLowerCase(Locale.ROOT))) return "An earlier row has the same email.";
      if (jdbc.sql("select count(*) from crm_leads where lower(email) = lower(?)").param(email).query(Integer.class).single() > 0) return "A lead with this email already exists.";
    }
    if (save) {
      jdbc.sql("insert into crm_leads (id, tenant_id, name, company, email, source, owner_id) values (?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, name, company, email, source, me).update();
    }
    return null;
  }

  private @Nullable String customer(Map<String, String> v, Set<String> seen, boolean save, UUID tenant, UUID me) {
    String name = Text.required(v.get("name"), 120, "bad_customer", "Give the customer a name under 120 characters.");
    String website = Text.optional(v.get("website"), 200, "Keep the website under 200 characters.");
    String notes = Text.optional(v.get("notes"), 5000, "Keep the notes under 5,000 characters.");
    if (!seen.add(name.toLowerCase(Locale.ROOT))) return "An earlier row has the same name.";
    if (customerId(name) != null) return "A customer with this name already exists.";
    if (save) {
      jdbc.sql("insert into crm_customers (id, tenant_id, name, website, notes, owner_id) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, name, website, notes, me).update();
    }
    return null;
  }

  private @Nullable String contact(Map<String, String> v, Set<String> seen, Set<UUID> mains, boolean save, UUID tenant) {
    String customerName = Text.required(v.get("customer"), 120, "bad_customer", "Say which customer the contact works at.");
    UUID customer = customerId(customerName);
    if (customer == null) throw ApiException.badRequest("unknown_customer", "There is no customer called " + customerName + ". Import or add them first.");
    String name = Text.required(v.get("name"), 120, "bad_contact", "Give the contact a name under 120 characters.");
    String email = Text.email(v.get("email"));
    String phone = Text.optional(v.get("phone"), 40, "Keep the phone number under 40 characters.");
    String jobTitle = Text.optional(v.get("jobTitle"), 120, "Keep the job title under 120 characters.");
    // Without an email, a contact is told apart by name.
    String same = customer + ":" + (email.isEmpty() ? "name:" + name.toLowerCase(Locale.ROOT) : email.toLowerCase(Locale.ROOT));
    if (!seen.add(same)) return "An earlier row has the same contact.";
    boolean exists = email.isEmpty()
        ? jdbc.sql("select count(*) from crm_contacts where customer_id = ? and lower(name) = lower(?)").params(customer, name).query(Integer.class).single() > 0
        : jdbc.sql("select count(*) from crm_contacts where customer_id = ? and lower(email) = lower(?)").params(customer, email).query(Integer.class).single() > 0;
    if (exists) return "This contact is already at " + customerName + ".";
    // A row asking to be the main contact gets it only when the customer has none yet; the first such row wins.
    boolean main = List.of("yes", "y", "true", "1", "main", "x").contains(v.getOrDefault("main", "").toLowerCase(Locale.ROOT))
        && !mains.contains(customer) && jdbc.sql("select count(*) from crm_contacts where customer_id = ? and is_main").param(customer).query(Integer.class).single() == 0;
    if (main) mains.add(customer);
    if (save) {
      jdbc.sql("insert into crm_contacts (id, tenant_id, customer_id, name, email, phone, job_title, is_main) values (?, ?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), tenant, customer, name, email, phone, jobTitle, main).update();
    }
    return null;
  }

  private @Nullable UUID customerId(String name) {
    return jdbc.sql("select id from crm_customers where lower(name) = lower(?) order by archived_at nulls first limit 1").param(name).query(UUID.class).optional().orElse(null);
  }

  // ---- Export --------------------------------------------------------------------------------------

  /** One CRM list as CSV. Every export leaves an audit row. */
  public String export(String what) {
    access.require(access.me(), Permissions.CRM_MANAGE);
    String csv = switch (what) {
      case "leads" -> Csv.of("Name,Company,Email,Source,Status,Owner,Added\r\n", crm.leads().stream()
          .map(l -> Csv.line(l.name(), l.company(), l.email(), l.source(), l.status(), l.ownerName(), l.createdOn())).toList());
      case "customers" -> {
        var all = new ArrayList<>(crm.customers(false));
        all.addAll(crm.customers(true));
        yield Csv.of("Name,Website,Owner,Open opportunities,In the pipeline,Won,Customer since,Archived,Notes\r\n", all.stream()
            .map(c -> Csv.line(c.name(), c.website(), c.ownerName(), c.openOpportunities(), Csv.money(c.openCents()), Csv.money(c.wonCents()), c.createdOn(), c.archived() ? "yes" : "no", c.notes())).toList());
      }
      case "contacts" -> Csv.of("Customer,Name,Email,Phone,Job title,Main\r\n", jdbc.sql("""
              select c.name, k.name, k.email, k.phone, k.job_title, k.is_main from crm_contacts k join crm_customers c on c.id = k.customer_id
              order by lower(c.name), k.is_main desc, lower(k.name)""")
          .query((rs, n) -> Csv.line(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getBoolean(6) ? "yes" : "no")).list());
      case "opportunities" -> Csv.of("Name,Customer,Stage,Value,Probability,Expected close,Closed on,Owner,Lost reason\r\n", crm.opportunities().stream()
          .map(o -> Csv.line(o.name(), o.customerName(), o.stage(), Csv.money(o.amountCents()), o.probability(), o.expectedClose(), o.closedOn(), o.ownerName(), o.lostReason())).toList());
      case "contracts" -> Csv.of("Title,Customer,Value,Starts,Ends,Status\r\n", crm.contracts().stream()
          .map(k -> Csv.line(k.title(), k.customerName(), Csv.money(k.valueCents()), k.startsOn(), k.endsOn(), k.status())).toList());
      case "products" -> Csv.of("Name,Code,Description,Unit price,Active\r\n", quotes.products().stream()
          .map(p -> Csv.line(p.name(), p.code(), p.description(), Csv.money(p.unitPriceCents()), p.active() ? "yes" : "no")).toList());
      case "quotes" -> Csv.of("Number,Title,Customer,Opportunity,Status,Valid until,Total,Created on\r\n", quotes.quotes(null, null).stream()
          .map(q -> Csv.line(quoteNumber(q.number()), q.title(), q.customerName(), q.opportunityName(), q.status(), q.validUntil(), Csv.money(q.totalCents()), q.createdOn())).toList());
      default -> throw ApiException.notFound("There is no export of that kind.");
    };
    audit.record("crm.exported", "export", what, Map.of());
    return csv;
  }

  static String quoteNumber(int n) {
    return "Q-%04d".formatted(n);
  }
}
