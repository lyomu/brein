package com.companybrain.billing;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.identity.SecretBox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.AccessStates;
import com.companybrain.tenancy.Entitlements;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A workspace's subscription (ADR 0034, ADR 0049). Only an owner subscribes, changes seats or cancels. The payment
 * provider (Paystack or Stripe, decision d-14; a small REST stand-in for tests) is chosen per install and always called
 * outside a database transaction. With Paystack or Stripe the owner pays on the provider's page and the subscription
 * starts when its signed event arrives; nothing is believed before that. Without a provider, plans are still set by
 * platform admins (p5-04). Plans come from the platform's catalogue (ADR 0041), priced per seat per month in the
 * install's billing currency; a year costs {@code cb.billing.yearly-months} months. A failed payment starts the
 * late-payment steps in {@link AccessStates}; paying restores full access at once. Cancelling keeps the paid period.
 */
@Service
public class Billing {
  private static final Logger log = LoggerFactory.getLogger(Billing.class);
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final PermissionService permissions;
  private final Map<String, BillingProvider> providers = new HashMap<>();
  private final BillingProvider provider;
  private final AuditLog audit;
  private final Entitlements entitlements;
  private final AccessStates access;
  private final SecretBox box;
  private final CbProperties props;
  private final String currency;
  private final int yearlyMonths;
  private final boolean sweep;

  Billing(JdbcClient jdbc, TransactionTemplate tx, PermissionService permissions, List<BillingProvider> all, AuditLog audit,
      Entitlements entitlements, AccessStates access, SecretBox box, CbProperties props,
      @Value("${cb.billing.provider:}") String chosen, @Value("${cb.billing.currency:USD}") String currency,
      @Value("${cb.billing.yearly-months:12}") int yearlyMonths, @Value("${cb.billing.payment-steps:true}") boolean sweep) {
    this.entitlements = entitlements;
    this.access = access;
    this.jdbc = jdbc;
    this.tx = tx;
    this.permissions = permissions;
    this.audit = audit;
    this.box = box;
    this.props = props;
    this.currency = currency == null || currency.isBlank() ? "USD" : currency.strip().toUpperCase();
    this.yearlyMonths = Math.max(1, Math.min(12, yearlyMonths));
    this.sweep = sweep;
    for (var p : all) providers.put(p.key(), p);
    this.provider = pick(chosen == null ? "" : chosen.strip().toLowerCase());
  }

  /** The configured one; with none named, the first that has keys, Paystack before Stripe before the stand-in. */
  private BillingProvider pick(String chosen) {
    if (!chosen.isBlank()) {
      var p = providers.get(chosen);
      if (p == null) throw new IllegalStateException("cb.billing.provider must be paystack, stripe or rest, not " + chosen);
      return p;
    }
    for (String k : List.of("paystack", "stripe", "rest")) {
      var p = providers.get(k);
      if (p != null && p.enabled()) return p;
    }
    return providers.get("rest");
  }

  public record PlanInfo(String key, String name, long seatPriceCents, long aiAllowanceCents, boolean selfServe, String summary) {}

  /** The plans on offer, from the catalogue, without archived ones. */
  List<PlanInfo> plans() {
    return entitlements.plans().stream().filter(p -> !p.archived())
        .map(p -> new PlanInfo(p.key(), p.name(), p.seatPriceCents(), p.aiAllowanceMicros() == null ? 0 : p.aiAllowanceMicros() / 10_000, p.selfServe(), p.summary()))
        .toList();
  }

  public record BillingInvoice(UUID id, String description, long amountCents, String currency, String status, OffsetDateTime createdAt,
      @Nullable String invoiceUrl) {}

  public record BillingContact(@Nullable String email, @Nullable String name, @Nullable String address, @Nullable String country, @Nullable String taxId) {}

