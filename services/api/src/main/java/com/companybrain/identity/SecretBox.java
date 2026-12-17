package com.companybrain.identity;

import com.companybrain.shared.CbProperties;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.security.crypto.encrypt.TextEncryptor;
import org.springframework.stereotype.Component;

/** Encrypts MFA secrets at rest (AES-GCM via Spring Security's Encryptors). */
@Component
public class SecretBox {
  private final TextEncryptor encryptor;

  SecretBox(CbProperties props) {
    if (props.secrets().key() == null || props.secrets().key().length() < 32) {
      throw new IllegalStateException("cb.secrets.key (SECRETS_KEY) must be at least 32 characters");
    }
    this.encryptor = Encryptors.delux(props.secrets().key(), props.secrets().salt());
  }

  public String seal(String plain) {
    return encryptor.encrypt(plain);
  }

  public String open(String sealed) {
    return encryptor.decrypt(sealed);
  }
}
