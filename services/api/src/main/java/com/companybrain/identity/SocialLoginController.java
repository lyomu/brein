package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.RequestHost;
import com.companybrain.tenancy.TenantDirectory;
import com.companybrain.tenancy.WorkspacePath;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * "Continue with Google" and "Continue with Microsoft" (ADR 0053), on the shared address only: sign-in, sign-up,
 * accepting an invitation, and linking or unlinking in My account. The flow lives in the browser's own session, so the
 * provider's answer only completes a sign-in for the browser that started it.
 */
@RestController
@RequestMapping("/api/v1/auth/social")
class SocialLoginController {
  private static final String FLOW = "cb.social.flow.";

  record Providers(List<String> providers) {}

  record LinkStart(@Nullable String next) {}

  record StartUrl(String url) {}

  /** The person's sign-in methods: whether they have a password, and the provider logins linked to the account. */
  record SignInMethods(boolean hasPassword, List<SocialLogins.Linked> linked, List<String> available) {}

  private final SocialLogins logins;
  private final Users users;
  private final CompanySessions companies;
  private final Invitations invitations;
  private final TenantDirectory tenants;
  private final Signups signups;
  private final PendingLinks pending;
  private final SecurityEvents events;
  private final CbProperties props;
  private final TransactionTemplate tx;

  SocialLoginController(SocialLogins logins, Users users, CompanySessions companies, Invitations invitations, TenantDirectory tenants,
      Signups signups, PendingLinks pending, SecurityEvents events, CbProperties props, PlatformTransactionManager txManager) {
    this.logins = logins;
    this.users = users;
    this.companies = companies;
    this.invitations = invitations;
    this.tenants = tenants;
    this.signups = signups;
    this.pending = pending;
    this.events = events;
    this.props = props;
    this.tx = new TransactionTemplate(txManager);
  }

  /** Which buttons to show: the providers this install has set up. Any page may ask. */
  @GetMapping("/providers")
  Providers providers() {
    return new Providers(logins.configured());
  }

  /**
   * Starts a sign-in (purpose {@code signin}), a sign-up ({@code signup}, with the new workspace's name and address) or an
   * invitation's acceptance ({@code invite}, with the company and the invitation's token). Sends the browser to the provider.
   */
  @GetMapping("/{provider}/start")
  void start(@PathVariable String provider, @RequestParam(defaultValue = "signin") String purpose, @RequestParam(required = false) @Nullable String next,
      @RequestParam(required = false) @Nullable String company, @RequestParam(required = false) @Nullable String invite,
      @RequestParam(required = false) @Nullable String organisationName, @RequestParam(required = false) @Nullable String subdomain,
      @RequestParam(required = false) @Nullable String name, HttpServletRequest http, HttpServletResponse res) throws IOException {
    requireApp(http);
    UUID tenantId = null;
    switch (purpose) {
      case "signin" -> { }
      case "signup" -> {
        signups.requireOpen();
        if (blank(organisationName) || blank(subdomain)) throw ApiException.badRequest("invalid_signup", "Give the organisation's name and address first.");
      }
      case "invite" -> {
        if (blank(company) || blank(invite)) throw ApiException.badRequest("invalid_invitation", "This invitation link is incomplete.");
        var tenant = tenants.findBySlug(company.strip().toLowerCase(java.util.Locale.ROOT))
            .orElseThrow(() -> ApiException.notFound("This invitation is invalid or has expired."));
        tenantId = tenant.id();
        // The company may have turned this provider off.
        boolean allowed = as(tenantId, () -> invitations.loginsHere().contains(provider));
        if (!allowed) throw ApiException.notFound("That sign-in option isn't available here.");
      }
      default -> throw ApiException.badRequest("invalid_purpose", "Unknown sign-in purpose.");
    }
    var begun = logins.begin(provider, purpose, safeNext(next), null, tenantId, invite, organisationName, subdomain, name);
    http.getSession().setAttribute(FLOW + begun.state(), begun.flow());
    res.sendRedirect(begun.url());
  }

  /** Starts linking a provider to the signed-in person's account, from My account. A POST, so another site can't start it. */
  @PostMapping("/{provider}/link")
  StartUrl link(@PathVariable String provider, @RequestBody(required = false) @Nullable LinkStart body, HttpServletRequest http) {
    requireApp(http);
    var person = requirePerson();
    var begun = logins.begin(provider, "link", safeNext(body == null ? null : body.next()), person.id(), null, null, null, null, null);
    http.getSession().setAttribute(FLOW + begun.state(), begun.flow());
    return new StartUrl(begun.url());
  }

  @GetMapping("/logins")
  SignInMethods methods(HttpServletRequest http) {
    requireApp(http);
    var person = requirePerson();
    var user = users.findById(person.id()).orElseThrow(() -> ApiException.unauthorized("Sign in to continue."));
    return new SignInMethods(user.passwordHash() != null, logins.linked(user.id()), logins.configured());
  }

