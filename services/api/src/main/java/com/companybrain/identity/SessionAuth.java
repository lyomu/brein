package com.companybrain.identity;

import com.companybrain.shared.SessionUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.stereotype.Component;

/** Puts a principal into the session, with a fresh session id (no session fixation). */
@Component
public class SessionAuth {
  private final SecurityContextRepository contexts;

  SessionAuth(SecurityContextRepository contexts) {
    this.contexts = contexts;
  }

  public void signIn(HttpServletRequest request, HttpServletResponse response, SessionUser user, String... authorities) {
    var auth = UsernamePasswordAuthenticationToken.authenticated(user, null,
        List.of(authorities).stream().map(SimpleGrantedAuthority::new).toList());
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(auth);
    SecurityContextHolder.setContext(context);
    request.getSession(true);
    request.changeSessionId();
    contexts.saveContext(context, request, response);
  }

  public void signOut(HttpServletRequest request) {
    SecurityContextHolder.clearContext();
    var session = request.getSession(false);
    if (session != null) session.invalidate();
  }

  /** Counts failed second-factor attempts in the session; after five the session is dropped. */
  public boolean tooManyFailures(HttpServletRequest request) {
    var session = request.getSession(false);
    if (session == null) return true;
    Integer n = (Integer) session.getAttribute("cb.mfaFailures");
    int next = n == null ? 1 : n + 1;
    session.setAttribute("cb.mfaFailures", next);
    return next >= 5;
  }
}
