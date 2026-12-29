package com.companybrain.tenancy;

import com.companybrain.shared.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

/**
 * The company a request on the shared address asks for (ADR 0052): /api/v1/w/acme/departments asks for
 * acme. The path is a request, never proof. {@link TenantResolutionFilter} reads it and removes the
 * prefix, so controllers keep their paths; the identity module's access filter then sets the tenant only
 * for someone who has opened that company and is still an active member, or for a caller that proves
 * itself (see {@link #isMachine}).
 *
 * @param tenant the company at that name, or null
 * @param movedTo where a company that used to have this name is now, or null
 */
public record WorkspacePath(String slug, @Nullable TenantDirectory.Tenant tenant, @Nullable String movedTo, boolean support) {
  public static final String ATTRIBUTE = WorkspacePath.class.getName();
  /** Set once the access filter has let a member through, so security knows the tenant came from a checked path. */
  public static final String OPENED = WorkspacePath.class.getName() + ".opened";
  public static final String PREFIX = "/api/v1/w/";
  /** A Company Brain support session's own path (ADR 0052 point 9): /api/v1/s/<company>/..., with its own cookie. */
  public static final String SUPPORT_PREFIX = "/api/v1/s/";

  /** The company name exactly as sign-up allows it (SlugRules), then the operation's own path, if any. */
  private static final Pattern PATH = Pattern.compile("^/api/v1/[ws]/([a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)(/.*)?$");
  private static final Pattern SUPPORT_PATH = Pattern.compile("^/api/v1/s/([a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)(/.*)?$");
  /** Dot segments, doubled slashes, and encoded or odd separators: refused here, so they get the same answer as no company. */
  private static final Pattern ODD = Pattern.compile("(^|/)\\.{1,2}(/|$)|//|;|\\\\|%2[eEfF]|%5[cC]");

  /**
   * Callers that aren't people prove themselves with their own token or signature (ADR 0052 point 3), so they
   * skip the membership check. Keep this list short: everything else needs an opened membership.
   */
  private static final List<String> MACHINE_PREFIXES = List.of("/api/v1/scim/", "/api/v1/webhooks/", "/api/v1/public/events/");
  /**
   * Links that carry their own proof: an invitation's or a password reset's token, and single sign-on, where the provider's
   * signed answer and a state tied to the browser are the proof (ADR 0052 point 6). The admin endpoints are not on this list.
   */
  private static final Pattern LINKS = Pattern.compile(
      "^/api/v1/(invitations/[^/]+/(preview|accept)|auth/password/reset|auth/sso/(start|callback|finish|saml/acs|saml/metadata))$");
  /** The one callback each integration provider is registered with (ADR 0052 point 6); its state starts with the company. */
  private static final Pattern INTEGRATION_CALLBACK = Pattern.compile("^/api/v1/integrations/callback/[a-z0-9-]+$");
  private static final Pattern STATE_COMPANY = Pattern.compile("^([a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)\\.[A-Za-z0-9_-]+$");

  @Nullable
  public static WorkspacePath of(HttpServletRequest request) {
    return request.getAttribute(ATTRIBUTE) instanceof WorkspacePath p ? p : null;
  }

  /** True when security may treat the tenant as checked: a member came in through the path. */
  public static boolean opened(HttpServletRequest request) {
    return Boolean.TRUE.equals(request.getAttribute(OPENED));
  }

  /** Whether this path (with the company prefix already removed) belongs to a caller with its own proof. */
  public static boolean isMachine(String path) {
    return MACHINE_PREFIXES.stream().anyMatch(path::startsWith) || LINKS.matcher(path).matches();
  }

  /**
   * For an integration provider's return to the shared address: the same callback under the company its state names, so
   * the membership check runs before the callback does. Null if this isn't that callback or the state names no company.
   */
  @Nullable
  public static String integrationReturn(String uri, @Nullable String state, @Nullable String query) {
    if (!INTEGRATION_CALLBACK.matcher(uri).matches() || state == null) return null;
    var m = STATE_COMPANY.matcher(state);
    if (!m.matches()) return null;
    return PREFIX + m.group(1) + uri.substring("/api/v1".length()) + (query == null ? "" : "?" + query);
  }

