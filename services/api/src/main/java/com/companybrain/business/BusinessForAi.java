package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What AI actions need from the client records (AA-1): finding customers, deals and products the
 * person can work with, and adding contacts, history and draft quotes through the same services as
 * the screens, as them. Prices, tax and totals come from the catalogue and {@link Quotes}, never from the AI.
 */
@Service
@Transactional
public class BusinessForAi {
  public record Made(UUID id, String message, String link) {}

  /** One quote line as the AI asks for it: a catalogue product and how many. */
  public record Item(UUID productId, BigDecimal quantity) {}

  private final Crm crm;
  private final CustomerBook book;
  private final Quotes quotes;
  private final Access access;
  private final JdbcClient jdbc;
  private final ClientDocuments documents;

  BusinessForAi(Crm crm, CustomerBook book, Quotes quotes, Access access, JdbcClient jdbc, ClientDocuments documents) {
    this.crm = crm;
    this.book = book;
    this.quotes = quotes;
    this.access = access;
    this.jdbc = jdbc;
    this.documents = documents;
  }

  /** Refuses unless the signed-in person works with client records. */
  @Transactional(readOnly = true)
  public void requireCrm() {
    access.require(access.me(), Permissions.CRM_MANAGE);
  }

  /** Whether this member works with client records and the customer exists; for showing a card. */
  @Transactional(readOnly = true)
  public boolean canOpenCustomer(UUID customerId, UUID membershipId) {
    return access.has(membershipId, Permissions.CRM_MANAGE)
        && jdbc.sql("select count(*) from crm_customers where id = ?").param(customerId).query(Integer.class).single() > 0;
  }

  @Transactional(readOnly = true)
  public String findCustomers(String words) {
    String w = words == null ? "" : words.strip().toLowerCase(Locale.ROOT);
    var found = crm.customers().stream().filter(c -> w.isEmpty() || c.name().toLowerCase(Locale.ROOT).contains(w)).limit(10)
        .map(c -> c.name() + " id " + c.id() + " (owner " + c.ownerName() + ")").toList();
    return found.isEmpty() ? "No customer matches." : String.join("\n", found);
  }

  /** A customer's contacts and open deals, for the model. */
  @Transactional(readOnly = true)
  public String customerDetails(UUID customerId) {
    var c = crm.customer(customerId);
    var sb = new StringBuilder(c.name()).append(" id ").append(c.id()).append(", owner ").append(c.ownerName()).append('\n');
    var contacts = book.contacts(customerId);
    sb.append(contacts.isEmpty() ? "No contacts.\n" : "Contacts:\n");
    for (var k : contacts) {
      sb.append("- ").append(k.name()).append(k.jobTitle().isBlank() ? "" : ", " + k.jobTitle()).append(k.email().isBlank() ? "" : " <" + k.email() + ">")
          .append(" id ").append(k.id()).append(k.main() ? " (main)" : "").append('\n');
    }
    var deals = crm.opportunities().stream().filter(o -> o.customerId().equals(customerId) && Crm.OPEN_STAGES.contains(o.stage())).toList();
    sb.append(deals.isEmpty() ? "No open deals." : "Open deals:");
    for (var o : deals) sb.append("\n- ").append(o.name()).append(" (").append(o.stage()).append(") id ").append(o.id());
    return sb.toString();
  }

  @Transactional(readOnly = true)
  public String findProducts(String words) {
    String w = words == null ? "" : words.strip().toLowerCase(Locale.ROOT);
    var found = quotes.products().stream().filter(Quotes.Product::active)
        .filter(p -> w.isEmpty() || p.name().toLowerCase(Locale.ROOT).contains(w) || p.code().toLowerCase(Locale.ROOT).contains(w)).limit(15)
        .map(p -> p.name() + (p.code().isBlank() ? "" : " (" + p.code() + ")") + " id " + p.id() + (p.unit().isBlank() ? "" : ", sold by " + p.unit())).toList();
    return found.isEmpty() ? "No product in the catalogue matches." : String.join("\n", found);
  }

  /** The customer's name, as the signed-in person sees it; not found if they can't work with it. */
  @Transactional(readOnly = true)
  public String customerLabel(UUID customerId) {
    return crm.customer(customerId).name();
  }

