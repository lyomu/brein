package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/** Password rules and constant-effort checking (an unknown email costs the same as a wrong password). */
@Component
public class Passwords {
  private final PasswordEncoder encoder;
  private final String dummyHash;

  Passwords(PasswordEncoder encoder) {
    this.encoder = encoder;
    this.dummyHash = encoder.encode("not-a-real-password-" + System.nanoTime());
  }

  public String hash(String raw) {
    validate(raw);
    return encoder.encode(raw);
  }

  /** Checks a password against a stored hash; pass null when there is no such user. */
  public boolean matches(String raw, String storedHashOrNull) {
    if (raw == null) raw = "";
    boolean ok = encoder.matches(raw, storedHashOrNull == null ? dummyHash : storedHashOrNull);
    return ok && storedHashOrNull != null;
  }

  public static void validate(String raw) {
    if (raw == null || raw.length() < 12) {
      throw ApiException.badRequest("weak_password", "Use a password of at least 12 characters.");
    }
    if (raw.length() > 256) {
      throw ApiException.badRequest("weak_password", "Use a password of at most 256 characters.");
    }
  }
}
