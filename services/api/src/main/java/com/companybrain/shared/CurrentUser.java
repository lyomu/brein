package com.companybrain.shared;

import java.util.Optional;
import org.springframework.security.core.context.SecurityContextHolder;

/** The fully signed-in principal of the current request, if any. */
public final class CurrentUser {
  private CurrentUser() {}

  public static Optional<SessionUser> get() {
    var auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth != null && auth.getPrincipal() instanceof SessionUser user) return Optional.of(user);
    return Optional.empty();
  }

  public static SessionUser require() {
    return get().orElseThrow(() -> ApiException.unauthorized("Sign in to continue."));
  }
}