  /** Unlinks a provider, but never the account's only way in. */
  @DeleteMapping("/logins/{provider}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unlink(@PathVariable String provider, HttpServletRequest http) {
    requireApp(http);
    var person = requirePerson();
    var user = users.findById(person.id()).orElseThrow(() -> ApiException.unauthorized("Sign in to continue."));
    logins.unlink(user.id(), provider, user.passwordHash() != null);
    events.record("user.login_unlinked", user.id(), user.name(), Map.of("provider", provider));
  }

  /** The provider sends the browser back here. Every outcome is a page; failures carry a short reason, never details. */
  @GetMapping("/{provider}/callback")
  void callback(@PathVariable String provider, @RequestParam(required = false) @Nullable String code, @RequestParam(required = false) @Nullable String state,
      @RequestParam(required = false) @Nullable String error, HttpServletRequest http, HttpServletResponse res) throws IOException {
    requireApp(http);
    var session = http.getSession(false);
    SocialLogins.Flow flow = null;
    if (session != null && state != null && session.getAttribute(FLOW + state) instanceof SocialLogins.Flow f) {
      session.removeAttribute(FLOW + state);
      flow = f;
    }
    if (flow == null || flow.expired() || !flow.provider().equals(provider)) {
      res.sendRedirect(page("/signin", "failed", provider, null, null));
      return;
    }
    if (error != null || blank(code)) {
      res.sendRedirect(back(flow, "cancelled", null));
      return;
    }
    SocialLogins.Identity who;
    try {
      who = logins.finish(flow, code);
    } catch (ApiException e) {
      res.sendRedirect(back(flow, "failed", null));
      return;
    }
    try {
      switch (flow.purpose()) {
        case "signin" -> signIn(flow, who, http, res);
        case "signup" -> signUp(flow, who, http, res);
        case "invite" -> acceptInvitation(flow, who, http, res);
        case "link" -> linkToAccount(flow, who, res);
        default -> res.sendRedirect(page("/signin", "failed", provider, null, null));
      }
    } catch (ApiException e) {
      res.sendRedirect(back(flow, e.code(), null));
    }
  }

  private void signIn(SocialLogins.Flow flow, SocialLogins.Identity who, HttpServletRequest http, HttpServletResponse res) throws IOException {
    var linked = logins.userFor(who.provider(), who.subject()).flatMap(users::findById);
    if (linked.isPresent()) {
      finishSignIn(flow, who, linked.get(), http, res);
      return;
    }
    if (who.emailVerified() && users.findByEmail(who.email()).isPresent()) {
      // Never linked silently: the person signs in with that account's password once, and the link is made then.
      pending.hold(http, who);
      res.sendRedirect(page("/signin", "link", who.provider(), who.email(), flow.next()));
      return;
    }
    res.sendRedirect(page("/signin", "no-account", who.provider(), null, flow.next()));
  }

  private void finishSignIn(SocialLogins.Flow flow, SocialLogins.Identity who, Users.User user, HttpServletRequest http, HttpServletResponse res)
      throws IOException {
    companies.signInWithProvider(http, res, user, who.provider());
    logins.touch(who.provider(), who.subject());
    if (user.mfaEnabled()) {
      res.sendRedirect(page("/signin", "code", who.provider(), null, flow.next()));
      return;
    }
    users.touchLogin(user.id());
    res.sendRedirect(flow.next() != null ? flow.next() : page("/signin", "done", who.provider(), null, null));
  }

  private void signUp(SocialLogins.Flow flow, SocialLogins.Identity who, HttpServletRequest http, HttpServletResponse res) throws IOException {
    var linked = logins.userFor(who.provider(), who.subject()).flatMap(users::findById);
    if (linked.isPresent()) {
      // Already has an account through this login: sign in, and add the workspace from there with the password-less form later.
      finishSignIn(flow, who, linked.get(), http, res);
      return;
    }
    if (!who.emailVerified()) {
      res.sendRedirect(props.rootUrl() + "/start?social=unverified&provider=" + who.provider());
      return;
    }
    if (users.findByEmail(who.email()).isPresent()) {
      pending.hold(http, who);
      res.sendRedirect(page("/signin", "link", who.provider(), who.email(), null));
      return;
    }
    Signups.Created created;
    try {
      // The account, its link and the workspace are made together, so a failure leaves no account without a way in.
      created = signups.create(flow.organisationName(), flow.subdomain(), () -> {
        UUID id = users.create(who.email(), blank(flow.name()) ? who.name() : flow.name().strip(), null);
        logins.link(id, who);
        return id;
      });
    } catch (ApiException e) {
      res.sendRedirect(props.rootUrl() + "/start?social=" + enc(e.code()) + "&provider=" + who.provider());
      return;
    }
    var user = users.findById(created.userId()).orElseThrow();
    events.record("user.login_linked", user.id(), user.name(), Map.of("provider", who.provider(), "email", who.email(), "how", "sign-up"));
    companies.signInWithProvider(http, res, user, who.provider());
    logins.touch(who.provider(), who.subject());
    users.touchLogin(user.id());
    res.sendRedirect("/w/" + created.slug());
  }

