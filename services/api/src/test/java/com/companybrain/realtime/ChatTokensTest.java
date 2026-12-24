package com.companybrain.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.SessionUser;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.SignedJWT;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ChatTokensTest {
  private static CbProperties props(String secret) {
    return new CbProperties("localhost", "admin", "http://{slug}.localhost:3000", true, "x@y.z",
        new CbProperties.Secrets("k".repeat(32), "5c0744940b5c369b"), new CbProperties.Chat(secret, 60),
        new CbProperties.Events(false, "cb:events", 8), new CbProperties.Platform(null, null, null, null, null));
  }

  @Test
  void issuesAShortLivedSignedTokenBoundToTheTenant() throws Exception {
    String secret = "s".repeat(40);
    var user = SessionUser.tenantUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "Amara Okafor", "amara@example.com");
    var jwt = SignedJWT.parse(new ChatTokens(props(secret)).issue(user, "acme"));
    assertThat(jwt.verify(new MACVerifier(secret.getBytes()))).isTrue();
    var claims = jwt.getJWTClaimsSet();
    assertThat(claims.getSubject()).isEqualTo(user.membershipId().toString());
    assertThat(claims.getStringClaim("tenant")).isEqualTo(user.tenantId().toString());
    assertThat(claims.getStringClaim("slug")).isEqualTo("acme");
    assertThat(claims.getAudience()).containsExactly(ChatTokens.AUDIENCE);
    long life = claims.getExpirationTime().getTime() - claims.getIssueTime().getTime();
    assertThat(life).isEqualTo(60_000);
    assertThat(jwt.verify(new MACVerifier("o".repeat(40).getBytes()))).isFalse();
  }

  @Test
  void refusesAWeakSecret() {
    assertThatThrownBy(() -> new ChatTokens(props("short"))).isInstanceOf(IllegalStateException.class);
  }
}
