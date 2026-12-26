package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.SessionUser;
import com.companybrain.tenancy.RequestHost;
import com.companybrain.shared.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
class SsoController {
  private final Sso sso;
  private final SessionAuth sessions;
  private final Users users;
  private final Scim scim;

  SsoController(Sso sso, SessionAuth sessions, Users users, Scim scim) {
    this.scim = scim;
    this.sso = sso;
    this.sessions = sessions;
    this.users = users;
  }

  @GetMapping("/auth/sso/status")
  Sso.SsoStatus status(HttpServletRequest http) {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    return sso.status();
  }

  @GetMapping("/auth/sso/start")
  void start(HttpServletRequest http, HttpServletResponse res) throws IOException {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    res.sendRedirect(sso.start());
  }

  /** The provider sends the browser back here. Any failure goes to the sign-in page with a short reason, never details. */
  @GetMapping("/auth/sso/callback")
  void callback(@RequestParam(required = false) @Nullable String code, @RequestParam(required = false) @Nullable String state,
      HttpServletRequest http, HttpServletResponse res) throws IOException {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    try {
      var who = sso.callback(code, state);
      var principal = SessionUser.tenantUser(who.userId(), com.companybrain.shared.TenantContext.require(), who.membershipId(), who.name(), who.email());
      sessions.signIn(http, res, principal, Authorities.TENANT_USER);
      http.getSession().setAttribute(SessionFreshnessFilter.VIA_SSO, true);
      users.touchLogin(who.userId());
      res.sendRedirect("/");
    } catch (ApiException e) {
      res.sendRedirect("/signin?sso=" + (e.status() == HttpStatus.FORBIDDEN ? "not-a-member" : "failed"));
    }
  }

  @GetMapping("/access/sso")
  Sso.Config config() {
    return sso.config();
  }

  @PutMapping("/access/sso")
  Sso.Config save(@RequestBody Sso.ConfigChange body) {
    return sso.save(body);
  }

  @DeleteMapping("/access/sso")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void remove() {
    sso.remove();
  }

  record TokenBody(String label) {}

  @GetMapping("/access/scim-tokens")
  java.util.List<Scim.TokenView> tokens() {
    return scim.tokens();
  }

  /** The token is shown once, in this answer only. */
  @org.springframework.web.bind.annotation.PostMapping("/access/scim-tokens")
  @ResponseStatus(HttpStatus.CREATED)
  Scim.TokenCreated createToken(@RequestBody TokenBody body) {
    return scim.createToken(body.label());
  }

  @DeleteMapping("/access/scim-tokens/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void revokeToken(@org.springframework.web.bind.annotation.PathVariable java.util.UUID id) {
    scim.revokeToken(id);
  }
}
