package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.tenancy.RequestHost;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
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
  private final SsoDomains domains;
  private final SessionAuth sessions;
  private final Users users;
  private final Scim scim;

  SsoController(Sso sso, SsoDomains domains, SessionAuth sessions, Users users, Scim scim) {
    this.scim = scim;
    this.sso = sso;
    this.domains = domains;
    this.sessions = sessions;
    this.users = users;
  }

  @GetMapping("/auth/sso/status")
  Sso.SsoStatus status(HttpServletRequest http) {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    return sso.status();
  }

  /** On the main site: which workspace's single sign-on an address belongs to, from its verified domain. */
  @GetMapping("/auth/sso/discover")
  SsoDomains.Discovery discover(@RequestParam(required = false) @Nullable String email) {
    return domains.discover(email);
  }

  @GetMapping("/auth/sso/start")
  void start(HttpServletRequest http, HttpServletResponse res) throws IOException {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    res.sendRedirect(sso.start());
  }

  /** OIDC: the provider sends the browser back here. Any failure goes to the sign-in page with a short reason, never details. */
  @GetMapping("/auth/sso/callback")
  void callback(@RequestParam(required = false) @Nullable String code, @RequestParam(required = false) @Nullable String state,
      HttpServletRequest http, HttpServletResponse res) throws IOException {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    try {
      finish(sso.callback(code, state), http, res);
    } catch (ApiException e) {
      res.sendRedirect("/signin?sso=" + (e.status() == HttpStatus.FORBIDDEN ? "not-a-member" : "failed"));
    }
  }

  /** SAML: the provider posts its signed answer here (HTTP-POST binding). */
  @PostMapping(value = "/auth/sso/saml/acs", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
  void samlAnswer(@RequestParam(name = "SAMLResponse", required = false) @Nullable String samlResponse,
      @RequestParam(name = "RelayState", required = false) @Nullable String relayState, HttpServletRequest http, HttpServletResponse res) throws IOException {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    try {
      finish(sso.samlAnswer(samlResponse, relayState), http, res);
    } catch (ApiException e) {
      res.sendRedirect("/signin?sso=" + (e.status() == HttpStatus.FORBIDDEN ? "not-a-member" : "failed"));
    }
  }

  private void finish(Sso.Finished done, HttpServletRequest http, HttpServletResponse res) throws IOException {
    if (done.testId() != null) {
      res.sendRedirect("/admin/sso?test=" + done.testId());
      return;
    }
    var who = done.signedIn();
    var principal = SessionUser.tenantUser(who.userId(), com.companybrain.shared.TenantContext.require(), who.membershipId(), who.name(), who.email());
    sessions.signIn(http, res, principal, Authorities.TENANT_USER);
    http.getSession().setAttribute(SessionFreshnessFilter.VIA_SSO, true);
    users.touchLogin(who.userId());
    res.sendRedirect("/");
  }

  /** Our SAML service-provider metadata; its address is also our entity id. */
  @GetMapping(value = "/auth/sso/saml/metadata", produces = "application/samlmetadata+xml")
  String samlMetadata(HttpServletRequest http) {
    AuthController.requireHost(http, RequestHost.Kind.TENANT);
    return sso.spMetadata();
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

  /** Starts a test sign-in; the browser goes to the URL and comes back to /admin/sso?test=&lt;id&gt;. */
  @PostMapping("/access/sso/test")
  Sso.TestStart startTest() {
    return sso.startTest();
  }

  @GetMapping("/access/sso/tests/{id}")
  Sso.TestResult test(@PathVariable UUID id) {
    return sso.test(id);
  }

  record CertificateBody(String certificate) {}

  @PostMapping("/access/sso/certificates")
  Sso.Config addCertificate(@RequestBody CertificateBody body) {
    return sso.addCertificate(body.certificate());
  }

  @DeleteMapping("/access/sso/certificates/{fingerprint}")
  Sso.Config removeCertificate(@PathVariable String fingerprint) {
    return sso.removeCertificate(fingerprint);
  }

  record SsoDomainBody(String domain) {}

  @GetMapping("/access/sso/domains")
  List<SsoDomains.SsoDomain> domains() {
    return sso.domains();
  }

  @PostMapping("/access/sso/domains")
  @ResponseStatus(HttpStatus.CREATED)
  SsoDomains.SsoDomain addDomain(@RequestBody SsoDomainBody body) {
    return sso.addDomain(body.domain());
  }

  @PostMapping("/access/sso/domains/{domain}/verify")
  SsoDomains.SsoDomain verifyDomain(@PathVariable String domain) {
    return sso.verifyDomain(domain);
  }

  @DeleteMapping("/access/sso/domains/{domain}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeDomain(@PathVariable String domain) {
    sso.removeDomain(domain);
  }

  record TokenBody(String label) {}

  @GetMapping("/access/scim-tokens")
  List<Scim.TokenView> tokens() {
    return scim.tokens();
  }

  /** The token is shown once, in this answer only. */
  @PostMapping("/access/scim-tokens")
  @ResponseStatus(HttpStatus.CREATED)
  Scim.TokenCreated createToken(@RequestBody TokenBody body) {
    return scim.createToken(body.label());
  }

  @DeleteMapping("/access/scim-tokens/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void revokeToken(@PathVariable UUID id) {
    scim.revokeToken(id);
  }
}