  /** The company a support session's path names (/api/v1/s/acme/... -> acme), from the path as it arrived; null otherwise. */
  @Nullable
  public static String supportCompany(String uri) {
    var m = SUPPORT_PATH.matcher(uri);
    return m.matches() ? m.group(1) : null;
  }

  /** Whether this request came in on a support session's path. */
  public static boolean support(HttpServletRequest request) {
    var p = of(request);
    return p != null && p.support();
  }

  /** A page of the company this request came in for, as a path the browser can follow: /admin/sso -> /w/acme/admin/sso. */
  public static String page(HttpServletRequest request, String path) {
    var p = of(request);
    return p == null || !path.startsWith("/") ? path : (p.support() ? "/s/" : "/w/") + p.slug() + path;
  }

  /** The company name and the operation path, or null if the path names no company in a valid form. */
  @Nullable
  static String[] split(String uri) {
    var m = PATH.matcher(uri);
    if (!m.matches()) return null;
    String rest = m.group(2) == null ? "" : m.group(2);
    if (ODD.matcher(rest).find()) return null;
    return new String[] {m.group(1), "/api/v1" + rest};
  }

  /**
   * The answer for a company that doesn't exist. A non-member, someone signed out, and a company that was
   * suspended or renamed all get exactly this from a stranger's point of view.
   */
  public static void notFound(HttpServletResponse response) throws IOException {
    problem(response, 404, "unknown_tenant", "There's no organisation at this address.");
  }

  /**
   * Refuses a request the company's state doesn't allow: suspended, or read-only for a change. Returns true
   * when it has answered. On the shared address this runs only after membership is checked.
   */
  public static boolean refuse(TenantDirectory.Tenant tenant, HttpServletRequest request, HttpServletResponse response) throws IOException {
    // The payment provider's signed events still arrive, so paying restores a workspace suspended for a late payment.
    if (!tenant.active() && !request.getRequestURI().startsWith("/api/v1/webhooks/billing")) {
      problem(response, 403, "tenant_suspended", "This organisation is suspended. Contact Company Brain support.");
      return true;
    }
    if (tenant.readOnly() && ReadOnlyMode.refuses(request.getMethod(), request.getRequestURI())) {
      // Same wording as the read-only notice (ProductBanners): a trial never pays, so on the trial plan it has ended.
      problem(response, 403, "workspace_read_only", "trial".equals(tenant.plan())
          ? "This workspace's trial has ended, so it is read-only. You can still read and export. An owner can choose a plan in Billing."
          : "This workspace is read-only because a payment is late. You can still read, export and pay. An owner can settle it in Billing.");
      return true;
    }
    return false;
  }

  /** For a member asking for a company by a name it has since left: where it is now, as a path. */
  public static void moved(HttpServletResponse response, String slug) throws IOException {
    response.setStatus(404);
    response.setContentType("application/problem+json");
    response.getWriter().write("{\"status\":404,\"code\":\"workspace_moved\",\"detail\":\"This workspace has a new address.\",\"location\":\"/w/"
        + slug + "\"}");
  }

  static void problem(HttpServletResponse response, int status, String code, String detail) throws IOException {
    response.setStatus(status);
    response.setContentType("application/problem+json");
    response.getWriter().write("{\"status\":" + status + ",\"code\":\"" + code + "\",\"detail\":\"" + detail + "\"}");
  }

  /** The request as the rest of the server sees it: the same, without /w/<company> in its path. */
  static final class Stripped extends HttpServletRequestWrapper {
    private final String uri;

    Stripped(HttpServletRequest request, String uri) {
      super(request);
      this.uri = uri;
    }

    @Override
    public String getRequestURI() {
      return getContextPath() + uri;
    }

    @Override
    public String getServletPath() {
      return uri;
    }

    @Override
    @Nullable
    public String getPathInfo() {
      return null;
    }

    @Override
    public StringBuffer getRequestURL() {
      var url = new StringBuffer(getScheme()).append("://").append(getServerName());
      int port = getServerPort();
      if (port > 0 && !(port == 80 && "http".equals(getScheme())) && !(port == 443 && "https".equals(getScheme()))) url.append(':').append(port);
      return url.append(getRequestURI());
    }
  }
}
