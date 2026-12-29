package com.companybrain.identity;

import com.companybrain.shared.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import java.io.Serializable;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * A Google or Microsoft login whose email belongs to an account it isn't linked to (ADR 0053). It waits in this browser's
 * session for ten minutes, and is linked only if the person then signs in with that account's password and asks for it.
 */
@Component
class PendingLinks {
  static final String KEY = "cb.social.pending";

  record Held(SocialLogins.Identity who, Instant at) implements Serializable {}

  private final SocialLogins logins;
  private final SecurityEvents events;

  PendingLinks(SocialLogins logins, SecurityEvents events) {
    this.logins = logins;
    this.events = events;
  }

  void hold(HttpServletRequest http, SocialLogins.Identity who) {
    http.getSession().setAttribute(KEY, new Held(who, Instant.now()));
  }

  /** The login waiting in this session, removed from it, or null if there is none or it is older than ten minutes. */
  @Nullable SocialLogins.Identity take(HttpServletRequest http) {
    var session = http.getSession(false);
    if (session == null || !(session.getAttribute(KEY) instanceof Held held)) return null;
    session.removeAttribute(KEY);
    return held.at().plus(Duration.ofMinutes(10)).isBefore(Instant.now()) ? null : held.who();
  }

  /** Links it to the account whose password was just given, and records that in every company the person belongs to. */
  void link(Users.User user, SocialLogins.Identity who) {
    logins.link(user.id(), who);
    events.record("user.login_linked", user.id(), user.name(), Map.of("provider", who.provider(), "email", who.email(), "how", "password sign-in"));
  }
}
