package com.companybrain.billing;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A workspace's subscription (ADR 0034). Only an owner subscribes or cancels. The payment provider is
 * called outside any database transaction. Nothing is self-serve until an operator configures a provider:
 * without one, plans are still set by platform admins (p5-04). A provider event is only believed when its
 * HMAC signature checks out. A late payment shows a warning but never locks the workspace.
 */
@Service
public class Billing {
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final PermissionService permissions;
  private final BillingProvider provider;
  private final AuditLog audit;
  private final String webhookSecret;
  private final JsonMapper json = JsonMapper.builder().build();

  Billing(JdbcClient jdbc, TransactionTemplate tx, PermissionService permissions, BillingProvider provider, AuditLog audit,
      @Value("${cb.billing.webhook-secret:}") String webhookSecret) {
    this.jdbc = jdbc;
    this.tx = tx;
    this.permissions = permissions;
    this.provider = provider;
    this.audit = audit;
    this.webhookSecret = webhookSecret == null ? "" : webhookSecret;
  }

  public record PlanInfo(String key, String name, long seatPriceCents, long aiAllowanceCents, boolean selfServe, String summary) {}

  public static final List<PlanInfo> PLANS = List.of(
      new PlanInfo("trial", "Trial", 0, 500, false, "Up to the seats your operator allows. Small AI allowance."),
      new PlanInfo("team", "Team", 800, 1000, true, "Everything in one workspace, per seat per month."),
      new PlanInfo("business", "Business", 1500, 2500, true, "Adds higher AI allowance and priority support, per seat per month."),
      new PlanInfo("enterprise", "Enterprise", 0, 0, false, "Single sign-on, custom roles and your own terms. Talk to us."));

  public record BillingInvoice(UUID id, String description, long amountCents, String status, OffsetDateTime createdAt) {}

  public record BillingStatus(boolean configured, boolean canManage, String plan, @Schema(allowableValues = {"none", "active", "past_due", "cancelled"}) String status, @Nullable Integer seatsBilled,
      int seatsUsed, @Nullable OffsetDateTime currentPeriodEnd, long monthlyCents, List<PlanInfo> plans, List<BillingInvoice> invoices) {}

  private UUID me() {
    var u = CurrentUser.require();
    if (!u.isTenantUser()) throw ApiException.forbidden("You don't have access to this.");
    return u.membershipId();
  }

