package com.companybrain.mail;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Company domains and the DNS records that let Brain send as them (ADR 0037). Brain shows each
 * record, checks it by asking DNS, and marks the domain verified once every required record passes.
 * It never asks for a change to the domain's main MX record.
 */
@Service
@Transactional
public class MailDomains {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Notifications notifications;
  private final DnsResolver dns;
  private final JsonMapper json;
  private final String brainDomain;
  private static final SecureRandom RANDOM = new SecureRandom();

  MailDomains(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Notifications notifications, DnsResolver dns, JsonMapper json,
      @Value("${cb.mail.brain-domain:mail.brain.example}") String brainDomain) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.notifications = notifications;
    this.dns = dns;
    this.json = json;
    this.brainDomain = brainDomain;
  }

  public record DnsRecord(String type, String host, String value, boolean required, String purpose,
      @Schema(allowableValues = {"ok", "missing", "wrong"}) String status, @Nullable String found) {}

  public record DomainView(UUID id, String domain, @Schema(allowableValues = {"pending", "verified", "broken"}) String status,
      List<DnsRecord> records, @Nullable OffsetDateTime lastChecked, @Nullable OffsetDateTime verifiedAt) {}

  private void requireManager() {
    var me = CurrentUser.require();
    if (!me.isTenantUser() || !permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.ORG_MANAGE))
      throw ApiException.forbidden("Only people who manage the workspace can set up mail domains.");
  }

  /** The records a domain must carry, all unchecked. */
  List<DnsRecord> expected(String domain, String token) {
    var r = new ArrayList<DnsRecord>();
    r.add(new DnsRecord("TXT", "@", "brain-verify=" + token, true, "Proves the company owns the domain", "missing", null));
    r.add(new DnsRecord("TXT", "@", "v=spf1 include:spf." + brainDomain + " ~all", true,
        "Lets Brain send as the domain (merged into an existing SPF record, never a second one)", "missing", null));
    for (int i = 1; i <= 3; i++)
      r.add(new DnsRecord("CNAME", "s" + i + "._domainkey", "s" + i + ".dkim." + brainDomain, true, "DKIM key " + i + ": signs every email", "missing", null));
    r.add(new DnsRecord("MX", "bounce", "feedback." + brainDomain, true, "Return path, so bounces come back to Brain", "missing", null));
    r.add(new DnsRecord("TXT", "_dmarc", "v=DMARC1; p=none; rua=mailto:dmarc@" + brainDomain, false,
        "Reports on who sends as the domain. Only added if there is none; an existing one is kept", "missing", null));
    r.add(new DnsRecord("MX", "inbox", "inbound." + brainDomain, false, "Optional: shared-inbox mail arrives directly, without forwarding", "missing", null));
    return r;
  }

  private static String fqdn(String host, String domain) {
    return "@".equals(host) ? domain : host + "." + domain;
  }

  private static String stripMx(String v) {
    int sp = v.indexOf(' ');
    String s = sp > 0 && Character.isDigit(v.charAt(0)) ? v.substring(sp + 1).strip() : v;
    return s.endsWith(".") ? s.substring(0, s.length() - 1) : s;
  }

  /** Asks DNS about each record. */
  List<DnsRecord> check(String domain, List<DnsRecord> records) {
    var out = new ArrayList<DnsRecord>();
    for (var rec : records) {
      String name = fqdn(rec.host(), domain);
      var seen = dns.lookup(name, rec.type());
      String status = "missing";
      String found = seen.isEmpty() ? null : String.join(" | ", seen);
      switch (rec.type()) {
        case "TXT" -> {
          if (rec.value().startsWith("v=spf1")) {
            var spf = seen.stream().filter(v -> v.startsWith("v=spf1")).findFirst();
            if (spf.isPresent()) {
              boolean has = spf.get().contains("include:spf." + brainDomain);
              status = has ? "ok" : "wrong";
              if (!has) found = spf.get() + "  →  use: " + spf.get().replaceFirst(" [~?+-]all.*$", "") + " include:spf." + brainDomain + " ~all";
            }
          } else if (rec.host().equals("_dmarc")) {
            status = seen.stream().anyMatch(v -> v.startsWith("v=DMARC1")) ? "ok" : "missing";
          } else {
            status = seen.stream().anyMatch(v -> v.equals(rec.value())) ? "ok" : (seen.isEmpty() ? "missing" : "wrong");
          }
        }
        case "CNAME" -> status = seen.stream().anyMatch(v -> v.equalsIgnoreCase(rec.value())) ? "ok" : (seen.isEmpty() ? "missing" : "wrong");
        case "MX" -> status = seen.stream().anyMatch(v -> stripMx(v).equalsIgnoreCase(rec.value())) ? "ok" : (seen.isEmpty() ? "missing" : "wrong");
        default -> status = "missing";
      }
      out.add(new DnsRecord(rec.type(), rec.host(), rec.value(), rec.required(), rec.purpose(), status, found));
    }
    return out;
  }

  private static boolean allRequiredOk(List<DnsRecord> records) {
    return records.stream().filter(DnsRecord::required).allMatch(r -> "ok".equals(r.status()));
  }

  private DomainView view(UUID id) {
    return jdbc.sql("select id, domain, status, records::text, last_checked, verified_at from mail_domains where id = :id").param("id", id)
        .query((rs, n) -> new DomainView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), parse(rs.getString(4)),
            rs.getObject(5, OffsetDateTime.class), rs.getObject(6, OffsetDateTime.class)))
        .optional().orElseThrow(() -> ApiException.notFound("That domain doesn't exist."));
  }

  private List<DnsRecord> parse(String text) {
    return json.readValue(text, new TypeReference<List<DnsRecord>>() {});
  }

  @Transactional(readOnly = true)
  public List<DomainView> list() {
    requireManager();
    return jdbc.sql("select id from mail_domains order by domain").query(UUID.class).list().stream().map(this::view).toList();
  }

  public DomainView add(String domainInput) {
    requireManager();
    String domain = domainInput == null ? "" : domainInput.strip().toLowerCase(Locale.ROOT);
    if (!domain.matches("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$"))
      throw ApiException.badRequest("invalid_domain", "Enter a domain such as example.com.");
    if (jdbc.sql("select count(*) from mail_domains where domain = :d").param("d", domain).query(Integer.class).single() > 0)
      throw ApiException.conflict("domain_exists", "That domain is already set up.");
    byte[] raw = new byte[16];
    RANDOM.nextBytes(raw);
    String token = HexFormat.of().formatHex(raw);
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into mail_domains (id, tenant_id, domain, token, records, created_by) values (:id, cb_current_tenant(), :d, :t, cast(:r as jsonb), :me)")
        .param("id", id).param("d", domain).param("t", token).param("r", json.writeValueAsString(expected(domain, token)))
        .param("me", CurrentUser.require().membershipId()).update();
    audit.record("mail_domain.created", "mail_domain", id, Map.of("domain", domain));
    return view(id);
  }

  /** Checks the records now and updates the domain's status. */
  public DomainView recheck(UUID id) {
    requireManager();
    return runCheck(id, false);
  }

  private DomainView runCheck(UUID id, boolean byWatcher) {
    var row = jdbc.sql("select domain, token, status, created_by from mail_domains where id = :id").param("id", id)
        .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class)}).optional()
        .orElseThrow(() -> ApiException.notFound("That domain doesn't exist."));
    String domain = (String) row[0], before = (String) row[2];
    var checked = check(domain, expected(domain, (String) row[1]));
    boolean ok = allRequiredOk(checked);
    String status = ok ? "verified" : ("verified".equals(before) || "broken".equals(before) ? "broken" : "pending");
    jdbc.sql("""
         update mail_domains set records = cast(:r as jsonb), status = :s, last_checked = now(),
           verified_at = case when :s = 'verified' then coalesce(verified_at, now()) else verified_at end where id = :id""")
        .param("r", json.writeValueAsString(checked)).param("s", status).param("id", id).update();
    if (ok && !"verified".equals(before)) audit.record("mail_domain.verified", "mail_domain", id, Map.of("domain", domain));
    if (!ok && "verified".equals(before)) {
      audit.record("mail_domain.broken", "mail_domain", id, Map.of("domain", domain));
      var broken = checked.stream().filter(r -> r.required() && !"ok".equals(r.status())).map(r -> r.type() + " " + r.host()).toList();
      notifications.notify((UUID) row[3], NotificationType.MAIL_DOMAIN, domain + " needs a DNS fix",
          "These records no longer pass: " + String.join(", ", broken) + ". Mail from this domain may land in spam until they are restored.",
          "/admin/mail", null);
    }
    return view(id);
  }

  /** Daily check of every domain that was ever verified. Used by the worker. */
  public int watch() {
    int broken = 0;
    for (var id : jdbc.sql("select id from mail_domains where status in ('verified', 'broken')").query(UUID.class).list()) {
      if ("broken".equals(runCheck(id, true).status())) broken++;
    }
    return broken;
  }

  public void remove(UUID id) {
    requireManager();
    var domain = jdbc.sql("select domain from mail_domains where id = :id").param("id", id).query(String.class).optional()
        .orElseThrow(() -> ApiException.notFound("That domain doesn't exist."));
    jdbc.sql("delete from mail_domains where id = :id").param("id", id).update();
    audit.record("mail_domain.removed", "mail_domain", id, Map.of("domain", domain));
  }

  /** Whether the workspace has verified the domain of an address, so Brain may send as it. */
  @Transactional(readOnly = true)
  public boolean verified(String address) {
    int at = address.lastIndexOf('@');
    if (at < 0) return false;
    return jdbc.sql("select count(*) from mail_domains where domain = :d and status = 'verified'").param("d", address.substring(at + 1).toLowerCase(Locale.ROOT))
        .query(Integer.class).single() > 0;
  }
}
