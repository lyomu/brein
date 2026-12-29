package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import com.companybrain.tenancy.RequestHost;
import com.companybrain.tenancy.WorkspacePath;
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
  private final CompanySessions companies;
  private final SsoReturns returns;
  private final CbProperties props;

  SsoController(Sso sso, SsoDomains domains, SessionAuth sessions, Users users, Scim scim, CompanySessions companies, SsoReturns returns,
      CbProperties props) {
    this.companies = companies;
    this.returns = returns;
    this.props = props;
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

  /**
   * Sends the browser to the company's identity provider. On the shared address the state goes into this browser's session
   * too, so the answer only signs in the browser that asked (ADR 0052 point 6).
   */
  @GetMapping("/auth/sso/start")
  void start(HttpServletRequest http, HttpServletResponse res) throws IOException {
    requireCompany(http);
    var started = sso.start();
    if (onPath(http)) returns.remember(http, started.state());
    res.sendRedirect(started.url());
  }

  /** OIDC: the provider sends the browser back here. Any failure goes to the sign-in page with a short reason, never details. */
  @GetMapping("/auth/sso/callback")
  void callback(@RequestParam(required = false) @Nullable String code, @RequestParam(required = false) @Nullable String state,
      HttpServletRequest http, HttpServletResponse res) throws IOException {
    requireCompany(http);
    try {
      var done = sso.callback(code, state);
      if (onPath(http) && done.signedIn() != null && !returns.recall(http, Tokens.sha256(state == null ? "" : state))) {
        throw ApiException.unauthorized("This sign-in was started in another browser.");
      }
      finish(done, http, res);
    } catch (ApiException e) {
      res.sendRedirect("/signin?sso=" + (e.status() == HttpStatus.FORBIDDEN ? "not-a-member" : "failed"));
    }
  }

  /**
   * SAML: the provider posts its signed answer here (HTTP-POST binding). That post comes from the provider's site, so the
   * browser doesn't send our session with it; on the shared address the answer is kept for a minute and the browser is sent
   * on to {@link #finished}, which it reaches with its session.
   */
  @PostMapping(value = "/auth/sso/saml/acs", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
  void samlAnswer(@RequestParam(name = "SAMLResponse", required = false) @Nullable String samlResponse,
      @RequestParam(name = "RelayState", required = false) @Nullable String relayState, HttpServletRequest http, HttpServletResponse res) throws IOException {
    requireCompany(http);
    try {
      var done = sso.samlAnswer(samlResponse, relayState);
      if (onPath(http) && done.signedIn() != null) {
        String ticket = returns.hold(done.signedIn(), TenantContext.require(), Tokens.sha256(relayState == null ? "" : relayState));
        res.setStatus(HttpStatus.SEE_OTHER.value());
        res.setHeader("Location", props.workspaceApiUrl(WorkspacePath.of(http).slug()) + "/auth/sso/finish?ticket=" + ticket);
        return;
      }
      finish(done, http, res);
    } catch (ApiException e) {
      res.sendRedirect("/signin?sso=" + (e.status() == HttpStatus.FORBIDDEN ? "not-a-member" : "failed"));
    }
  }

  /** SAML on the shared address, second half: the browser that started the sign-in, with its session, collects the answer. */
  @GetMapping("/auth/sso/finish")
  void finished(@RequestParam(required = false) @Nullable String ticket, HttpServletRequest http, HttpServletResponse res) throws IOException {
    if (!onPath(http)) throw ApiException.notFound("Not found.");
    var held = returns.take(ticket);
    if (held == null || !held.tenantId().equals(TenantContext.require()) || !returns.recall(http, held.stateHash())) {
      res.sendRedirect("/signin?sso=failed");
      return;
    }
    finish(new Sso.Finished(held.signedIn(), null), http, res);
  }

  private void finish(Sso.Finished done, HttpServletRequest http, HttpServletResponse res) throws IOException {
    if (done.testId() != null) {
      res.sendRedirect(WorkspacePath.page(http, "/admin/sso?test=" + done.testId()));
      return;
    }
    var who = done.signedIn();
    if (onPath(http)) {
      // Opens this company only, through its own provider; it never opens another (ADR 0052 point 5).
      companies.openViaSso(http, res, who);
      users.touchLogin(who.userId());
      res.sendRedirect(WorkspacePath.page(http, "/"));
      return;
    }
    var principal = SessionUser.tenantUser(who.userId(), TenantContext.require(), who.membershipId(), who.name(), who.email());
    sessions.signIn(http, res, principal, Authorities.TENANT_USER);
    http.getSession().setAttribute(SessionFreshnessFilter.VIA_SSO, true);
    users.touchLogin(who.userId());
    res.sendRedirect("/");
  }

  private static boolean onPath(HttpServletRequest http) {
    return WorkspacePath.of(http) != null;
  }

  private static void requireCompany(HttpServletRequest http) {
    AuthController.requireCompany(http);
  }

  /** Our SAML service-provider metadata; its address is also our entity id. */
  @GetMapping(value = "/auth/sso/saml/metadata", produces = "application/samlmetadata+xml")
  String samlMetadata(HttpServletRequest http) {
    requireCompany(http);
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
