package com.companybrain.mail;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.TenantContext;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Component;

/**
 * Seals mailbox passwords and tokens. Each workspace gets its own key, worked out from the master
 * key and the workspace id, so one workspace's sealed values can't be opened under another's key.
 * Nothing here is ever logged or sent to a browser.
 */
@Component
public class MailVault {
  private final String master;
  private final String salt;

  MailVault(CbProperties props) {
    this.master = props.secrets().key();
    this.salt = props.secrets().salt();
  }

  private org.springframework.security.crypto.encrypt.TextEncryptor box() {
    return Encryptors.delux(master + ":mail:" + TenantContext.require(), salt);
  }

  public String seal(String plain) {
    return box().encrypt(plain);
  }

  public String open(String sealed) {
    return box().decrypt(sealed);
  }

  /** A secret tied to this workspace and a purpose (for example the address a provider posts bounces to). Not stored anywhere. */
  public String tag(String purpose) {
    try {
      var mac = javax.crypto.Mac.getInstance("HmacSHA256");
      mac.init(new javax.crypto.spec.SecretKeySpec(master.getBytes(java.nio.charset.StandardCharsets.UTF_8), "HmacSHA256"));
      return java.util.HexFormat.of().formatHex(mac.doFinal((purpose + ":" + TenantContext.require()).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    } catch (java.security.GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }
}
