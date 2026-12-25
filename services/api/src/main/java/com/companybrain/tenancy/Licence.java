package com.companybrain.tenancy;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The licence of a self-hosted install (ADR 0034). A licence is {@code base64url(json).base64url(signature)}
 * signed with Ed25519 by the vendor; the install holds only the public key, so an operator can read it but
 * not forge one. It says who it is for, how many seats the whole install may use and when it ends.
 *
 * <p>It only matters when {@code LICENCE_REQUIRED} is on (the SaaS does not set it). When it is on and the
 * licence is missing, wrong, or more than 30 days past its end, creating workspaces and adding people is
 * refused. People already in keep signing in and keep their data: a licence problem must never lock a
 * company out of its own records.
 */
@Component
public class Licence {
  static final long GRACE_DAYS = 30;

  public record LicenceStatus(boolean required, @Schema(allowableValues = {"not_required", "valid", "grace", "expired", "missing", "invalid"}) String state, @Nullable String customer,
      @Nullable Integer seats, @Nullable Instant expiresAt, long seatsUsed) {}

  private final boolean required;
  private final String token;
  private final String publicKey;
  private final JdbcClient jdbc;
  private final Clock clock;
  private static final JsonMapper JSON = JsonMapper.builder().build();

  @Autowired
  Licence(@Value("${cb.licence.required:false}") boolean required, @Value("${cb.licence.key:}") String token, @Value("${cb.licence.public-key:}") String publicKey, JdbcClient jdbc) {
    this(required, token, publicKey, jdbc, Clock.systemUTC());
  }

  Licence(boolean required, String token, String publicKey, JdbcClient jdbc, Clock clock) {
    this.required = required;
    this.token = token == null ? "" : token.strip();
    this.publicKey = publicKey == null ? "" : publicKey.strip();
    this.jdbc = jdbc;
    this.clock = clock;
  }

  /** What a licence says, once its signature has been checked. */
  public record Claims(String customer, int seats, Instant expires) {}

  /** This install is self-hosted: it runs under a licence (ADR 0043). */
  public boolean selfHosted() {
    return required;
  }

  /** The public key this install checks licences with, or blank. */
  public String publicKey() {
    return publicKey;
  }

  /** Reads a licence and checks its signature against a public key; null when it doesn't check out. */
  @Nullable
  public static Claims read(String token, String publicKey) {
    try {
      String t = token == null ? "" : token.strip();
      int dot = t.indexOf('.');
      if (dot < 1 || publicKey == null || publicKey.isBlank()) return null;
      byte[] payload = Base64.getUrlDecoder().decode(t.substring(0, dot));
      byte[] sig = Base64.getUrlDecoder().decode(t.substring(dot + 1));
      var key = KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(publicKey.strip())));
      var v = Signature.getInstance("Ed25519");
      v.initVerify(key);
      v.update(payload);
      if (!v.verify(sig)) return null;
      JsonNode n = JSON.readTree(new String(payload, StandardCharsets.UTF_8));
      return new Claims(n.path("customer").asString(""), n.path("seats").asInt(0), Instant.parse(n.path("expires").asString()));
    } catch (RuntimeException | java.security.GeneralSecurityException e) {
      return null;
    }
  }

  /** The claims if the signature checks out, otherwise null. */
  @Nullable
  private Claims verified() {
    return read(token, publicKey);
  }

  public LicenceStatus status() {
    long used = jdbc.sql("select cb_seats_used()").query(Long.class).single();
    if (!required) return new LicenceStatus(false, "not_required", null, null, null, used);
    if (token.isBlank()) return new LicenceStatus(true, "missing", null, null, null, used);
    var c = verified();
    if (c == null) return new LicenceStatus(true, "invalid", null, null, null, used);
    Instant now = clock.instant();
    String state = now.isBefore(c.expires()) ? "valid" : now.isBefore(c.expires().plus(java.time.Duration.ofDays(GRACE_DAYS))) ? "grace" : "expired";
    return new LicenceStatus(true, state, c.customer(), c.seats(), c.expires(), used);
  }

  /** Called before something that adds a person or a workspace. Does nothing when no licence is required. */
  public void requireRoomForOneMore() {
    if (!required) return;
    var s = status();
    switch (s.state()) {
      case "valid", "grace" -> {
        if (s.seats() != null && s.seatsUsed() >= s.seats()) throw ApiException.conflict("licence_seats", "This install's licence covers " + s.seats() + " people and they are all in use. Ask your vendor for more.");
      }
      case "missing" -> throw ApiException.conflict("licence_missing", "This install has no licence. Add LICENCE_KEY to continue adding people or workspaces.");
      default -> throw ApiException.conflict("licence_invalid", "This install's licence is not valid or has expired. Renew it to continue adding people or workspaces.");
    }
  }
}