  private void acceptInvitation(SocialLogins.Flow flow, SocialLogins.Identity who, HttpServletRequest http, HttpServletResponse res)
      throws IOException {
    var tenant = tenants.findById(flow.tenantId()).orElseThrow(() -> ApiException.notFound("This invitation is invalid or has expired."));
    UUID linkedUser = logins.userFor(who.provider(), who.subject()).orElse(null);
    var accepted = as(tenant.id(), () -> invitations.acceptProven(flow.invitation(), who, linkedUser, userId -> logins.link(userId, who)));
    var user = users.findById(accepted.userId()).orElseThrow();
    if (linkedUser == null) {
      events.record("user.login_linked", user.id(), user.name(), Map.of("provider", who.provider(), "email", who.email(), "how", "invitation"));
    }
    companies.signInWithProvider(http, res, user, who.provider());
    logins.touch(who.provider(), who.subject());
    String home = "/w/" + tenant.slug() + "/";
    if (user.mfaEnabled()) {
      res.sendRedirect(page("/signin", "code", who.provider(), null, home));
      return;
    }
    users.touchLogin(user.id());
    res.sendRedirect(home);
  }

  private void linkToAccount(SocialLogins.Flow flow, SocialLogins.Identity who, HttpServletResponse res) throws IOException {
    var person = CompanySessions.person();
    if (person == null || !person.id().equals(flow.userId())) throw new ApiException(HttpStatus.UNAUTHORIZED, "signed_out", "Sign in again.");
    logins.link(person.id(), who);
    var user = users.findById(person.id()).orElseThrow();
    events.record("user.login_linked", user.id(), user.name(), Map.of("provider", who.provider(), "email", who.email(), "how", "my account"));
    res.sendRedirect(withParam(flow.next() == null ? "/signin" : flow.next(), "social", "linked") + "&provider=" + who.provider());
  }

  // ---- Helpers ----

  private <T> T as(UUID tenantId, java.util.function.Supplier<T> work) {
    UUID before = TenantContext.current().orElse(null);
    TenantContext.set(tenantId);
    try {
      return tx.execute(s -> work.get());
    } finally {
      if (before == null) TenantContext.clear();
      else TenantContext.set(before);
    }
  }

  /** Where a failure sends the browser: back to the page the flow started from, with a short reason. */
  private String back(SocialLogins.Flow flow, String reason, @Nullable String email) {
    return switch (flow.purpose()) {
      case "signup" -> props.rootUrl() + "/start?social=" + enc(reason) + "&provider=" + flow.provider();
      case "invite" -> {
        var tenant = flow.tenantId() == null ? null : tenants.findById(flow.tenantId()).orElse(null);
        yield tenant == null ? page("/signin", reason, flow.provider(), email, null)
            : "/w/" + tenant.slug() + "/invite/" + enc(flow.invitation()) + "?social=" + enc(reason) + "&provider=" + flow.provider();
      }
      case "link" -> withParam(flow.next() == null ? "/signin" : flow.next(), "social", reason) + "&provider=" + flow.provider();
      default -> page("/signin", reason, flow.provider(), email, flow.next());
    };
  }

  private static String page(String path, String social, String provider, @Nullable String email, @Nullable String next) {
    return path + "?social=" + enc(social) + "&provider=" + enc(provider) + (email == null ? "" : "&email=" + enc(email))
        + (next == null ? "" : "&next=" + enc(next));
  }

  private static String withParam(String path, String key, String value) {
    return path + (path.contains("?") ? "&" : "?") + key + "=" + enc(value);
  }

  /** Only a path on this site, so the answer can't send someone elsewhere. */
  static @Nullable String safeNext(@Nullable String next) {
    if (next == null || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.length() > 500) return null;
    return next;
  }

  private static void requireApp(HttpServletRequest http) {
    if (RequestHost.of(http).kind() != RequestHost.Kind.APP || WorkspacePath.of(http) != null) throw ApiException.notFound("Not found.");
  }

  private static com.companybrain.shared.SessionUser requirePerson() {
    var person = CompanySessions.person();
    if (person == null) throw ApiException.unauthorized("Sign in to continue.");
    return person;
  }

  private static boolean blank(@Nullable String s) {
    return s == null || s.isBlank();
  }

  private static String enc(@Nullable String v) {
    return URLEncoder.encode(v == null ? "" : v, StandardCharsets.UTF_8);
  }
}