  public record BillingStatus(boolean configured, boolean canManage, @Schema(allowableValues = {"paystack", "stripe", "rest"}) @Nullable String provider,
      boolean hostedCheckout, String currency, int yearlyMonths, String plan,
      @Schema(allowableValues = {"none", "active", "past_due", "cancelled"}) String status, @Schema(allowableValues = {"month", "year"}) String interval,
      boolean cancelAtPeriodEnd, @Nullable Integer seatsBilled, int seatsUsed, @Nullable OffsetDateTime currentPeriodEnd, long monthlyCents,
      @Nullable String paymentMethod, BillingContact contact, @Nullable String pendingPlan, List<PlanInfo> plans, List<BillingInvoice> invoices,
      @Schema(allowableValues = {"none", "reminders", "read_only", "suspended"}) String paymentStage, @Nullable Integer paymentDay) {}

  /** Where to send the owner to pay, or null when the subscription changed straight away. */
  public record CheckoutResult(@Nullable String url, BillingStatus status) {}

  public record ManageLink(String url) {}

  private UUID me() {
    var u = CurrentUser.require();
    if (!u.isTenantUser()) throw ApiException.forbidden("You don't have access to this.");
    return u.membershipId();
  }

  private boolean owner(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ROLES_MANAGE);
  }

  private void requireOwner() {
    if (!owner(me())) throw ApiException.forbidden("Only an owner can change the subscription.");
  }

  private void requireProvider() {
    if (!provider.enabled()) throw ApiException.conflict("billing_not_configured", "Billing isn't set up on this install. Ask your operator to set the plan.");
  }

  /** What one seat costs for one interval, in the smallest unit of the billing currency. */
  private long seatAmount(PlanInfo plan, String interval) {
    return plan.seatPriceCents() * ("year".equals(interval) ? yearlyMonths : 1);
  }

  private PlanInfo selfServe(String plan) {
    return plans().stream().filter(p -> p.key().equals(plan) && p.selfServe()).findFirst()
        .orElseThrow(() -> ApiException.badRequest("bad_plan", "Choose Team or Business. For Enterprise, talk to us."));
  }

  private static String interval(@Nullable String interval) {
    if (interval == null || interval.isBlank() || interval.equals("month")) return "month";
    if (interval.equals("year")) return "year";
    throw ApiException.badRequest("bad_interval", "Choose monthly or yearly.");
  }

  private int activePeople() {
    return jdbc.sql("select count(*) from memberships where status = 'active' and kind = 'member'").query(Integer.class).single();
  }

  private void checkSeats(int seats, int used) {
    if (seats < Math.max(1, used) || seats > 100_000) throw ApiException.badRequest("bad_seats", "Buy at least as many seats as you have active people (" + used + ").");
  }

  // ---- reading ----------------------------------------------------------------------------------------

  private record Account(String status, @Nullable String plan, @Nullable Integer seats, @Nullable OffsetDateTime periodEnd, @Nullable String provider,
      String interval, boolean cancelAtPeriodEnd, @Nullable String customerId, @Nullable String subscriptionId, @Nullable String planCode,
      @Nullable String token, @Nullable String authorizationSealed, @Nullable String card, BillingContact contact, @Nullable String pendingPlan,
      @Nullable Integer pendingSeats) {}

  private java.util.Optional<Account> account() {
    return jdbc.sql("""
        select status, plan, seats_billed, current_period_end, provider, billing_interval, cancel_at_period_end, provider_customer_id,
               provider_subscription_id, provider_plan_code, provider_token, provider_authorization_sealed, card_summary,
               billing_email, billing_name, billing_address, billing_country, tax_id, pending_plan, pending_seats
          from billing_accounts""")
        .query((rs, n) -> new Account(rs.getString(1), rs.getString(2), rs.getObject(3, Integer.class), rs.getObject(4, OffsetDateTime.class),
            rs.getString(5), rs.getString(6), rs.getBoolean(7), rs.getString(8), rs.getString(9), rs.getString(10), rs.getString(11), rs.getString(12),
            rs.getString(13), new BillingContact(rs.getString(14), rs.getString(15), rs.getString(16), rs.getString(17), rs.getString(18)),
            rs.getString(19), rs.getObject(20, Integer.class)))
        .optional();
  }

  public BillingStatus status() {
    UUID me = me();
    if (!permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE)) throw ApiException.forbidden("Billing is for people who manage the workspace.");
    return tx.execute(s -> {
      var acct = account();
      var t = jdbc.sql("select plan, seat_price_cents from tenants where id = ?").param(TenantContext.require())
          .query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, Long.class)}).single();
      String tenantPlan = (String) t[0];
      int used = activePeople();
      String status = acct.map(Account::status).orElse("none");
      String plan = acct.map(Account::plan).filter(p -> p != null && !"none".equals(status)).orElse(tenantPlan);
      Integer seats = acct.filter(a -> !"none".equals(a.status())).map(Account::seats).orElse(null);
      // The price the workspace was put on the plan at; a later catalogue change doesn't reach it until it is moved.
      Long price = t[1] != null ? (Long) t[1] : entitlements.plan(plan).map(Entitlements.Plan::seatPriceCents).orElse(0L);
      long monthly = price * (seats == null ? 0 : seats);
      var invoices = jdbc.sql("select id, description, amount_cents, currency, status, created_at, invoice_url from billing_invoices order by created_at desc limit 24")
          .query((rs, n) -> new BillingInvoice(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getString(4), rs.getString(5),
              rs.getObject(6, OffsetDateTime.class), rs.getString(7))).list();
      var payment = access.state(TenantContext.require());
      return new BillingStatus(provider.enabled(), owner(me), acct.map(Account::provider).orElse(provider.enabled() ? provider.key() : null),
          provider.hostedCheckout(), currency, yearlyMonths, plan, status, acct.map(Account::interval).orElse("month"),
          acct.map(Account::cancelAtPeriodEnd).orElse(false), seats, used, acct.map(Account::periodEnd).orElse(null), monthly,
          acct.map(Account::card).orElse(null), acct.map(Account::contact).orElse(new BillingContact(null, null, null, null, null)),
          acct.map(Account::pendingPlan).orElse(null), plans(), invoices, payment.stage(), payment.day());
    });
  }

  // ---- subscribing --------------------------------------------------------------------------------------

  /** The stand-in provider charges at once; kept for installs and tests that use it. */
  public BillingStatus subscribe(String plan, int seats) {
    return checkout(plan, seats, "month").status();
  }

  /**
   * Starts a subscription. With Paystack or Stripe this returns the provider's payment page; the plan changes only when the
   * provider confirms the payment. With the stand-in it changes at once.
   */
  public CheckoutResult checkout(String plan, int seats, @Nullable String chosenInterval) {
    requireOwner();
    requireProvider();
    var chosen = selfServe(plan);
    String interval = interval(chosenInterval);
    var u = CurrentUser.require();
    UUID tenant = TenantContext.require();
    record Prep(int used, @Nullable String customer, String name, String slug, @Nullable String email, String status, @Nullable String accountProvider) {}
    var prep = tx.execute(s -> {
      var acct = account();
      var row = jdbc.sql("select name, slug from tenants where id = ?").param(tenant).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).single();
      return new Prep(activePeople(), acct.map(Account::customerId).orElse(null), row[0], row[1], acct.map(a -> a.contact().email()).orElse(null),
          acct.map(Account::status).orElse("none"), acct.map(Account::provider).orElse(null));
    });
    checkSeats(seats, prep.used());
    if (("active".equals(prep.status()) || "past_due".equals(prep.status())) && provider.hostedCheckout()) {
      throw ApiException.conflict("already_subscribed", "This workspace already has a subscription. Change its seats, or cancel it first.");
    }
    // A customer made by another provider means nothing to this one.
    String customer = provider.key().equals(prep.accountProvider()) ? prep.customer() : null;

    if (provider instanceof RestBillingProvider rest) {
      if (customer == null) customer = rest.createCustomer(prep.name(), u.email(), tenant.toString());
      var sub = rest.subscribe(customer, chosen.key(), seats);
      String customerId = customer;
      tx.executeWithoutResult(s -> {
        upsert(tenant);
        jdbc.sql("""
            update billing_accounts set provider = 'rest', provider_customer_id = ?, provider_subscription_id = ?, plan = ?, status = ?, seats_billed = ?,
              current_period_end = ?, billing_interval = ?, cancel_at_period_end = false, pending_plan = null, pending_seats = null, updated_at = now()""")
            .params(customerId, sub.id(), chosen.key(), normalise(sub.status()), seats, sub.currentPeriodEnd(), interval).update();
        putOnPlan(chosen.key(), seats, chosen.seatPriceCents());
        audit.record("billing.subscribed", "billing", chosen.key(), Map.of("seats", seats));
      });
      entitlements.forget();
      access.liftTrial(tenant); // off the trial: an ended trial's read-only lifts at once
      return new CheckoutResult(null, status());
    }

    String back = props.workspaceUrl(prep.slug()) + "/admin/billing";
    String email = prep.email() != null ? prep.email() : u.email();
    var co = provider.checkout(new BillingProvider.CheckoutRequest(tenant, prep.name(), email, customer, chosen.key(), chosen.name(), seats,
        seatAmount(chosen, interval), currency, interval, back + "?checkout=done", back + "?checkout=cancelled"));
    tx.executeWithoutResult(s -> {
      upsert(tenant);
      jdbc.sql("""
          update billing_accounts set provider = ?, provider_customer_id = coalesce(?, provider_customer_id), provider_plan_code = coalesce(?, provider_plan_code),
            billing_interval = ?, pending_plan = ?, pending_seats = ?, updated_at = now()""")
          .params(provider.key(), co.customerId(), co.planCode(), interval, chosen.key(), seats).update();
      audit.record("billing.checkout_started", "billing", chosen.key(), Map.of("seats", seats, "interval", interval, "provider", provider.key()));
    });
    return new CheckoutResult(co.url(), status());
  }

  private void upsert(UUID tenant) {
    jdbc.sql("insert into billing_accounts (tenant_id) values (?) on conflict (tenant_id) do nothing").param(tenant).update();
  }

  private void putOnPlan(String plan, int seats, long seatPriceCents) {
    jdbc.sql("update tenants set plan = ?, seat_limit = ?, seat_price_cents = ? where id = ?").params(plan, seats, seatPriceCents, TenantContext.require()).update();
  }

  // ---- changing -----------------------------------------------------------------------------------------

  private BillingProvider.Held held(Account a) {
    if (a.subscriptionId() == null || a.plan() == null || a.seats() == null) throw ApiException.conflict("no_subscription", "There is no active subscription.");
    var plan = plans().stream().filter(p -> p.key().equals(a.plan())).findFirst()
        .orElseThrow(() -> ApiException.conflict("bad_plan", "This plan is no longer on offer. Talk to us to change it."));
    return new BillingProvider.Held(a.subscriptionId(), a.customerId(), a.token(), a.authorizationSealed() == null ? null : box.open(a.authorizationSealed()),
        a.contact().email(), plan.key(), plan.name(), a.seats(), seatAmount(plan, a.interval()), currency, a.interval(), a.periodEnd());
  }

  private BillingProvider providerOf(Account a) {
    var p = a.provider() == null ? provider : providers.get(a.provider());
    if (p == null || !p.enabled()) throw ApiException.conflict("billing_not_configured", "The payment provider for this subscription isn't set up on this install any more.");
    return p;
  }

  /** More seats are charged now for the rest of the period; fewer take effect at renewal. */
  public BillingStatus changeSeats(int seats) {
    requireOwner();
    record Prep(Account account, int used) {}
    var prep = tx.execute(s -> new Prep(account().filter(a -> "active".equals(a.status()) || "past_due".equals(a.status()))
        .orElseThrow(() -> ApiException.conflict("no_subscription", "There is no active subscription.")), activePeople()));
    checkSeats(seats, prep.used());
    var a = prep.account();
    if (a.seats() != null && a.seats() == seats) return status();
    var p = providerOf(a);
    var change = p.updateSeats(held(a), seats);
    tx.executeWithoutResult(s -> {
      jdbc.sql("""
          update billing_accounts set seats_billed = ?, provider_subscription_id = ?, provider_plan_code = coalesce(?, provider_plan_code),
            provider_token = coalesce(?, provider_token), updated_at = now()""")
          .params(seats, change.subscriptionId(), change.planCode(), change.token()).update();
      jdbc.sql("update tenants set seat_limit = ? where id = ?").params(seats, TenantContext.require()).update();
      audit.record("billing.seats_changed", "billing", a.subscriptionId(), Map.of("from", a.seats() == null ? 0 : a.seats(), "to", seats,
          "chargedNow", change.proratedCharged(), "plan", a.plan() == null ? "" : a.plan()));
    });
    entitlements.forget();
    return status();
  }

  /** The provider's own page for the card and past invoices. */
  public ManageLink manage() {
    requireOwner();
    var a = tx.execute(s -> account()).orElseThrow(() -> ApiException.conflict("no_subscription", "There is no subscription yet."));
    if (a.customerId() == null) throw ApiException.conflict("no_subscription", "The payment provider hasn't confirmed a payment yet.");
    String slug = tx.execute(s -> jdbc.sql("select slug from tenants where id = ?").param(TenantContext.require()).query(String.class).single());
    String url = providerOf(a).manageUrl(a.customerId(), a.subscriptionId(), props.workspaceUrl(slug) + "/admin/billing");
    if (url == null) throw ApiException.conflict("no_manage_page", "This payment provider has no page for that. Change the card at your next payment.");
    return new ManageLink(url);
  }

  /** Stops renewal; the period already paid for keeps working. With nothing paid for, it ends at once. */
  public BillingStatus cancel() {
    requireOwner();
    var a = tx.execute(s -> account().filter(x -> "active".equals(x.status()) || "past_due".equals(x.status())).orElse(null));
    if (a == null || a.subscriptionId() == null) throw ApiException.conflict("no_subscription", "There is no active subscription to cancel.");
    var p = a.provider() == null ? provider : providers.getOrDefault(a.provider(), provider);
    boolean keepPeriod = p.hostedCheckout() && a.periodEnd() != null && a.periodEnd().isAfter(OffsetDateTime.now()) && "active".equals(a.status());
    if (p.enabled()) {
      if (keepPeriod) p.cancelAtPeriodEnd(held(a));
      else p.cancel(a.subscriptionId());
    }
    tx.executeWithoutResult(s -> {
      if (keepPeriod) jdbc.sql("update billing_accounts set cancel_at_period_end = true, updated_at = now()").update();
      else markCancelled();
      audit.record("billing.cancelled", "billing", a.subscriptionId(), Map.of("atPeriodEnd", keepPeriod));
    });
    return status();
  }

  /** Who the invoices are for. Stripe also asks for this on its checkout page; we keep our copy for receipts. */
  public BillingStatus updateContact(BillingContact c) {
    requireOwner();
    String country = c.country() == null || c.country().isBlank() ? null : c.country().strip().toUpperCase();
    if (country != null && !country.matches("[A-Z]{2}")) throw ApiException.badRequest("bad_country", "Use the two-letter country code, e.g. KE.");
    String email = blank(c.email());
    if (email != null && !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw ApiException.badRequest("bad_email", "That email address doesn't look right.");
    tx.executeWithoutResult(s -> {
      upsert(TenantContext.require());
      jdbc.sql("update billing_accounts set billing_email = ?, billing_name = ?, billing_address = ?, billing_country = ?, tax_id = ?, updated_at = now()")
          .params(email, blank(c.name()), blank(c.address()), country, blank(c.taxId())).update();
      audit.record("billing.contact_updated", "billing", "contact", Map.of());
    });
    return status();
  }

  private static @Nullable String blank(@Nullable String s) {
    return s == null || s.isBlank() ? null : s.strip();
  }

  private void markCancelled() {
    jdbc.sql("update billing_accounts set status = 'cancelled', cancel_at_period_end = false, pending_plan = null, pending_seats = null, updated_at = now()").update();
    jdbc.sql("update tenants set plan = 'trial', seat_price_cents = 0 where id = ?").param(TenantContext.require()).update();
  }

  private static String normalise(@Nullable String s) {
    return switch (s == null ? "" : s) {
      case "past_due", "unpaid", "incomplete" -> "past_due";
      case "cancelled", "canceled", "incomplete_expired" -> "cancelled";
      default -> "active";
    };
  }

  /** Closes subscriptions set to end with their period once the period is over. */
  @Scheduled(cron = "0 20 * * * *", zone = "UTC")
  void endLapsed() {
    if (!sweep) return;
    for (UUID tenant : jdbc.sql("select cb_billing_lapsed()").query(UUID.class).list()) {
      try {
        TenantContext.callAs(tenant, () -> {
          tx.executeWithoutResult(s -> {
            markCancelled();
            audit.recordAs("system", null, "Billing", "billing.ended", "billing", tenant.toString(), Map.of());
          });
          entitlements.forget();
          return null;
        });
      } catch (RuntimeException e) {
        log.warn("Ending a lapsed subscription failed for workspace {}", tenant, e);
      }
    }
  }

  // ---- Provider webhooks ------------------------------------------------------------------------------

  /** The stand-in's events, on the workspace's own address. */
  public void webhook(String body, @Nullable String signature) {
    var rest = providers.get("rest");
    if (!(rest instanceof RestBillingProvider r) || !r.acceptsEvents()) throw ApiException.notFound("Not found.");
    var headers = new HashMap<String, String>();
    if (signature != null) headers.put("x-billing-signature", signature);
    receive(rest, body, headers);
  }

  /** Paystack's and Stripe's events: one address per install, so the workspace is found from the event. */
  public void webhook(String providerKey, String body, Map<String, String> headers) {
    var p = providers.get(providerKey);
    if (p == null || p instanceof RestBillingProvider) throw ApiException.notFound("Not found.");
    receive(p, body, headers);
  }

  private void receive(BillingProvider p, String body, Map<String, String> headers) {
    var e = p.parse(body, headers); // checks the signature first; throws when it is wrong
    if (BillingProvider.Event.IGNORED.equals(e.type())) return;
    UUID tenant = e.tenantId() != null ? e.tenantId()
        : jdbc.sql("select cb_billing_tenant(?, ?, ?, ?)").params(p.key(), e.customerId(), e.subscriptionId(), e.planCode()).query(UUID.class).optional().orElse(null);
    if (tenant == null) {
      log.info("A {} billing event {} names no workspace we know; acknowledged and ignored", p.key(), e.id());
      return;
    }
    if (TenantContext.current().isPresent() && !TenantContext.current().get().equals(tenant)) throw ApiException.forbidden("This event is for another workspace.");
    String outcome = TenantContext.callAs(tenant, () -> {
      String o = tx.execute(s -> apply(p, e, tenant));
      entitlements.forget();
      return o;
    });
    // The late-payment steps change access and may email owners, so they run after the event is stored.
    switch (outcome == null ? "" : outcome) {
      case "past_due" -> access.paymentFailed(tenant);
      case "active" -> access.paymentRecovered(tenant);
      case "subscribed" -> {
        access.liftTrial(tenant);
        access.paymentRecovered(tenant);
      }
      default -> { }
    }
  }

  private String apply(BillingProvider p, BillingProvider.Event e, UUID tenant) {
    upsert(tenant);
    var a = account().orElseThrow();
    // A subscription we already replaced (Paystack, after a seat change) or ended reports on itself; that changes nothing.
    boolean stale = e.subscriptionId() != null && a.subscriptionId() != null && !e.subscriptionId().equals(a.subscriptionId())
        && !BillingProvider.Event.SUBSCRIBED.equals(e.type());
    if (stale) return "";
    String system = "Payment provider";
    switch (e.type()) {
      case BillingProvider.Event.SUBSCRIBED -> {
        String plan = a.pendingPlan() != null ? a.pendingPlan() : a.plan();
        Integer seats = a.pendingSeats() != null ? a.pendingSeats() : a.seats();
        jdbc.sql("""
            update billing_accounts set provider = ?, status = 'active', plan = ?, seats_billed = ?, provider_customer_id = coalesce(?, provider_customer_id),
              provider_subscription_id = coalesce(?, provider_subscription_id), provider_plan_code = coalesce(?, provider_plan_code),
              provider_token = coalesce(?, provider_token), provider_authorization_sealed = coalesce(?, provider_authorization_sealed),
              current_period_end = coalesce(cast(? as timestamptz), current_period_end), cancel_at_period_end = false, pending_plan = null, pending_seats = null, updated_at = now()""")
            .params(p.key(), plan, seats, e.customerId(), e.subscriptionId(), e.planCode(), e.token(), e.authorization() == null ? null : box.seal(e.authorization()),
                e.periodEnd())
            .update();
        if (plan != null && seats != null) {
          long price = plans().stream().filter(x -> x.key().equals(plan)).findFirst().map(PlanInfo::seatPriceCents).orElse(0L);
          putOnPlan(plan, seats, price);
        }
        if (a.subscriptionId() == null || !a.subscriptionId().equals(e.subscriptionId())) {
          audit.recordAs("system", null, system, "billing.subscribed", "billing", plan == null ? "" : plan, Map.of("seats", seats == null ? 0 : seats, "provider", p.key()));
        }
        return a.pendingPlan() != null || !"active".equals(a.status()) ? "subscribed" : "";
      }
      case BillingProvider.Event.PAID -> {
        jdbc.sql("""
            insert into billing_invoices (id, tenant_id, provider_event_id, description, amount_cents, currency, invoice_url, period_end, provider)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (tenant_id, provider_event_id) do nothing""")
            .params(UUID.randomUUID(), tenant, e.id(), e.description(), Math.max(0, e.amount()), e.currency(), e.invoiceUrl(), e.periodEnd(), p.key()).update();
        jdbc.sql("""
            update billing_accounts set provider_customer_id = coalesce(?, provider_customer_id), provider_plan_code = coalesce(?, provider_plan_code),
              provider_authorization_sealed = coalesce(?, provider_authorization_sealed), card_summary = coalesce(?, card_summary),
              current_period_end = greatest(current_period_end, cast(? as timestamptz)), status = case when status = 'past_due' then 'active' else status end, updated_at = now()""")
            .params(e.customerId(), e.planCode(), e.authorization() == null ? null : box.seal(e.authorization()), e.card(), e.periodEnd()).update();
        return "active";
      }
      case BillingProvider.Event.FAILED -> {
        jdbc.sql("update billing_accounts set status = 'past_due', updated_at = now() where status <> 'cancelled'").update();
        audit.recordAs("system", null, system, "billing.invoice_failed", "billing", e.id(), Map.of());
        return "past_due";
      }
      case BillingProvider.Event.UPDATED -> {
        String status = normalise(e.status());
        jdbc.sql("""
            update billing_accounts set status = ?, current_period_end = coalesce(cast(? as timestamptz), current_period_end), seats_billed = coalesce(?, seats_billed),
              cancel_at_period_end = ?, updated_at = now() where status <> 'cancelled' or ? = 'active'""")
            .params(status, e.periodEnd(), e.seats(), e.cancelAtPeriodEnd(), status).update();
        if (e.seats() != null) jdbc.sql("update tenants set seat_limit = ? where id = ?").params(e.seats(), tenant).update();
        audit.recordAs("system", null, system, "billing.subscription_" + status, "billing", e.id(), Map.of());
        if ("cancelled".equals(status)) markCancelled();
        return status;
      }
      case BillingProvider.Event.CANCELLED -> {
        if (e.periodEnd() != null && e.periodEnd().isAfter(OffsetDateTime.now()) && "active".equals(a.status())) {
          // Stops renewing; the paid period runs out first (the hourly sweep closes it).
          jdbc.sql("update billing_accounts set cancel_at_period_end = true, current_period_end = coalesce(current_period_end, cast(? as timestamptz)), updated_at = now()")
              .param(e.periodEnd()).update();
          audit.recordAs("system", null, system, "billing.cancel_scheduled", "billing", e.id(), Map.of());
        } else {
          markCancelled();
          audit.recordAs("system", null, system, "billing.cancelled", "billing", e.id(), Map.of());
        }
        return "";
      }
      default -> {
        return "";
      }
    }
  }
}