  /** Who owns the customer now, if they are still an active member. */
  @Transactional(readOnly = true)
  public List<UUID> customerOwners(UUID customerId) {
    return jdbc.sql("""
            select c.owner_id from crm_customers c join memberships m on m.id = c.owner_id
            where c.id = ? and m.status = 'active'""").param(customerId).query(UUID.class).list();
  }

  @Transactional(readOnly = true)
  public UUID customerOfDeal(UUID opportunityId) {
    return jdbc.sql("select customer_id from crm_opportunities where id = ?").param(opportunityId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That deal doesn't exist."));
  }

  /** Refuses unless a contact or history could be added to this customer by hand. */
  @Transactional(readOnly = true)
  public void requireCanWrite(UUID customerId) {
    Crm.requireOpen(crm.customer(customerId));
  }

  @Transactional(readOnly = true)
  public String contactLabel(UUID customerId, UUID contactId) {
    return book.contacts(customerId).stream().filter(k -> k.id().equals(contactId)).findFirst().map(CustomerBook.CrmContact::name)
        .orElseThrow(() -> ApiException.badRequest("bad_contact", "Choose one of this customer's contacts."));
  }

  public Made addContact(UUID customerId, String name, @Nullable String email, @Nullable String phone, @Nullable String jobTitle) {
    requireCanWrite(customerId);
    var before = new HashSet<>(book.contacts(customerId).stream().map(CustomerBook.CrmContact::id).toList());
    var after = book.saveContact(customerId, null, name, email, phone, jobTitle, false);
    UUID id = after.stream().map(CustomerBook.CrmContact::id).filter(x -> !before.contains(x)).findFirst().orElseThrow();
    return new Made(id, "Added " + name.strip() + " to " + customerLabel(customerId), "/operations/crm/" + customerId);
  }

  public Made logActivity(UUID customerId, String kind, String body, @Nullable UUID contactId, @Nullable Instant happenedAt) {
    requireCanWrite(customerId);
    var before = new HashSet<>(activityIds(customerId));
    book.addHistory(customerId, kind, body, contactId, happenedAt);
    UUID id = activityIds(customerId).stream().filter(x -> !before.contains(x)).findFirst().orElseThrow();
    return new Made(id, "Added to " + customerLabel(customerId) + "'s history", "/operations/crm/" + customerId);
  }

  private List<UUID> activityIds(UUID customerId) {
    return jdbc.sql("select id from crm_activities where customer_id = ?").param(customerId).query(UUID.class).list();
  }

  /** Refuses unless a quote could be started on this deal by hand. */
  @Transactional(readOnly = true)
  public String requireCanQuote(UUID opportunityId) {
    requireCrm();
    var o = crm.opportunity(opportunityId);
    if (!Crm.OPEN_STAGES.contains(o.stage())) throw ApiException.conflict("deal_closed", "That deal is " + o.stage() + ". Reopen it to quote again.");
    Crm.requireOpen(crm.customer(o.customerId()));
    return o.name() + " for " + o.customerName();
  }

  /** Each item's catalogue name, for the card; refuses a product that isn't in the catalogue or isn't sold any more. */
  @Transactional(readOnly = true)
  public String itemsLabel(List<Item> items) {
    var products = quotes.products().stream().collect(Collectors.toMap(Quotes.Product::id, p -> p));
    var parts = new ArrayList<String>();
    for (var i : items) {
      var p = products.get(i.productId());
      if (p == null || !p.active()) throw ApiException.badRequest("bad_product", "Choose products from the catalogue.");
      parts.add(p.name() + " × " + i.quantity().stripTrailingZeros().toPlainString());
    }
    return String.join(", ", parts);
  }

  /**
   * A draft quote on the deal with these catalogue products, at their catalogue prices. The quote's
   * tax is the products' own rate when they all share one, otherwise none; {@link Quotes} works out every amount.
   */
  public Made createQuote(UUID opportunityId, @Nullable String title, List<Item> items) {
    requireCanQuote(opportunityId);
    var products = quotes.products().stream().collect(Collectors.toMap(Quotes.Product::id, p -> p));
    var lines = new ArrayList<Quotes.LineInput>();
    var rates = new HashSet<Integer>();
    for (var i : items) {
      var p = products.get(i.productId());
      if (p == null || !p.active()) throw ApiException.badRequest("bad_product", "Choose products from the catalogue.");
      lines.add(new Quotes.LineInput(p.id(), p.name(), i.quantity(), p.unitPriceCents(), null));
      rates.add(p.taxRateBp());
    }
    var q = quotes.create(opportunityId, null);
    Integer tax = rates.size() == 1 ? rates.iterator().next() : q.taxRateBp();
    if (!lines.isEmpty() || (title != null && !title.isBlank())) {
      q = quotes.update(q.id(), new Quotes.QuoteInput(title == null || title.isBlank() ? q.title() : title.strip(), q.validUntil(), tax, q.notes(), q.terms(), lines));
    }
    return new Made(q.id(), "Draft quote " + q.reference() + " created. It hasn't been sent.", "/operations/crm/quotes/" + q.id());
  }

  // ---- Client documents from company templates (ADR 0055) ---------------------------------------

  /** The company's templates, with the fields each one asks for. */
  @Transactional(readOnly = true)
  public String findDocumentTemplates() {
    var list = documents.templates(false);
    if (list.isEmpty()) return "The company has no document templates yet. Someone who manages client records adds them under Clients, Templates. Don't write one yourself.";
    var sb = new StringBuilder();
    for (var t : list) {
      sb.append(t.id()).append(": ").append(t.name());
      if (!t.description().isBlank()) sb.append(" (").append(t.description()).append(')');
      var own = ClientDocuments.ownFields(t);
      sb.append(". Fields: ").append(own.isEmpty() ? "none" : String.join(", ", ClientDocuments.names(own)));
      if (t.setsResponseTargets()) sb.append(". Sets response targets: needs firstResponse, supportHours, timeZone and startsOn");
      else if (t.makesContract()) sb.append(". Makes a draft contract");
      sb.append(".\n");
    }
    return sb.toString();
  }

  /** Response targets in words, such as "4 hours" and "Mon-Fri 08:00-17:00"; null when no first response time is given. */
  public static @Nullable ClientDocuments.Targets targets(@Nullable String firstResponse, @Nullable String resolution, @Nullable String supportHours,
      @Nullable String timeZone, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {
    if (firstResponse == null || firstResponse.isBlank()) return null;
    if (supportHours == null || supportHours.isBlank() || timeZone == null || timeZone.isBlank() || startsOn == null) {
      throw ApiException.badRequest("targets_incomplete", "Give the support hours, the time zone and the start date with the first response time.");
    }
    if (endsOn != null && endsOn.isBefore(startsOn)) throw ApiException.badRequest("bad_dates", "The end date is before the start date.");
    Integer res = resolution == null || resolution.isBlank() ? null : SupportHours.minutes(resolution);
    return new ClientDocuments.Targets(SupportHours.minutes(firstResponse), res, SupportHours.parse(supportHours, SupportHours.zone(timeZone)), startsOn, endsOn);
  }

  @Transactional(readOnly = true)
  public String templateLabel(UUID templateId) {
    return documents.template(templateId).name();
  }

  /** The filled document, as it would be saved; refuses what a person couldn't make by hand. */
  @Transactional(readOnly = true)
  public ClientDocuments.Draft documentPreview(UUID customerId, UUID templateId, @Nullable String title, Map<String, String> fields,
      @Nullable ClientDocuments.Targets targets) {
    Crm.requireOpen(crm.customer(customerId));
    return documents.preview(customerId, templateId, title, fields, targets);
  }

  public Made createDocument(UUID customerId, UUID templateId, @Nullable String title, Map<String, String> fields, @Nullable ClientDocuments.Targets targets) {
    var d = documents.create(customerId, templateId, title, fields, targets);
    String more = d.contractId() == null ? "" : " with a draft contract" + (d.targets() == null ? "" : " and response targets that start when the contract is marked active");
    return new Made(d.id(), "\"" + d.title() + "\" saved on the client" + more + ". It hasn't been sent.", "/operations/crm/" + customerId + "?document=" + d.id());
  }
}
