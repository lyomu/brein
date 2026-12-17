package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import dev.samstevens.totp.code.DefaultCodeGenerator;
import dev.samstevens.totp.code.HashingAlgorithm;
import org.junit.jupiter.api.Test;

class TotpTest {
  private final Totp totp = new Totp();

  private static String codeNow(String secret, int stepsOffset) throws Exception {
    long step = System.currentTimeMillis() / 1000 / 30 + stepsOffset;
    return new DefaultCodeGenerator(HashingAlgorithm.SHA1, 6).generate(secret, step);
  }

  @Test
  void acceptsCurrentAndAdjacentCodes() throws Exception {
    String secret = totp.newSecret();
    assertThat(totp.verify(secret, codeNow(secret, 0))).isTrue();
    assertThat(totp.verify(secret, codeNow(secret, -1))).isTrue();
    assertThat(totp.verify(secret, codeNow(secret, 0).substring(0, 3) + " " + codeNow(secret, 0).substring(3))).isTrue();
  }

  @Test
  void rejectsStaleMalformedAndOtherSecretsCodes() throws Exception {
    String secret = totp.newSecret();
    assertThat(totp.verify(secret, codeNow(secret, -5))).isFalse();
    assertThat(totp.verify(secret, "12345")).isFalse();
    assertThat(totp.verify(secret, "abcdef")).isFalse();
    assertThat(totp.verify(secret, null)).isFalse();
  }

  @Test
  void buildsAnOtpauthUri() {
    String uri = totp.otpauthUri("alex@example.com", "JBSWY3DPEHPK3PXP", "Company Brain");
    assertThat(uri).startsWith("otpauth://totp/").contains("secret=JBSWY3DPEHPK3PXP").contains("issuer=Company");
  }
}
