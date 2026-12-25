package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Nullable;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.Hashtable;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import javax.naming.NamingException;
import javax.naming.directory.InitialDirContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;

/**
 * A workspace's own domain, up to proving ownership (ADR 0043). Staff add the domain; the workspace publishes a TXT record
 * at {@code _companybrain.<domain>} with the token shown; a check, by hand or every hour for a week, marks it verified.
 * Certificates, and using the domain for sign-in, links and chat, wait for production hosting.
 */
@Service
class CustomDomains {
  static final String PREFIX = "_companybrain.";
  static final Duration KEEP_TRYING = Duration.ofDays(7);
  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Logger log = LoggerFactory.getLogger(CustomDomains.class);

  /** Looks up TXT records. Its own bean so tests can answer for DNS. */
  interface DnsTxt {
    List<String> lookup(String name) throws NamingException;
  }

  @Component
  static class JndiDnsTxt implements DnsTxt {
    @Override
    public List<String> lookup(String name) throws NamingException {
      var env = new Hashtable<String, String>();
      env.put("java.naming.factory.initial", "com.sun.jndi.dns.DnsContextFactory");
      env.put("com.sun.jndi.dns.timeout.initial", "3000");
      env.put("com.sun.jndi.dns.timeout.retries", "1");
      var ctx = new InitialDirContext(env);
      try {
        var attr = ctx.getAttributes(name, new String[] {"TXT"}).get("TXT");
        var out = new ArrayList<String>();
        if (attr != null) for (int i = 0; i < attr.size(); i++) out.add(String.valueOf(attr.get(i)).replace("\"", "").strip());
        return out;
      } finally {
        ctx.close();
      }
    }
  }

  private final PlatformDb db;
  private final StaffAudit audit;
  private final PlatformOps ops;
  private final DnsTxt dns;
  private final String ownDomain;
  private final boolean scheduled;

  CustomDomains(PlatformDb db, StaffAudit audit, PlatformOps ops, DnsTxt dns, CbProperties props, @Value("${cb.platform.domain-checks:true}") boolean scheduled) {
    this.db = db;
    this.audit = audit;
    this.ops = ops;
    this.dns = dns;
    this.ownDomain = props.baseDomain() == null ? "" : props.baseDomain().toLowerCase(Locale.ROOT);
    this.scheduled = scheduled;
  }

  record DomainRow(UUID id, String domain, String status, String recordName, String recordValue, String createdBy, OffsetDateTime createdAt,
      @Nullable OffsetDateTime verifiedAt, @Nullable OffsetDateTime lastCheckedAt, @Nullable String lastError) {}

  record DomainBody(@Nullable String domain, @Nullable String reason) {}

  List<DomainRow> list(UUID workspace) {
    ops.require(workspace);
    return db.jdbc().sql("""
            select id, domain, status, token, created_by, created_at, verified_at, last_checked_at, last_error
            from platform.custom_domains where workspace_id = ? order by created_at""").param(workspace)
        .query((rs, n) -> new DomainRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), PREFIX + rs.getString(2), rs.getString(4), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class), rs.getObject(7, OffsetDateTime.class), rs.getObject(8, OffsetDateTime.class), rs.getString(9)))
        .list();
  }

  static String clean(@Nullable String raw) {
    String d = raw == null ? "" : raw.strip().toLowerCase(Locale.ROOT);
    if (d.endsWith(".")) d = d.substring(0, d.length() - 1);
    return d;
  }

  DomainRow add(UUID workspace, DomainBody b) {
    String reason = StaffAudit.reason(b.reason());
    String domain = clean(b.domain());
    if (domain.length() > 253 || !domain.matches("([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}")) {
      throw ApiException.badRequest("bad_domain", "Give a domain such as intranet.example.com, without https:// or a path.");
    }
    if (!ownDomain.isEmpty() && (domain.equals(ownDomain) || domain.endsWith("." + ownDomain))) {
      throw ApiException.badRequest("own_domain", "That address is already ours. Choose one the company owns.");
    }
    byte[] raw = new byte[16];
    RANDOM.nextBytes(raw);
    String token = "cb-verify=" + HexFormat.of().formatHex(raw);
    UUID id = UUID.randomUUID();
    db.inTx(() -> {
      var t = ops.require(workspace);
      int count = db.jdbc().sql("select count(*) from platform.custom_domains where workspace_id = ?").param(workspace).query(Integer.class).single();
      if (count >= 5) throw ApiException.conflict("too_many_domains", "A workspace can have five domains at most.");
      int n = db.jdbc().sql("insert into platform.custom_domains (id, workspace_id, domain, token, created_by) values (?, ?, ?, ?, ?) on conflict (domain) do nothing")
          .params(id, workspace, domain, token, audit.me().name()).update();
      if (n == 0) throw ApiException.conflict("domain_taken", "That domain is already added to a workspace.");
      audit.record("workspace.domain_added", t.forAudit(), domain, reason, null, Map.of("domain", domain));
      audit.tellWorkspace(workspace, "platform.domain_added", Map.of("domain", domain));
    });
    return find(workspace, id);
  }

  private DomainRow find(UUID workspace, UUID id) {
    return list(workspace).stream().filter(d -> d.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("No such domain."));
  }

  /** Looks for the TXT record now. */
  DomainRow check(UUID workspace, UUID id) {
    var d = find(workspace, id);
    verify(id, d.domain(), d.recordValue(), d.status(), d.createdAt());
    return find(workspace, id);
  }

  private void verify(UUID id, String domain, String token, String status, OffsetDateTime created) {
    String error = null;
    boolean found = false;
    try {
      found = dns.lookup(PREFIX + domain).contains(token);
      if (!found) error = "No TXT record with the token yet. DNS changes can take an hour to appear.";
    } catch (NamingException | RuntimeException e) {
      error = "The DNS lookup failed. Check the domain is spelled right.";
    }
    String next = found ? "verified" : "verified".equals(status) ? "failed"
        : OffsetDateTime.now().isAfter(created.plus(KEEP_TRYING)) ? "failed" : "pending";
    db.jdbc().sql("""
            update platform.custom_domains set status = ?, last_checked_at = now(), last_error = ?,
              verified_at = case when ? then coalesce(verified_at, now()) else verified_at end where id = ?""")
        .params(next, error, found, id).update();
  }

  void remove(UUID workspace, UUID id, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    db.inTx(() -> {
      var t = ops.require(workspace);
      var d = find(workspace, id);
      db.jdbc().sql("delete from platform.custom_domains where id = ? and workspace_id = ?").params(id, workspace).update();
      audit.record("workspace.domain_removed", t.forAudit(), d.domain(), reason, Map.of("domain", d.domain()), null);
      audit.tellWorkspace(workspace, "platform.domain_removed", Map.of("domain", d.domain()));
    });
  }

  /** Every hour: pending domains are tried again for a week; verified ones are confirmed still in place. */
  @Scheduled(cron = "0 50 * * * *", zone = "UTC")
  void hourly() {
    if (!scheduled) return;
    db.jdbc().sql("select id, domain, token, status, created_at from platform.custom_domains where status in ('pending', 'verified')")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class)})
        .list().forEach(r -> {
          try {
            verify((UUID) r[0], (String) r[1], (String) r[2], (String) r[3], (OffsetDateTime) r[4]);
          } catch (RuntimeException e) {
            log.warn("Domain check failed for {}", r[1], e);
          }
        });
  }
}