  private boolean owner(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ROLES_MANAGE);
  }

  public BillingStatus status() {
    UUID me = me();
    if (!permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE)) throw ApiException.forbidden("Billing is for people who manage the workspace.");
    return tx.execute(s -> {
      var acct = jdbc.sql("select status, plan, seats_billed, current_period_end from billing_accounts").query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getObject(3, Integer.class), rs.getObject(4, OffsetDateTime.class)}).optional();
      String tenantPlan = jdbc.sql("select plan from tenants where id = ?").param(TenantContext.require()).query(String.class).single();
      int used = jdbc.sql("select count(*) from memberships where status = 'active' and kind = 'member'").query(Integer.class).single();
      String status = acct.map(a -> (String) a[0]).orElse("none");
      String plan = acct.map(a -> (String) a[1]).filter(p -> p != null).orElse(tenantPlan);
      Integer seats = acct.map(a -> (Integer) a[2]).orElse(null);
      long monthly = PLANS.stream().filter(p -> p.key().equals(plan)).findFirst().map(p -> p.seatPriceCents() * (seats == null ? 0 : seats)).orElse(0L);
      var invoices = jdbc.sql("select id, description, amount_cents, status, created_at from billing_invoices order by created_at desc limit 24")
          .query((rs, n) -> new BillingInvoice(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class))).list();
      return new BillingStatus(provider.enabled(), owner(me), plan, status, seats, used, acct.map(a -> (OffsetDateTime) a[3]).orElse(null), monthly, PLANS, invoices);
    });
  }

  public BillingStatus subscribe(String plan, int seats) {
    UUID me = me();
    if (!owner(me)) throw ApiException.forbidden("Only an owner can change the subscription.");
    if (!provider.enabled()) throw ApiException.conflict("billing_not_configured", "Billing isn't set up on this install. Ask your operator to set the plan.");
    var chosen = PLANS.stream().filter(p -> p.key().equals(plan) && p.selfServe()).findFirst().orElseThrow(() -> ApiException.badRequest("bad_plan", "Choose Team or Business. For Enterprise, talk to us."));
    var u = CurrentUser.require();
    // 1. read what the call needs, in a short transaction
    var prep = tx.execute(s -> {
      int used = jdbc.sql("select count(*) from memberships where status = 'active' and kind = 'member'").query(Integer.class).single();
      String customer = jdbc.sql("select provider_customer_id from billing_accounts").query(String.class).optional().orElse(null);
      String name = jdbc.sql("select name from tenants where id = ?").param(TenantContext.require()).query(String.class).single();
      return new Object[] {used, customer, name, TenantContext.require().toString()};
    });
    int used = (Integer) prep[0];
    if (seats < Math.max(1, used) || seats > 100_000) throw ApiException.badRequest("bad_seats", "Buy at least as many seats as you have active people (" + used + ").");
    // 2. call the provider, outside any transaction
    String customer = (String) prep[1];
    if (customer == null) customer = provider.createCustomer((String) prep[2], u.email(), (String) prep[3]);
    var sub = provider.subscribe(customer, chosen.key(), seats);
    String customerId = customer;
    // 3. record the result
    tx.executeWithoutResult(s -> {
      jdbc.sql("""
          insert into billing_accounts (tenant_id, provider_customer_id, provider_subscription_id, plan, status, seats_billed, current_period_end, updated_at)
          values (?, ?, ?, ?, ?, ?, ?, now())
          on conflict (tenant_id) do update set provider_customer_id = excluded.provider_customer_id, provider_subscription_id = excluded.provider_subscription_id, plan = excluded.plan,
            status = excluded.status, seats_billed = excluded.seats_billed, current_period_end = excluded.current_period_end, updated_at = now()""")
          .params(TenantContext.require(), customerId, sub.id(), chosen.key(), normalise(sub.status()), seats, sub.currentPeriodEnd()).update();
      jdbc.sql("update tenants set plan = ?, seat_limit = ? where id = ?").params(chosen.key(), seats, TenantContext.require()).update();
      audit.record("billing.subscribed", "billing", chosen.key(), Map.of("seats", seats));
    });
    return status();
  }

  public BillingStatus cancel() {
    UUID me = me();
    if (!owner(me)) throw ApiException.forbidden("Only an owner can change the subscription.");
    String sub = tx.execute(s -> jdbc.sql("select provider_subscription_id from billing_accounts where status in ('active', 'past_due')").query(String.class).optional().orElse(null));
    if (sub == null) throw ApiException.conflict("no_subscription", "There is no active subscription to cancel.");
    if (provider.enabled()) provider.cancel(sub);
    tx.executeWithoutResult(s -> {
      markCancelled();
      audit.record("billing.cancelled", "billing", sub, Map.of());
    });
    return status();
  }

  private void markCancelled() {
    jdbc.sql("update billing_accounts set status = 'cancelled', updated_at = now()").update();
    jdbc.sql("update tenants set plan = 'trial' where id = ?").param(TenantContext.require()).update();
  }

  private static String normalise(String s) {
    return switch (s == null ? "" : s) {
      case "past_due", "unpaid" -> "past_due";
      case "cancelled", "canceled" -> "cancelled";
      default -> "active";
    };
  }

  // ---- Provider webhooks ------------------------------------------------------------------------------

  /** Verifies the signature (hex HMAC-SHA256 of the raw body) and applies the event. */
  public void webhook(String body, @Nullable String signature) {
    if (webhookSecret.isBlank()) throw ApiException.notFound("Not found.");
    if (!validSignature(body, signature)) throw ApiException.forbidden("The signature does not match.");
    JsonNode event = json.readTree(body);
    String id = event.path("id").asString("");
    String type = event.path("type").asString("");
    JsonNode data = event.path("data");
    if (id.isBlank()) throw ApiException.badRequest("bad_event", "The event has no id.");
    tx.executeWithoutResult(s -> {
      switch (type) {
        case "invoice.paid" -> jdbc.sql("insert into billing_invoices (id, tenant_id, provider_event_id, description, amount_cents) values (?, ?, ?, ?, ?) on conflict (tenant_id, provider_event_id) do nothing")
            .params(UUID.randomUUID(), TenantContext.require(), id, data.path("description").asString(""), data.path("amountCents").asLong(0)).update();
        case "subscription.updated" -> {
          String status = normalise(data.path("status").asString("active"));
          jdbc.sql("update billing_accounts set status = ?, updated_at = now() where status <> 'cancelled' or ? = 'active'").params(status, status).update();
          audit.recordAs("system", null, "Payment provider", "billing.subscription_" + status, "billing", id, Map.of());
        }
        case "subscription.cancelled" -> {
          markCancelled();
          audit.recordAs("system", null, "Payment provider", "billing.cancelled", "billing", id, Map.of());
        }
        default -> { /* unknown events are acknowledged and ignored */ }
      }
    });
  }

  boolean validSignature(String body, @Nullable String signature) {
    if (signature == null || signature.isBlank()) return false;
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      byte[] expected = HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8))).getBytes(StandardCharsets.UTF_8);
      return MessageDigest.isEqual(expected, signature.strip().toLowerCase().getBytes(StandardCharsets.UTF_8));
    } catch (java.security.GeneralSecurityException e) {
      return false;
    }
  }
}
