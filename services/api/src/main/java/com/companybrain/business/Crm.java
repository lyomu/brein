package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.files.RecordFiles;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Leads, customers, opportunities, contracts and customer onboarding (ADR 0034). Customer data is
 * sensitive, so everything here needs the crm.manage permission (owners and admins have it; a custom
 * role can be given it). Winning an opportunity drafts its contract and starts the onboarding checklist.
 */
@Service
@Transactional
public class Crm {
  static final List<String> ONBOARDING_STEPS = List.of("Kick-off call", "Send welcome pack", "Set up accounts", "First check-in after 30 days");
  static final List<String> OPEN_STAGES = List.of("prospecting", "proposal", "negotiation");
  /** How likely a deal at each stage is to be won, unless someone sets its own figure. */
  static final String PROBABILITY = "coalesce(case o.stage when 'won' then 100 when 'lost' then 0 end, o.probability, case o.stage when 'prospecting' then 10 when 'proposal' then 30 else 60 end)";
  private final JdbcClient jdbc;
  private final Access access;
  private final AuditLog audit;
  private final RecordFiles files;
  private final ResponseTargets targets;

  Crm(JdbcClient jdbc, Access access, AuditLog audit, RecordFiles files, ResponseTargets targets) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
    this.files = files;
    this.targets = targets;
  }

  public record Lead(UUID id, String name, String company, String email, String source,
      @Schema(allowableValues = {"new", "contacted", "qualified", "lost", "converted"}) String status, UUID ownerId, String ownerName, @Nullable UUID customerId, LocalDate createdOn) {}

  /** invoicedCents: invoices issued or paid; paidCents: those paid; outstandingCents: issued and not yet paid. */
  public record Customer(UUID id, String name, String website, String notes, UUID ownerId, String ownerName, int openOpportunities, long openCents, long wonCents,
      int onboardingDone, int onboardingTotal, LocalDate createdOn, boolean archived, String email, String phone, String address, String industry,
      long invoicedCents, long paidCents, long outstandingCents) {}

  /** ownerId: whoever adds it when left out. email, phone, address and industry: kept as they are on an update when left out. */
  public record CustomerInput(String name, @Nullable String website, @Nullable String notes, @Nullable UUID ownerId, @Nullable String email, @Nullable String phone,
      @Nullable String address, @Nullable String industry) {}

  /** probability: the figure in use; ownProbability: one set for this deal, or null when the stage's default applies. */
  public record Opportunity(UUID id, UUID customerId, String customerName, String name, long amountCents,
      @Schema(allowableValues = {"prospecting", "proposal", "negotiation", "won", "lost"}) String stage, @Nullable LocalDate expectedClose, UUID ownerId, String ownerName,
      int probability, @Nullable Integer ownProbability, String lostReason, String notes, @Nullable LocalDate closedOn) {}

  /** A first deal made while converting a lead. */
  public record NewDeal(String name, long amountCents, @Nullable LocalDate expectedClose) {}

  /** noticeDays: how long before the end either side must say it won't renew. renewedFromId: the contract this one renews; renewedById: the one renewing it. */
  public record Contract(UUID id, UUID customerId, String customerName, String title, long valueCents, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn,
      @Schema(allowableValues = {"draft", "active", "expired", "terminated"}) String status, @Nullable UUID opportunityId, @Nullable String opportunityName, String notes,
      boolean autoRenew, int noticeDays, @Nullable UUID renewedFromId, LocalDate createdOn, @Nullable UUID renewedById) {}

  /** notes, autoRenew and noticeDays: kept as they are when left out. */
  public record ContractInput(String title, long valueCents, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, @Nullable String notes, @Nullable Boolean autoRenew,
      @Nullable Integer noticeDays) {}

  public record Owner(UUID id, String name) {}

  public record OnboardingItem(UUID id, UUID customerId, String title, boolean done) {}

  /** weightedCents: open deals, each counted at its probability. */
  public record Pipeline(long prospectingCents, long proposalCents, long negotiationCents, long wonCents, long lostCents, long weightedCents) {}

  private UUID guard() {
    UUID me = access.me();
    access.require(me, Permissions.CRM_MANAGE);
    return me;
  }

  // ---- Leads ---------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Lead> leads() {
    guard();
    return jdbc.sql("select l.id, l.name, l.company, l.email, l.source, l.status, l.owner_id, u.name, l.customer_id, l.created_at::date from crm_leads l join memberships m on m.id = l.owner_id join users u on u.id = m.user_id order by l.created_at desc")
        .query((rs, n) -> new Lead(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getObject(7, UUID.class), rs.getString(8), rs.getObject(9, UUID.class), rs.getObject(10, LocalDate.class))).list();
  }

  @Transactional(readOnly = true)
  public Lead lead(UUID id) {
    return leads().stream().filter(l -> l.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That lead doesn't exist."));
  }

  public List<Lead> addLead(String name, @Nullable String company, @Nullable String email, @Nullable String source) {
    UUID me = guard();
    jdbc.sql("insert into crm_leads (id, tenant_id, name, company, email, source, owner_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), leadName(name), Text.optional(company, 120, COMPANY), Text.email(email), Text.optional(source, 60, SOURCE), me).update();
    return leads();
  }

  private static final String COMPANY = "Keep the company under 120 characters.";
  private static final String SOURCE = "Keep the source under 60 characters.";

  private static String leadName(String name) {
    return Text.required(name, 120, "bad_lead", "Give the lead a name.");
  }

  public List<Lead> updateLead(UUID id, String name, @Nullable String company, @Nullable String email, @Nullable String source, UUID ownerId) {
    guard();
    requireOwner(ownerId);
    if (jdbc.sql("update crm_leads set name = ?, company = ?, email = ?, source = ?, owner_id = ? where id = ?")
        .params(leadName(name), Text.optional(company, 120, COMPANY), Text.email(email), Text.optional(source, 60, SOURCE), ownerId, id).update() == 0) throw ApiException.notFound("That lead doesn't exist.");
    return leads();
  }

  /** Records can only belong to someone who can open them. */
  private void requireOwner(UUID ownerId) {
    if (ownerId == null || !access.activeMember(ownerId) || !access.has(ownerId, Permissions.CRM_MANAGE)) {
      throw ApiException.badRequest("bad_owner", "Choose an owner who can work with customers.");
    }
  }

  /** Who can own a lead, customer or opportunity. */
  @Transactional(readOnly = true)
  public List<Owner> owners() {
    guard();
    return jdbc.sql("select m.id, u.name from memberships m join users u on u.id = m.user_id where m.status = 'active' order by lower(u.name)")
        .query((rs, n) -> new Owner(rs.getObject(1, UUID.class), rs.getString(2))).list().stream().filter(o -> access.has(o.id(), Permissions.CRM_MANAGE)).toList();
  }

  public List<Lead> setLeadStatus(UUID id, String status) {
    guard();
    if (!List.of("new", "contacted", "qualified", "lost").contains(status)) throw ApiException.badRequest("bad_status", "Choose new, contacted, qualified or lost.");
    String current = jdbc.sql("select status from crm_leads where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That lead doesn't exist."));
    if ("converted".equals(current)) throw ApiException.conflict("already_converted", "That lead is already a customer.");
    jdbc.sql("update crm_leads set status = ? where id = ?").params(status, id).update();
    return leads();
  }

  /** A lead added by mistake. One that became a customer stays, as the record of where the customer came from. */
  public List<Lead> deleteLead(UUID id) {
    guard();
    String status = jdbc.sql("select status from crm_leads where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That lead doesn't exist."));
    if ("converted".equals(status)) throw ApiException.conflict("already_converted", "That lead is already a customer, so it stays as a record of where they came from.");
    jdbc.sql("delete from crm_leads where id = ?").param(id).update();
    audit.record("lead.deleted", "crm_lead", id, Map.of());
    return leads();
  }

  /**
   * Turns a lead into a customer: a new one owned by whoever converts it, or an existing one (customerId).
   * The lead becomes a contact there, unless someone with that email already is. A first deal can be made at the same time.
   */
  public Customer convertLead(UUID id, @Nullable UUID existing, @Nullable NewDeal deal) {
    UUID me = guard();
    var lead = leads().stream().filter(l -> l.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That lead doesn't exist."));
    if ("converted".equals(lead.status())) throw ApiException.conflict("already_converted", "That lead is already a customer.");
    UUID customerId;
    String name;
    if (existing != null) {
      var c = customer(existing);
      requireOpen(c);
      customerId = c.id();
      name = c.name();
    } else {
      name = lead.company().isBlank() ? lead.name() : lead.company();
      customerId = createCustomer(name, "", me);
    }
    boolean known = !lead.email().isBlank() && jdbc.sql("select count(*) from crm_contacts where customer_id = ? and lower(email) = lower(?)").params(customerId, lead.email()).query(Integer.class).single() > 0;
    if (!known) {
      boolean first = jdbc.sql("select count(*) from crm_contacts where customer_id = ? and is_main").param(customerId).query(Integer.class).single() == 0;
      jdbc.sql("insert into crm_contacts (id, tenant_id, customer_id, name, email, is_main) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), customerId, lead.name(), lead.email(), first).update();
    }
    jdbc.sql("update crm_leads set status = 'converted', customer_id = ? where id = ?").params(customerId, id).update();
    audit.record("lead.converted", "crm_lead", id, Map.of("customer", name, "existing", existing != null));
    if (deal != null) addOpportunity(customerId, deal.name(), deal.amountCents(), deal.expectedClose());
    return customer(customerId);
  }

  // ---- Customers --------------------------------------------------------------------------------------

  /** Customers in use, or with archived, only the archived ones. */
  @Transactional(readOnly = true)
  public List<Customer> customers(boolean archived) {
    guard();
    return customerQuery("where (c.archived_at is not null) = ? order by lower(c.name)", archived);
  }

  @Transactional(readOnly = true)
  public List<Customer> customers() {
    return customers(false);
  }

  private List<Customer> customerQuery(String where, Object param) {
    return jdbc.sql("""
            select c.id, c.name, c.website, c.notes, c.owner_id, u.name,
                   (select count(*) from crm_opportunities o where o.customer_id = c.id and o.stage in ('prospecting', 'proposal', 'negotiation')),
                   coalesce((select sum(o.amount_cents) from crm_opportunities o where o.customer_id = c.id and o.stage in ('prospecting', 'proposal', 'negotiation')), 0),
                   coalesce((select sum(o.amount_cents) from crm_opportunities o where o.customer_id = c.id and o.stage = 'won'), 0),
                   (select count(*) from crm_onboarding_items i where i.customer_id = c.id and i.done),
                   (select count(*) from crm_onboarding_items i where i.customer_id = c.id), c.created_at::date, c.archived_at is not null,
                   c.email, c.phone, c.address, c.industry,
                   coalesce((select sum(v.total_cents) from crm_invoices v where v.customer_id = c.id and v.status in ('issued', 'paid')), 0),
                   coalesce((select sum(v.total_cents) from crm_invoices v where v.customer_id = c.id and v.status = 'paid'), 0)
            from crm_customers c join memberships m on m.id = c.owner_id join users u on u.id = m.user_id
            """ + " " + where).param(param)
        .query((rs, n) -> new Customer(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6), rs.getInt(7), rs.getLong(8), rs.getLong(9),
            rs.getInt(10), rs.getInt(11), rs.getObject(12, LocalDate.class), rs.getBoolean(13), rs.getString(14), rs.getString(15), rs.getString(16), rs.getString(17),
            rs.getLong(18), rs.getLong(19), rs.getLong(18) - rs.getLong(19))).list();
  }

  /** Nothing new is sold to or agreed with an archived customer. */
  static void requireOpen(Customer c) {
    if (c.archived()) throw ApiException.conflict("customer_archived", c.name() + " is archived. Restore them first.");
  }

  /** Puts away a customer you no longer work with. Their history, deals and contracts stay. */
  public Customer archiveCustomer(UUID id, boolean archived) {
    guard();
    var c = customer(id);
    if (c.archived() == archived) return c;
    if (archived) {
      if (c.openOpportunities() > 0) throw ApiException.conflict("open_deals", "Close or remove " + c.name() + "'s open opportunities first.");
      int active = jdbc.sql("select count(*) from crm_contracts where customer_id = ? and status = 'active' and (ends_on is null or ends_on >= current_date)").param(id).query(Integer.class).single();
      if (active > 0) throw ApiException.conflict("active_contracts", c.name() + " has an active contract. End or terminate it first.");
    }
    jdbc.sql("update crm_customers set archived_at = " + (archived ? "now()" : "null") + " where id = ?").param(id).update();
    audit.record(archived ? "customer.archived" : "customer.restored", "crm_customer", id, Map.of("name", c.name()));
    return customer(id);
  }

  public Customer addCustomer(CustomerInput in) {
    UUID me = guard();
    UUID owner = in.ownerId() == null ? me : in.ownerId();
    if (!owner.equals(me)) requireOwner(owner);
    UUID id = createCustomer(in.name(), in.website(), owner);
    writeContactDetails(id, in.notes(), in.email(), in.phone(), in.address(), in.industry());
    audit.record("customer.created", "crm_customer", id, Map.of("name", in.name().strip()));
    return customer(id);
  }

  /** Notes, email, phone, address and industry, checked and saved. */
  private void writeContactDetails(UUID id, @Nullable String notes, @Nullable String email, @Nullable String phone, @Nullable String address, @Nullable String industry) {
    jdbc.sql("update crm_customers set notes = ?, email = ?, phone = ?, address = ?, industry = ? where id = ?")
        .params(Text.optional(notes, 5000, "Keep the notes under 5,000 characters."), Text.email(email), Text.optional(phone, 40, "Keep the phone number under 40 characters."),
            Text.optional(address, 500, "Keep the address under 500 characters."), Text.optional(industry, 80, "Keep the industry under 80 characters."), id).update();
  }

  public Customer updateCustomer(UUID id, CustomerInput in) {
    guard();
    var before = customer(id);
    UUID ownerId = in.ownerId() == null ? before.ownerId() : in.ownerId();
    requireOwner(ownerId);
    try {
      jdbc.sql("update crm_customers set name = ?, website = ?, owner_id = ? where id = ?")
          .params(Text.required(in.name(), 120, "bad_customer", "Give the customer a name."), Text.optional(in.website(), 200, "Keep the website under 200 characters."), ownerId, id).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("customer_exists", "A customer with that name already exists.");
    }
    writeContactDetails(id, in.notes(), in.email() == null ? before.email() : in.email(), in.phone() == null ? before.phone() : in.phone(),
        in.address() == null ? before.address() : in.address(), in.industry() == null ? before.industry() : in.industry());
    if (!before.ownerId().equals(ownerId)) audit.record("customer.owner_changed", "crm_customer", id, Map.of("from", before.ownerId().toString(), "to", ownerId.toString()));
    return customer(id);
  }

  private UUID createCustomer(String name, @Nullable String website, UUID owner) {
    if (name == null || name.isBlank() || name.strip().length() > 120) throw ApiException.badRequest("bad_customer", "Give the customer a name.");
    UUID id = UUID.randomUUID();
    try {
      jdbc.sql("insert into crm_customers (id, tenant_id, name, website, owner_id) values (?, ?, ?, ?, ?)").params(id, TenantContext.require(), name.strip(), website == null ? "" : website.strip(), owner).update();
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("customer_exists", "A customer with that name already exists.");
    }
    return id;
  }

  @Transactional(readOnly = true)
  public Customer customer(UUID id) {
    guard();
    return customerQuery("where c.id = ?", id).stream().findFirst().orElseThrow(() -> ApiException.notFound("That customer doesn't exist."));
  }

  // ---- Opportunities ----------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Opportunity> opportunities() {
    guard();
    return jdbc.sql("select o.id, o.customer_id, c.name, o.name, o.amount_cents, o.stage, o.expected_close, o.owner_id, u.name, " + PROBABILITY + ", o.probability, o.lost_reason, o.notes, o.closed_on"
            + " from crm_opportunities o join crm_customers c on c.id = o.customer_id join memberships m on m.id = o.owner_id join users u on u.id = m.user_id order by o.expected_close nulls last, lower(o.name)")
        .query((rs, n) -> new Opportunity(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getString(6), rs.getObject(7, LocalDate.class), rs.getObject(8, UUID.class), rs.getString(9),
            rs.getInt(10), rs.getObject(11, Integer.class), rs.getString(12), rs.getString(13), rs.getObject(14, LocalDate.class))).list();
  }

  /** One opportunity, for someone who works in the CRM. */
  @Transactional(readOnly = true)
  public Opportunity opportunityFor(UUID id) {
    guard();
    return opportunity(id);
  }

  @Transactional(readOnly = true)
  public Opportunity opportunity(UUID id) {
    return opportunities().stream().filter(x -> x.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That opportunity doesn't exist."));
  }

  public List<Opportunity> addOpportunity(UUID customerId, String name, long amountCents, @Nullable LocalDate expectedClose) {
    UUID me = guard();
    if (name == null || name.isBlank() || name.strip().length() > 120 || amountCents < 0) throw ApiException.badRequest("bad_opportunity", "Name the opportunity and give its value.");
    requireOpen(customer(customerId));
    jdbc.sql("insert into crm_opportunities (id, tenant_id, customer_id, name, amount_cents, expected_close, owner_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), customerId, name.strip(), amountCents, expectedClose, me).update();
    return opportunities();
  }

  /** probability: null to use the stage's default. */
  public List<Opportunity> updateOpportunity(UUID id, String name, long amountCents, @Nullable LocalDate expectedClose, UUID ownerId, @Nullable Integer probability, @Nullable String notes) {
    guard();
    requireOwner(ownerId);
    if (amountCents < 0) throw ApiException.badRequest("bad_opportunity", "The value can't be negative.");
    if (probability != null && (probability < 0 || probability > 100)) throw ApiException.badRequest("bad_probability", "The chance of winning is between 0 and 100%.");
    if (jdbc.sql("update crm_opportunities set name = ?, amount_cents = ?, expected_close = ?, owner_id = ?, probability = ?, notes = ? where id = ?")
        .params(Text.required(name, 120, "bad_opportunity", "Name the opportunity."), amountCents, expectedClose, ownerId, probability,
            Text.optional(notes, 5000, "Keep the notes under 5,000 characters."), id).update() == 0) throw ApiException.notFound("That opportunity doesn't exist.");
    audit.record("opportunity.updated", "crm_opportunity", id, Map.of("amountCents", amountCents));
    return opportunities();
  }

  /** Losing a deal needs a reason, so the team can learn from it. Reopening a closed deal clears its close. */
  public List<Opportunity> setStage(UUID id, String stage, @Nullable String reason) {
    guard();
    if (!List.of("prospecting", "proposal", "negotiation", "won", "lost").contains(stage)) throw ApiException.badRequest("bad_stage", "Choose a stage from the list.");
    var o = opportunity(id);
    if (o.stage().equals(stage)) return opportunities();
    boolean closing = "won".equals(stage) || "lost".equals(stage);
    String why = "lost".equals(stage) ? Text.required(reason, 300, "bad_reason", "Say why the deal was lost, in under 300 characters.") : "";
    jdbc.sql("update crm_opportunities set stage = ?, lost_reason = ?, closed_on = " + (closing ? "current_date" : "null") + " where id = ?").params(stage, why, id).update();
    audit.record("opportunity." + stage, "crm_opportunity", id, Map.of("name", o.name(), "amountCents", o.amountCents()));
    if ("won".equals(stage)) onWon(opportunity(id));
    return opportunities();
  }

  public List<Opportunity> setStage(UUID id, String stage) {
    return setStage(id, stage, null);
  }

  /** A deal entered by mistake. One with a contract stays, since the contract came from it. Its quotes go with it. */
  public List<Opportunity> deleteOpportunity(UUID id) {
    guard();
    var o = opportunity(id);
    if (jdbc.sql("select count(*) from crm_contracts where opportunity_id = ?").param(id).query(Integer.class).single() > 0) {
      throw ApiException.conflict("has_contract", "A contract came from this opportunity, so it stays. Mark it lost instead.");
    }
    jdbc.sql("delete from crm_opportunities where id = ?").param(id).update();
    audit.record("opportunity.deleted", "crm_opportunity", id, Map.of("name", o.name(), "amountCents", o.amountCents()));
    return opportunities();
  }

  private void onWon(Opportunity o) {
    boolean has = jdbc.sql("select count(*) from crm_contracts where opportunity_id = ?").param(o.id()).query(Integer.class).single() > 0;
    if (!has) {
      jdbc.sql("insert into crm_contracts (id, tenant_id, customer_id, opportunity_id, title, value_cents) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), o.customerId(), o.id(), o.name() + " contract", o.amountCents()).update();
    } else {
      // won again after reopening: a contract still in draft follows the deal's value
      jdbc.sql("update crm_contracts set value_cents = ? where opportunity_id = ? and status = 'draft'").params(o.amountCents(), o.id()).update();
    }
    boolean started = jdbc.sql("select count(*) from crm_onboarding_items where customer_id = ?").param(o.customerId()).query(Integer.class).single() > 0;
    if (!started) {
      for (int i = 0; i < ONBOARDING_STEPS.size(); i++) {
        jdbc.sql("insert into crm_onboarding_items (id, tenant_id, customer_id, title, position) values (?, ?, ?, ?, ?)").params(UUID.randomUUID(), TenantContext.require(), o.customerId(), ONBOARDING_STEPS.get(i), i).update();
      }
    }
  }

  @Transactional(readOnly = true)
  public Pipeline pipeline() {
    guard();
    var sums = jdbc.sql("select stage, sum(amount_cents) from crm_opportunities group by stage").query((rs, n) -> Map.entry(rs.getString(1), rs.getLong(2))).list().stream().collect(java.util.stream.Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    long weighted = jdbc.sql("select coalesce(round(sum(o.amount_cents * " + PROBABILITY + " / 100.0)), 0)::bigint from crm_opportunities o where o.stage in ('prospecting', 'proposal', 'negotiation')").query(Long.class).single();
    return new Pipeline(sums.getOrDefault("prospecting", 0L), sums.getOrDefault("proposal", 0L), sums.getOrDefault("negotiation", 0L), sums.getOrDefault("won", 0L), sums.getOrDefault("lost", 0L), weighted);
  }

  // ---- Contracts and onboarding -----------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Contract> contracts() {
    guard();
    return jdbc.sql("""
            select k.id, k.customer_id, c.name, k.title, k.value_cents, k.starts_on, k.ends_on,
                   case when k.status = 'active' and k.ends_on < current_date then 'expired' else k.status end,
                   k.opportunity_id, o.name, k.notes, k.auto_renew, k.notice_days, k.renewed_from, k.created_at::date,
                   (select r.id from crm_contracts r where r.renewed_from = k.id order by r.created_at limit 1)
            from crm_contracts k join crm_customers c on c.id = k.customer_id left join crm_opportunities o on o.id = k.opportunity_id order by lower(k.title)""")
        .query((rs, n) -> new Contract(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getObject(6, LocalDate.class),
            rs.getObject(7, LocalDate.class), rs.getString(8), rs.getObject(9, UUID.class), rs.getString(10), rs.getString(11), rs.getBoolean(12), rs.getInt(13),
            rs.getObject(14, UUID.class), rs.getObject(15, LocalDate.class), rs.getObject(16, UUID.class))).list();
  }

  @Transactional(readOnly = true)
  public Contract contract(UUID id) {
    return contracts().stream().filter(k -> k.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That contract doesn't exist."));
  }

  /**
   * A new draft continuing an active or ended contract: the same customer, title, value and terms, starting the
   * day after it ends and lasting as long. Each contract is renewed once.
   */
  public Contract renewContract(UUID id) {
    guard();
    var k = contract(id);
    if (!List.of("active", "expired").contains(k.status())) throw ApiException.conflict("not_active", "Only an active or ended contract can be renewed.");
    if (k.startsOn() == null || k.endsOn() == null) throw ApiException.badRequest("bad_dates", "The contract needs a start and an end date to be renewed.");
    if (k.renewedById() != null) throw ApiException.conflict("already_renewed", "This contract has already been renewed.");
    requireOpen(customer(k.customerId()));
    LocalDate starts = k.endsOn().plusDays(1);
    LocalDate ends = starts.plusDays(java.time.temporal.ChronoUnit.DAYS.between(k.startsOn(), k.endsOn()));
    UUID made = UUID.randomUUID();
    jdbc.sql("""
        insert into crm_contracts (id, tenant_id, customer_id, opportunity_id, title, value_cents, starts_on, ends_on, notes, auto_renew, notice_days, renewed_from)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(made, TenantContext.require(), k.customerId(), k.opportunityId(), k.title(), k.valueCents(), starts, ends, k.notes(), k.autoRenew(), k.noticeDays(), id).update();
    audit.record("contract.renewed", "crm_contract", id, Map.of("into", made.toString()));
    return contract(made);
  }

  /** A contract that didn't come from a won opportunity. It starts as a draft. */
  public List<Contract> addContract(UUID customerId, ContractInput in) {
    guard();
    requireOpen(customer(customerId));
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into crm_contracts (id, tenant_id, customer_id, title, value_cents, starts_on, ends_on, notes, auto_renew, notice_days) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), customerId, contractTitle(in.title(), in.valueCents(), in.startsOn(), in.endsOn()), in.valueCents(), in.startsOn(), in.endsOn(),
            contractNotes(in.notes()), Boolean.TRUE.equals(in.autoRenew()), noticeDays(in.noticeDays(), 30)).update();
    audit.record("contract.created", "crm_contract", id, Map.of("valueCents", in.valueCents()));
    return contracts();
  }

  public List<Contract> updateContract(UUID id, ContractInput in) {
    guard();
    String clean = contractTitle(in.title(), in.valueCents(), in.startsOn(), in.endsOn());
    String status = contractStatus(id);
    if ("active".equals(status) && (in.startsOn() == null || in.endsOn() == null)) throw ApiException.badRequest("bad_dates", "An active contract needs a start and an end date.");
    var before = contract(id);
    jdbc.sql("update crm_contracts set title = ?, value_cents = ?, starts_on = ?, ends_on = ?, notes = ?, auto_renew = ?, notice_days = ? where id = ?")
        .params(clean, in.valueCents(), in.startsOn(), in.endsOn(), in.notes() == null ? before.notes() : contractNotes(in.notes()),
            in.autoRenew() == null ? before.autoRenew() : in.autoRenew(), noticeDays(in.noticeDays(), before.noticeDays()), id).update();
    audit.record("contract.updated", "crm_contract", id, Map.of("valueCents", in.valueCents()));
    return contracts();
  }

  private static String contractNotes(@Nullable String notes) {
    return Text.optional(notes, 5000, "Keep the notes under 5,000 characters.");
  }

  private static int noticeDays(@Nullable Integer days, int otherwise) {
    int d = days == null ? otherwise : days;
    if (d < 0 || d > 365) throw ApiException.badRequest("bad_notice", "The notice period is from 0 to 365 days.");
    return d;
  }

  private static String contractTitle(String title, long valueCents, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {
    if (valueCents < 0) throw ApiException.badRequest("bad_contract", "The value can't be negative.");
    if (startsOn != null && endsOn != null && endsOn.isBefore(startsOn)) throw ApiException.badRequest("bad_dates", "The end date is before the start date.");
    return Text.required(title, 160, "bad_contract", "Give the contract a title under 160 characters.");
  }

  /** The stored status of a contract that can still change. */
  private String contractStatus(UUID id) {
    String current = jdbc.sql("select status from crm_contracts where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That contract doesn't exist."));
    if ("terminated".equals(current)) throw ApiException.conflict("terminated", "A terminated contract can't change.");
    return current;
  }

  public List<Contract> setContract(UUID id, String status, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {
    guard();
    if (!List.of("active", "terminated").contains(status)) throw ApiException.badRequest("bad_status", "Choose active or terminated.");
    if ("active".equals(status) && (startsOn == null || endsOn == null || endsOn.isBefore(startsOn))) throw ApiException.badRequest("bad_dates", "Give start and end dates, with the end after the start.");
    contractStatus(id);
    if ("active".equals(status)) jdbc.sql("update crm_contracts set status = 'active', starts_on = ?, ends_on = ? where id = ?").params(startsOn, endsOn, id).update();
    else jdbc.sql("update crm_contracts set status = 'terminated' where id = ?").param(id).update();
    audit.record("contract." + status, "crm_contract", id, Map.of());
    targets.onContract(id, status);
    return contracts();
  }

  /** Only a draft can be removed: anything once agreed stays on record. Its files go with it. */
  public List<Contract> deleteContract(UUID id) {
    guard();
    String status = jdbc.sql("select status from crm_contracts where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That contract doesn't exist."));
    if (!"draft".equals(status)) throw ApiException.conflict("not_draft", "Only a draft contract can be removed. Terminate it instead.");
    files.deleteAllFor("contract", id);
    jdbc.sql("delete from crm_contracts where id = ?").param(id).update();
    audit.record("contract.deleted", "crm_contract", id, Map.of());
    return contracts();
  }

  @Transactional(readOnly = true)
  public List<OnboardingItem> onboarding(UUID customerId) {
    guard();
    return jdbc.sql("select id, customer_id, title, done from crm_onboarding_items where customer_id = ? order by position").param(customerId)
        .query((rs, n) -> new OnboardingItem(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getBoolean(4))).list();
  }

  public List<OnboardingItem> tick(UUID itemId, boolean done) {
    guard();
    UUID customer = jdbc.sql("select customer_id from crm_onboarding_items where id = ?").param(itemId).query(UUID.class).optional().orElseThrow(() -> ApiException.notFound("That step doesn't exist."));
    jdbc.sql("update crm_onboarding_items set done = ? where id = ?").params(done, itemId).update();
    return onboarding(customer);
  }

  public List<OnboardingItem> addOnboarding(UUID customerId, String title) {
    guard();
    customer(customerId);
    jdbc.sql("insert into crm_onboarding_items (id, tenant_id, customer_id, title, position) select ?, ?, ?, ?, coalesce(max(position), -1) + 1 from crm_onboarding_items where customer_id = ?")
        .params(UUID.randomUUID(), TenantContext.require(), customerId, Text.required(title, 160, "bad_step", "Give the step a title under 160 characters."), customerId).update();
    return onboarding(customerId);
  }

  public List<OnboardingItem> deleteOnboarding(UUID customerId, UUID itemId) {
    guard();
    if (jdbc.sql("delete from crm_onboarding_items where id = ? and customer_id = ?").params(itemId, customerId).update() == 0) throw ApiException.notFound("That step doesn't exist.");
    return onboarding(customerId);
  }
}
