package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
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
  private final JdbcClient jdbc;
  private final Access access;
  private final AuditLog audit;

  Crm(JdbcClient jdbc, Access access, AuditLog audit) {
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
  }

  public record Lead(UUID id, String name, String company, String email, String source,
      @Schema(allowableValues = {"new", "contacted", "qualified", "lost", "converted"}) String status, String ownerName, @Nullable UUID customerId) {}

  public record Customer(UUID id, String name, String website, String ownerName, int openOpportunities, long wonCents, int onboardingDone, int onboardingTotal) {}

  public record Opportunity(UUID id, UUID customerId, String customerName, String name, long amountCents,
      @Schema(allowableValues = {"prospecting", "proposal", "negotiation", "won", "lost"}) String stage, @Nullable LocalDate expectedClose, String ownerName) {}

  public record Contract(UUID id, UUID customerId, String customerName, String title, long valueCents, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn,
      @Schema(allowableValues = {"draft", "active", "expired", "terminated"}) String status) {}

  public record OnboardingItem(UUID id, UUID customerId, String title, boolean done) {}

  public record Pipeline(long prospectingCents, long proposalCents, long negotiationCents, long wonCents, long lostCents) {}

  private UUID guard() {
    UUID me = access.me();
    access.require(me, Permissions.CRM_MANAGE);
    return me;
  }

  // ---- Leads ---------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Lead> leads() {
    guard();
    return jdbc.sql("select l.id, l.name, l.company, l.email, l.source, l.status, u.name, l.customer_id from crm_leads l join memberships m on m.id = l.owner_id join users u on u.id = m.user_id order by l.created_at desc")
        .query((rs, n) -> new Lead(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getObject(8, UUID.class))).list();
  }

  public List<Lead> addLead(String name, @Nullable String company, @Nullable String email, @Nullable String source) {
    UUID me = guard();
    if (name == null || name.isBlank() || name.strip().length() > 120) throw ApiException.badRequest("bad_lead", "Give the lead a name.");
    jdbc.sql("insert into crm_leads (id, tenant_id, name, company, email, source, owner_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), name.strip(), company == null ? "" : company.strip(), email == null ? "" : email.strip(), source == null ? "" : source.strip(), me).update();
    return leads();
  }

  public List<Lead> setLeadStatus(UUID id, String status) {
    guard();
    if (!List.of("new", "contacted", "qualified", "lost").contains(status)) throw ApiException.badRequest("bad_status", "Choose new, contacted, qualified or lost.");
    String current = jdbc.sql("select status from crm_leads where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That lead doesn't exist."));
    if ("converted".equals(current)) throw ApiException.conflict("already_converted", "That lead is already a customer.");
    jdbc.sql("update crm_leads set status = ? where id = ?").params(status, id).update();
    return leads();
  }

  /** Turns a lead into a customer owned by whoever converts it. */
  public Customer convertLead(UUID id) {
    UUID me = guard();
    var lead = leads().stream().filter(l -> l.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That lead doesn't exist."));
    if ("converted".equals(lead.status())) throw ApiException.conflict("already_converted", "That lead is already a customer.");
    String name = lead.company().isBlank() ? lead.name() : lead.company();
    UUID customerId = createCustomer(name, "", me);
    jdbc.sql("update crm_leads set status = 'converted', customer_id = ? where id = ?").params(customerId, id).update();
    audit.record("lead.converted", "crm_lead", id, Map.of("customer", name));
    return customer(customerId);
  }

  // ---- Customers --------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Customer> customers() {
    guard();
    return jdbc.sql("""
            select c.id, c.name, c.website, u.name,
                   (select count(*) from crm_opportunities o where o.customer_id = c.id and o.stage in ('prospecting', 'proposal', 'negotiation')),
                   coalesce((select sum(o.amount_cents) from crm_opportunities o where o.customer_id = c.id and o.stage = 'won'), 0),
                   (select count(*) from crm_onboarding_items i where i.customer_id = c.id and i.done),
                   (select count(*) from crm_onboarding_items i where i.customer_id = c.id)
            from crm_customers c join memberships m on m.id = c.owner_id join users u on u.id = m.user_id order by lower(c.name)""")
        .query((rs, n) -> new Customer(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getInt(5), rs.getLong(6), rs.getInt(7), rs.getInt(8))).list();
  }

  public Customer addCustomer(String name, @Nullable String website) {
    UUID me = guard();
    return customer(createCustomer(name, website, me));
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

  private Customer customer(UUID id) {
    return customers().stream().filter(c -> c.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That customer doesn't exist."));
  }

  // ---- Opportunities ----------------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Opportunity> opportunities() {
    guard();
    return jdbc.sql("select o.id, o.customer_id, c.name, o.name, o.amount_cents, o.stage, o.expected_close, u.name from crm_opportunities o join crm_customers c on c.id = o.customer_id join memberships m on m.id = o.owner_id join users u on u.id = m.user_id order by o.expected_close nulls last, lower(o.name)")
        .query((rs, n) -> new Opportunity(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getString(6), rs.getObject(7, LocalDate.class), rs.getString(8))).list();
  }

  public List<Opportunity> addOpportunity(UUID customerId, String name, long amountCents, @Nullable LocalDate expectedClose) {
    UUID me = guard();
    if (name == null || name.isBlank() || name.strip().length() > 120 || amountCents < 0) throw ApiException.badRequest("bad_opportunity", "Name the opportunity and give its value.");
    customer(customerId);
    jdbc.sql("insert into crm_opportunities (id, tenant_id, customer_id, name, amount_cents, expected_close, owner_id) values (?, ?, ?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), customerId, name.strip(), amountCents, expectedClose, me).update();
    return opportunities();
  }

  public List<Opportunity> setStage(UUID id, String stage) {
    guard();
    if (!List.of("prospecting", "proposal", "negotiation", "won", "lost").contains(stage)) throw ApiException.badRequest("bad_stage", "Choose a stage from the list.");
    var o = opportunities().stream().filter(x -> x.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That opportunity doesn't exist."));
    if (o.stage().equals(stage)) return opportunities();
    jdbc.sql("update crm_opportunities set stage = ? where id = ?").params(stage, id).update();
    audit.record("opportunity." + stage, "crm_opportunity", id, Map.of("name", o.name(), "amountCents", o.amountCents()));
    if ("won".equals(stage)) onWon(o);
    return opportunities();
  }

  private void onWon(Opportunity o) {
    boolean has = jdbc.sql("select count(*) from crm_contracts where opportunity_id = ?").param(o.id()).query(Integer.class).single() > 0;
    if (!has) {
      jdbc.sql("insert into crm_contracts (id, tenant_id, customer_id, opportunity_id, title, value_cents) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), o.customerId(), o.id(), o.name() + " contract", o.amountCents()).update();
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
    return new Pipeline(sums.getOrDefault("prospecting", 0L), sums.getOrDefault("proposal", 0L), sums.getOrDefault("negotiation", 0L), sums.getOrDefault("won", 0L), sums.getOrDefault("lost", 0L));
  }

  // ---- Contracts and onboarding -----------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Contract> contracts() {
    guard();
    return jdbc.sql("""
            select k.id, k.customer_id, c.name, k.title, k.value_cents, k.starts_on, k.ends_on,
                   case when k.status = 'active' and k.ends_on < current_date then 'expired' else k.status end
            from crm_contracts k join crm_customers c on c.id = k.customer_id order by lower(k.title)""")
        .query((rs, n) -> new Contract(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getObject(6, LocalDate.class), rs.getObject(7, LocalDate.class), rs.getString(8))).list();
  }

  public List<Contract> setContract(UUID id, String status, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn) {
    guard();
    if (!List.of("active", "terminated").contains(status)) throw ApiException.badRequest("bad_status", "Choose active or terminated.");
    if ("active".equals(status) && (startsOn == null || endsOn == null || endsOn.isBefore(startsOn))) throw ApiException.badRequest("bad_dates", "Give start and end dates, with the end after the start.");
    String current = jdbc.sql("select status from crm_contracts where id = ?").param(id).query(String.class).optional().orElseThrow(() -> ApiException.notFound("That contract doesn't exist."));
    if ("terminated".equals(current)) throw ApiException.conflict("terminated", "A terminated contract can't change.");
    if ("active".equals(status)) jdbc.sql("update crm_contracts set status = 'active', starts_on = ?, ends_on = ? where id = ?").params(startsOn, endsOn, id).update();
    else jdbc.sql("update crm_contracts set status = 'terminated' where id = ?").param(id).update();
    audit.record("contract." + status, "crm_contract", id, Map.of());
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
}
