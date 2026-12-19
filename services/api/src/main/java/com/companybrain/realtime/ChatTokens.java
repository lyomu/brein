package com.companybrain.realtime;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.SessionUser;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * HS256 tokens for the chat gateway. Claims: sub (membership id), tenant, slug, name, aud
 * "cb-chat", a one-minute expiry. The gateway checks the slug against the socket's origin.
 */
@Component
public class ChatTokens {
  public static final String AUDIENCE = "cb-chat";
  private final byte[] secret;
  private final int ttlSeconds;

  ChatTokens(CbProperties props) {
    byte[] s = props.chat().tokenSecret() == null ? new byte[0] : props.chat().tokenSecret().getBytes(StandardCharsets.UTF_8);
    if (s.length < 32) throw new IllegalStateException("cb.chat.token-secret (CHAT_TOKEN_SECRET) must be at least 32 bytes");
    this.secret = s;
    this.ttlSeconds = props.chat().tokenTtlSeconds() > 0 ? props.chat().tokenTtlSeconds() : 60;
  }

  public String issue(SessionUser user, String slug) {
    Instant now = Instant.now();
    var claims = new JWTClaimsSet.Builder()
        .subject(user.membershipId().toString())
        .audience(AUDIENCE)
        .claim("tenant", user.tenantId().toString())
        .claim("slug", slug)
        .claim("name", user.name())
        .issueTime(Date.from(now))
        .expirationTime(Date.from(now.plusSeconds(ttlSeconds)))
        .jwtID(UUID.randomUUID().toString())
        .build();
    try {
      var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
      jwt.sign(new MACSigner(secret));
      return jwt.serialize();
    } catch (JOSEException e) {
      throw new IllegalStateException(e);
    }
  }

  public static final String PAGE_AUDIENCE = "cb-page";

  /** A token to join one wiki page's live channel; issue only after checking the person may open it. */
  public String issuePage(SessionUser user, UUID pageId, boolean canEdit) {
    Instant now = Instant.now();
    var claims = new JWTClaimsSet.Builder()
        .subject(user.membershipId().toString())
        .audience(PAGE_AUDIENCE)
        .claim("tenant", user.tenantId().toString())
        .claim("page", pageId.toString())
        .claim("edit", canEdit)
        .issueTime(Date.from(now))
        .expirationTime(Date.from(now.plusSeconds(ttlSeconds)))
        .jwtID(UUID.randomUUID().toString())
        .build();
    try {
      var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
      jwt.sign(new MACSigner(secret));
      return jwt.serialize();
    } catch (JOSEException e) {
      throw new IllegalStateException(e);
    }
  }

  public static final String ROOM_AUDIENCE = "cb-room";

  /** A token to join one chat channel's live room (typing, who is here); issue only to its members. */
  public String issueRoom(SessionUser user, UUID channelId) {
    Instant now = Instant.now();
    var claims = new JWTClaimsSet.Builder()
        .subject(user.membershipId().toString())
        .audience(ROOM_AUDIENCE)
        .claim("tenant", user.tenantId().toString())
        .claim("room", channelId.toString())
        .issueTime(Date.from(now))
        .expirationTime(Date.from(now.plusSeconds(ttlSeconds)))
        .jwtID(UUID.randomUUID().toString())
        .build();
    try {
      var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
      jwt.sign(new MACSigner(secret));
      return jwt.serialize();
    } catch (JOSEException e) {
      throw new IllegalStateException(e);
    }
  }

  public int ttlSeconds() {
    return ttlSeconds;
  }
}
