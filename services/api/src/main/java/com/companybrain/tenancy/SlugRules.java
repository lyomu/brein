package com.companybrain.tenancy;

import com.companybrain.shared.ApiException;
import java.util.Set;
import java.util.regex.Pattern;

/** Rules for tenant subdomains. */
public final class SlugRules {
  private static final Pattern VALID = Pattern.compile("^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$");
  private static final Set<String> RESERVED = Set.of(
      "admin", "api", "app", "www", "chat", "mail", "smtp", "status", "help", "support", "docs", "blog",
      "static", "assets", "cdn", "auth", "login", "signup", "billing", "platform", "internal", "localhost");

  private SlugRules() {}

  public static String normalise(String slug) {
    String s = slug == null ? "" : slug.trim().toLowerCase();
    if (s.length() < 2 || !VALID.matcher(s).matches()) {
      throw ApiException.badRequest("invalid_subdomain",
          "Use 2-40 lowercase letters, numbers or hyphens, starting and ending with a letter or number.");
    }
    if (RESERVED.contains(s)) throw ApiException.conflict("subdomain_taken", "That subdomain isn't available.");
    return s;
  }
}
