package com.companybrain.identity;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Hashtable;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import javax.naming.Context;
import javax.naming.NamingException;
import javax.naming.directory.InitialDirContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Email domains a workspace has proved it owns (ADR 0033), with a DNS TXT record. A verified domain belongs to one
 * workspace on the install; people signing in with an address on it are sent to that workspace's single sign-on, and it
 * is trusted for creating people automatically. Public mail domains can't be claimed.
 */
@Service
public class SsoDomains {
  static final String RECORD_PREFIX = "_companybrain";
  static final String VALUE_PREFIX = "companybrain-verification=";
  private static final Set<String> PUBLIC_MAIL = Set.of("gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com",
      "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net", "mail.com", "zoho.com", "yandex.com");

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final AuditLog audit;
  private final CbProperties props;
  private final DnsLookup dns;

  /** Looks up TXT records; a seam so tests needn't touch real DNS. */
  interface DnsLookup {
    List<String> txt(String name);
  }

  SsoDomains(JdbcClient jdbc, PlatformTransactionManager tm, AuditLog audit, CbProperties props, java.util.Optional<DnsLookup> dns) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(tm);
    this.audit = audit;
    this.props = props;
    this.dns = dns.orElse(SsoDomains::lookup);
  }

  public record SsoDomain(String domain, String recordName, String recordValue, @Nullable OffsetDateTime verifiedAt) {}

  private SsoDomain view(String domain, String token, @Nullable OffsetDateTime verified) {
    return new SsoDomain(domain, RECORD_PREFIX + "." + domain, VALUE_PREFIX + token, verified);
  }

  List<SsoDomain> list() {
    return tx.execute(s -> jdbc.sql("select domain, token, verified_at from sso_domains order by domain")
        .query((rs, n) -> view(rs.getString(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class))).list());
  }

  static String clean(String domain) {
    String d = domain == null ? "" : domain.strip().toLowerCase(Locale.ROOT);
    if (d.startsWith("@")) d = d.substring(1);
    if (!d.matches("([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,63}") || d.length() > 253) {
      throw ApiException.badRequest("bad_domain", "Enter a domain like example.com.");
    }
    if (PUBLIC_MAIL.contains(d)) throw ApiException.badRequest("public_domain", "Public mail domains like " + d + " can't belong to one workspace.");
    return d;
  }

  SsoDomain add(String domain) {
    String d = clean(domain);
    return tx.execute(s -> {
      if (jdbc.sql("select cb_sso_domain_taken(?, ?)").params(d, TenantContext.require()).query(Boolean.class).single()) {
        throw ApiException.conflict("domain_taken", "Another workspace has already verified " + d + ".");
      }
      String token = Tokens.random();
      jdbc.sql("insert into sso_domains (tenant_id, domain, token, created_by) values (?, ?, ?, ?) on conflict (tenant_id, domain) do nothing")
          .params(TenantContext.require(), d, token, CurrentUser.require().membershipId()).update();
      audit.record("sso.domain_added", "workspace", TenantContext.require(), Map.of("domain", d));
      return jdbc.sql("select domain, token, verified_at from sso_domains where domain = ?").param(d)
          .query((rs, n) -> view(rs.getString(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class))).single();
    });
  }

  /** Looks for the TXT record at _companybrain.&lt;domain&gt; (or the domain itself) and marks the domain verified when it is there. */
  SsoDomain verify(String domain) {
    String d = clean(domain);
    String token = tx.execute(s -> jdbc.sql("select token from sso_domains where domain = ?").param(d).query(String.class).optional())
        .orElseThrow(() -> ApiException.notFound("Add the domain first."));
    var found = new ArrayList<String>();
    found.addAll(dns.txt(RECORD_PREFIX + "." + d));
    found.addAll(dns.txt(d));
    if (found.stream().map(String::strip).noneMatch((VALUE_PREFIX + token)::equals)) {
      throw ApiException.conflict("not_verified", "We couldn't find the TXT record yet. DNS changes can take up to an hour; try again later.");
    }
    return tx.execute(s -> {
      if (jdbc.sql("select cb_sso_domain_taken(?, ?)").params(d, TenantContext.require()).query(Boolean.class).single()) {
        throw ApiException.conflict("domain_taken", "Another workspace has already verified " + d + ".");
      }
      jdbc.sql("update sso_domains set verified_at = coalesce(verified_at, now()) where domain = ?").param(d).update();
      audit.record("sso.domain_verified", "workspace", TenantContext.require(), Map.of("domain", d));
      return jdbc.sql("select domain, token, verified_at from sso_domains where domain = ?").param(d)
          .query((rs, n) -> view(rs.getString(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class))).single();
    });
  }

  void remove(String domain) {
    String d = clean(domain);
    tx.executeWithoutResult(s -> {
      jdbc.sql("delete from sso_domains where domain = ?").param(d).update();
      audit.record("sso.domain_removed", "workspace", TenantContext.require(), Map.of("domain", d));
    });
  }

  /** Verified domains, for trusting an address when creating someone automatically. */
  Set<String> verified() {
    return Set.copyOf(jdbc.sql("select domain from sso_domains where verified_at is not null").query(String.class).list());
  }

  public record Discovery(@Nullable String workspaceUrl) {}

  /** For the main sign-in page: the workspace whose single sign-on an address belongs to, if one has verified its domain. */
  public Discovery discover(String email) {
    String e = email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
    int at = e.lastIndexOf('@');
    if (at < 1 || at == e.length() - 1) return new Discovery(null);
    String slug = jdbc.sql("select cb_sso_workspace(?)").param(e.substring(at + 1)).query(String.class).optional().orElse(null);
    return new Discovery(slug == null ? null : props.tenantUrl(slug) + "/api/v1/auth/sso/start");
  }

  private static List<String> lookup(String name) {
    var env = new Hashtable<String, String>();
    env.put(Context.INITIAL_CONTEXT_FACTORY, "com.sun.jndi.dns.DnsContextFactory");
    env.put("com.sun.jndi.dns.timeout.initial", "2000");
    env.put("com.sun.jndi.dns.timeout.retries", "2");
    try {
      var ctx = new InitialDirContext(env);
      try {
        var attr = ctx.getAttributes(name, new String[] {"TXT"}).get("TXT");
        var out = new ArrayList<String>();
        if (attr == null) return out;
        for (int i = 0; i < attr.size(); i++) {
          // A long TXT value comes as quoted pieces: "abc" "def".
          out.add(String.valueOf(attr.get(i)).replaceAll("\"\\s*\"", "").replace("\"", ""));
        }
        return out;
      } finally {
        ctx.close();
      }
    } catch (NamingException e) {
      return List.of();
    }
  }
}
