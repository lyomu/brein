package com.companybrain.business;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;

/** Trims what people type and refuses what the tables couldn't hold. */
final class Text {
  private Text() {}

  static String required(@Nullable String v, int max, String code, String message) {
    String s = v == null ? "" : v.strip();
    if (s.isEmpty() || s.length() > max) throw ApiException.badRequest(code, message);
    return s;
  }

  static String optional(@Nullable String v, int max, String message) {
    String s = v == null ? "" : v.strip();
    if (s.length() > max) throw ApiException.badRequest("too_long", message);
    return s;
  }

  static String email(@Nullable String v) {
    String s = optional(v, 254, "Keep the email address under 254 characters.");
    if (!s.isEmpty() && !s.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw ApiException.badRequest("bad_email", "That email address doesn't look right.");
    return s;
  }
}
