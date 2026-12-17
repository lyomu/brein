package com.companybrain.identity;

import dev.samstevens.totp.code.CodeVerifier;
import dev.samstevens.totp.code.DefaultCodeGenerator;
import dev.samstevens.totp.code.DefaultCodeVerifier;
import dev.samstevens.totp.code.HashingAlgorithm;
import dev.samstevens.totp.qr.QrData;
import dev.samstevens.totp.secret.DefaultSecretGenerator;
import dev.samstevens.totp.time.SystemTimeProvider;
import org.springframework.stereotype.Component;

/** Authenticator-app codes (RFC 6238: SHA-1, 6 digits, 30 seconds, one step of clock drift allowed). */
@Component
public class Totp {
  private final DefaultSecretGenerator secrets = new DefaultSecretGenerator(32);
  private final CodeVerifier verifier;

  public Totp() {
    var v = new DefaultCodeVerifier(new DefaultCodeGenerator(HashingAlgorithm.SHA1, 6), new SystemTimeProvider());
    v.setTimePeriod(30);
    v.setAllowedTimePeriodDiscrepancy(1);
    this.verifier = v;
  }

  public String newSecret() {
    return secrets.generate();
  }

  public boolean verify(String secret, String code) {
    if (code == null) return false;
    String digits = code.replaceAll("\\s", "");
    return digits.matches("\\d{6}") && verifier.isValidCode(secret, digits);
  }

  public String otpauthUri(String account, String secret, String issuer) {
    return new QrData.Builder().label(account).secret(secret).issuer(issuer)
        .algorithm(HashingAlgorithm.SHA1).digits(6).period(30).build().getUri();
  }
}
