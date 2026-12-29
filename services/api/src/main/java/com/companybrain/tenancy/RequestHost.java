package com.companybrain.tenancy;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Locale;

/**
 * What the request's host name points at: the bare domain (sign-up, landing), the platform admin
 * host, the shared address every company uses (app.<domain>, ADR 0052; the company is then in the
 * path, see {@link WorkspacePath}), or a tenant subdomain (until step 6 of ADR 0052 removes them).
 */
public record RequestHost(Kind kind, String slug) {
  public enum Kind { ROOT, PLATFORM, APP, TENANT, UNKNOWN }

  /** The shared address's label: app.<domain>. Reserved as a company name (SlugRules). */
  public static final String APP_SUBDOMAIN = "app";

  public static final String ATTRIBUTE = RequestHost.class.getName();

  public static RequestHost of(HttpServletRequest request) {
    var host = (RequestHost) request.getAttribute(ATTRIBUTE);
    return host == null ? new RequestHost(Kind.UNKNOWN, null) : host;
  }

  /**
   * acme.localhost:3000 -> TENANT acme; admin.localhost -> PLATFORM; app.localhost -> APP; localhost -> ROOT; anything
   * outside the base domain, or nested deeper than one label, -> UNKNOWN.
   */
  public static RequestHost classify(String rawHost, String baseDomain, String platformSubdomain) {
    if (rawHost == null || rawHost.isBlank()) return new RequestHost(Kind.UNKNOWN, null);
    String host = rawHost.trim().toLowerCase(Locale.ROOT);
    int comma = host.indexOf(',');
    if (comma >= 0) host = host.substring(0, comma).trim(); // first hop of X-Forwarded-Host
    if (host.startsWith("[")) return new RequestHost(Kind.UNKNOWN, null); // IPv6 literal
    int colon = host.indexOf(':');
    if (colon >= 0) host = host.substring(0, colon);
    if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
    String base = baseDomain.toLowerCase(Locale.ROOT);
    if (host.equals(base)) return new RequestHost(Kind.ROOT, null);
    if (!host.endsWith("." + base)) return new RequestHost(Kind.UNKNOWN, null);
    String label = host.substring(0, host.length() - base.length() - 1);
    if (label.isEmpty() || label.contains(".")) return new RequestHost(Kind.UNKNOWN, null);
    if (label.equals(platformSubdomain)) return new RequestHost(Kind.PLATFORM, null);
    if (label.equals(APP_SUBDOMAIN)) return new RequestHost(Kind.APP, null);
    return new RequestHost(Kind.TENANT, label);
  }
}
