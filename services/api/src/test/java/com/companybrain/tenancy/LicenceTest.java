package com.companybrain.tenancy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.companybrain.shared.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Licence checking for self-hosted installs (ADR 0034): signature, expiry with a grace period, seats, and "not required". */
class LicenceTest {
  private static final Instant NOW = Instant.parse("2026-06-01T00:00:00Z");

  private static JdbcClient usage(long used) {
    var jdbc = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
    when(jdbc.sql(anyString()).query(Long.class).single()).thenReturn(used);
    return jdbc;
  }

  private static String sign(KeyPair kp, String json) throws Exception {
    var s = Signature.getInstance("Ed25519");
    s.initSign(kp.getPrivate());
    byte[] payload = json.getBytes(StandardCharsets.UTF_8);
    s.update(payload);
    var b = Base64.getUrlEncoder().withoutPadding();
    return b.encodeToString(payload) + "." + b.encodeToString(s.sign());
  }

  private static String pub(KeyPair kp) {
    return Base64.getEncoder().encodeToString(kp.getPublic().getEncoded());
  }

  private static Licence at(Instant now, boolean required, String token, String key, long used) {
    return new Licence(required, token, key, usage(used), Clock.fixed(now, ZoneOffset.UTC));
  }

  @Test
  void aSignedLicenceIsValidUntilItEndsThenGetsAGracePeriod() throws Exception {
    var kp = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
    String token = sign(kp, "{\"customer\":\"Northwind\",\"seats\":10,\"expires\":\"2026-07-01T00:00:00Z\"}");
    assertThat(at(NOW, true, token, pub(kp), 3).status().state()).isEqualTo("valid");
    assertThat(at(NOW, true, token, pub(kp), 3).status().customer()).isEqualTo("Northwind");
    assertThat(at(Instant.parse("2026-07-15T00:00:00Z"), true, token, pub(kp), 3).status().state()).isEqualTo("grace");
    assertThat(at(Instant.parse("2026-09-01T00:00:00Z"), true, token, pub(kp), 3).status().state()).isEqualTo("expired");
    at(Instant.parse("2026-07-15T00:00:00Z"), true, token, pub(kp), 3).requireRoomForOneMore(); // grace: still allowed
    assertThatThrownBy(() -> at(Instant.parse("2026-09-01T00:00:00Z"), true, token, pub(kp), 3).requireRoomForOneMore()).isInstanceOf(ApiException.class).hasMessageContaining("expired");
  }

  @Test
  void aForgedOrAlteredLicenceIsInvalidAndSeatsAreEnforced() throws Exception {
    var vendor = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
    var forger = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
    String forged = sign(forger, "{\"customer\":\"Me\",\"seats\":9999,\"expires\":\"2030-01-01T00:00:00Z\"}");
    assertThat(at(NOW, true, forged, pub(vendor), 1).status().state()).isEqualTo("invalid");
    String good = sign(vendor, "{\"customer\":\"Northwind\",\"seats\":5,\"expires\":\"2027-01-01T00:00:00Z\"}");
    String altered = good.replaceFirst("^.", good.charAt(0) == 'e' ? "f" : "e");
    assertThat(at(NOW, true, altered, pub(vendor), 1).status().state()).isEqualTo("invalid");
    assertThatThrownBy(() -> at(NOW, true, good, pub(vendor), 5).requireRoomForOneMore()).isInstanceOf(ApiException.class).hasMessageContaining("covers 5 people");
    at(NOW, true, good, pub(vendor), 4).requireRoomForOneMore();
    assertThat(at(NOW, true, "", pub(vendor), 1).status().state()).isEqualTo("missing");
    assertThatThrownBy(() -> at(NOW, true, "", pub(vendor), 1).requireRoomForOneMore()).isInstanceOf(ApiException.class).hasMessageContaining("no licence");
  }

  @Test
  void whenNoLicenceIsRequiredNothingIsChecked() {
    var l = at(NOW, false, "", "", 100000);
    assertThat(l.status().state()).isEqualTo("not_required");
    l.requireRoomForOneMore();
  }
}
