package com.companybrain.identity;

import com.companybrain.shared.Tokens;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Ten single-use recovery codes per person, like "k7m2p-x9q4w". Each is about 50 bits of
 * randomness, and wrong attempts count towards the same five-strikes limit as authenticator
 * codes, so a plain SHA-256 hash is enough to store them.
 */
@Component
public class RecoveryCodes {
  static final int COUNT = 10;
  // No 0/o, 1/l/i: easy to read back from paper.
  private static final char[] ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789".toCharArray();
  private static final SecureRandom RANDOM = new SecureRandom();
  private final JdbcClient jdbc;

  RecoveryCodes(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Replaces any existing codes with a new set, returned once in plain text. */
  @Transactional
  public List<String> regenerate(UUID userId) {
    jdbc.sql("delete from mfa_recovery_codes where user_id = ?").param(userId).update();
    var codes = newCodes();
    for (String code : codes) {
      jdbc.sql("insert into mfa_recovery_codes (user_id, code_hash) values (?, ?)").params(userId, hash(code)).update();
    }
    return codes;
  }

  /** A fresh set of codes in plain text, for whoever stores them (workspace logins here, staff accounts in the platform module). */
  public static List<String> newCodes() {
    var codes = new ArrayList<String>();
    for (int i = 0; i < COUNT; i++) codes.add(random(5) + "-" + random(5));
    return codes;
  }

  /** What is stored for a code, however it was typed. */
  public static String hash(String code) {
    return Tokens.sha256(normalise(code));
  }

  /** Uses up a code if it's valid and unused. */
  @Transactional
  public boolean consume(UUID userId, String input) {
    String normal = normalise(input);
    if (normal.length() != 10) return false;
    return jdbc.sql("update mfa_recovery_codes set used_at = now() where user_id = ? and code_hash = ? and used_at is null")
        .params(userId, Tokens.sha256(normal)).update() == 1;
  }

  public int remaining(UUID userId) {
    return jdbc.sql("select count(*) from mfa_recovery_codes where user_id = ? and used_at is null")
        .param(userId).query(Integer.class).single();
  }

  /** Whether the input looks like a recovery code rather than a 6-digit authenticator code. */
  public static boolean looksLikeRecoveryCode(String input) {
    return input != null && normalise(input).length() == 10;
  }

  static String normalise(String input) {
    return input == null ? "" : input.replaceAll("[\\s-]", "").toLowerCase(Locale.ROOT);
  }

  private static String random(int length) {
    var sb = new StringBuilder(length);
    for (int i = 0; i < length; i++) sb.append(ALPHABET[RANDOM.nextInt(ALPHABET.length)]);
    return sb.toString();
  }
}
