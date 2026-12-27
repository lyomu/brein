package com.companybrain.tenancy;

import java.util.List;
import java.util.regex.Pattern;

/**
 * What a read-only workspace may still do (ADR 0041 decision 8): read anything, and, of the requests that change something,
 * only sign in and out, pay, mark things read, open live connections for reading, and receive mail. Support access stays usable too
 * (decision 35): a workspace that can't pay may need help most, and revoking access must always work.
 */
public final class ReadOnlyMode {
  private ReadOnlyMode() {}

  /** Requests that change something but stay allowed. Everything not listed here is refused. */
  public static final List<Pattern> ALLOWED = List.of(
      Pattern.compile("/api/v1/auth/(login|logout|handoff|switch|mfa/.*|password/.*|terms/accept|sso/saml/acs)"),
      Pattern.compile("/api/v1/billing(/.*)?"),
      Pattern.compile("/api/v1/webhooks/billing(/(paystack|stripe))?"),
      Pattern.compile("/api/v1/webhooks/mail/.*"),
      Pattern.compile("/api/v1/realtime/token"),
      Pattern.compile("/api/v1/(chat/channels|wiki/pages)/[^/]+/realtime"),
      Pattern.compile("/api/v1/notifications/(read-all|[^/]+/read)"),
      Pattern.compile("/api/v1/chat/channels/[^/]+/read"),
      Pattern.compile("/api/v1/wiki/pages/[^/]+/view"),
      Pattern.compile("/api/v1/support/(enter|leave)"),
      Pattern.compile("/api/v1/support-access(/.*)?"));

  public static boolean refuses(String method, String path) {
    if (method.equals("GET") || method.equals("HEAD") || method.equals("OPTIONS")) return false;
    if (!path.startsWith("/api/")) return false;
    return ALLOWED.stream().noneMatch(p -> p.matcher(path).matches());
  }
}
