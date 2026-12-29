package com.companybrain.identity;

import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.Serializable;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The session on the shared address (ADR 0052 point 4). It holds one person; each company they open is
 * its own attribute beside them ({@link #OPEN_PREFIX} + tenant id), so two tabs opening two companies at
 * once can't overwrite each other, and a rule that fails closes that company only.
 */
@Component
public class CompanySessions {
  static final String OPEN_PREFIX = "cb.open.";
  static final String SEEN_PREFIX = "cb.seen.";
  /** The person finished two-step sign-in in this session. */
  static final String TWO_STEP = "cb.twoStep";
  /**
   * The person proved the account itself, with their password or a linked Google or Microsoft login (ADR 0053), not
   * only through one company's single sign-on.
   */
  static final String PASSWORD = "cb.passwordProven";
  /** Which provider proved the account ("google" or "microsoft"), when it wasn't the password. */
  static final String VIA_PROVIDER = "cb.viaProvider";
  /** The person's own sign-in, kept for this request while it runs as one company's member. */
  static final String PERSON_AUTH = CompanySessions.class.getName() + ".person";

  /** One company this person opened: which membership, when (session length and "sign everyone out" count from here), and how. */
  public record Opened(UUID tenantId, UUID membershipId, Instant openedAt, boolean viaSso) implements Serializable {}

  /** The answer for a company someone can't open because it isn't theirs, or doesn't exist: the same either way. */
  static ApiException notFound() {
    return new ApiException(HttpStatus.NOT_FOUND, "unknown_tenant", "There's no organisation at this address.");
  }

  private final SessionAuth sessions;
  private final SecurityContextRepository contexts;
  private final Memberships memberships;
  private final TenantDirectory tenants;
  private final PermissionService permissions;
  private final Sso sso;
  private final ObjectProvider<WorkspaceSettings> settings;
  private final CbProperties props;
  private final AuditLog audit;
  private final TransactionTemplate tx;

  CompanySessions(SessionAuth sessions, SecurityContextRepository contexts, Memberships memberships, TenantDirectory tenants,
      PermissionService permissions, Sso sso, ObjectProvider<WorkspaceSettings> settings, CbProperties props, AuditLog audit,
      PlatformTransactionManager txManager) {
    this.sessions = sessions;
    this.contexts = contexts;
    this.memberships = memberships;
    this.tenants = tenants;
    this.permissions = permissions;
    this.sso = sso;
    this.settings = settings;
    this.props = props;
    this.audit = audit;
    this.tx = new TransactionTemplate(txManager);
  }

  // ---- The person ----

  /**
   * Signs a person in on the shared address with their password. Anyone else's session, and anything they had open,
   * ends first: a session never holds two people.
   */
  void signInPerson(HttpServletRequest http, HttpServletResponse res, Users.User user) {
    var current = SecurityContextHolder.getContext().getAuthentication();
    var session = http.getSession(false);
    boolean samePerson = current != null && current.getPrincipal() instanceof SessionUser u && u.isPerson() && u.id().equals(user.id());
    if (session != null && !samePerson) {
      SecurityContextHolder.clearContext();
      session.invalidate();
    }
    var person = SessionUser.person(user.id(), user.name(), user.email());
    sessions.signIn(http, res, person, user.mfaEnabled() ? Authorities.MFA_PENDING : Authorities.PERSON);
    var fresh = http.getSession();
    fresh.setAttribute(PASSWORD, true);
    fresh.setAttribute(TWO_STEP, false);
    fresh.removeAttribute(VIA_PROVIDER);
  }

  /**
   * Signs a person in through a Google or Microsoft login linked to their account (ADR 0053). It proves the account as a
   * password does, so companies open under the same rules, and each company can refuse that provider.
   */
  void signInWithProvider(HttpServletRequest http, HttpServletResponse res, Users.User user, String provider) {
    signInPerson(http, res, user);
    http.getSession().setAttribute(VIA_PROVIDER, provider);
  }

  /**
   * Opens one company through its own single sign-on (ADR 0052 point 5). If this browser had someone else signed in, or
   * nobody, the session starts afresh with this person, and it counts as no proof of their password: so it opens this
   * company only, and every other company still asks for the password. The same person already signed in keeps their session.
   */
  void openViaSso(HttpServletRequest http, HttpServletResponse res, Sso.SignedIn who) {
    UUID tenantId = TenantContext.require();
    var current = person();
    if (current == null || !current.id().equals(who.userId())) {
      var session = http.getSession(false);
      if (session != null) {
        SecurityContextHolder.clearContext();
        session.invalidate();
      }
      sessions.signIn(http, res, SessionUser.person(who.userId(), who.name(), who.email()), Authorities.PERSON);
      var fresh = http.getSession();
      fresh.setAttribute(PASSWORD, false);
      fresh.setAttribute(TWO_STEP, false);
    }
    http.getSession().setAttribute(OPEN_PREFIX + tenantId, new Opened(tenantId, who.membershipId(), Instant.now(), true));
  }

  /** The person's second step worked: they are now fully signed in. */
  void completeTwoStep(HttpServletRequest http, HttpServletResponse res, SessionUser pending) {
    sessions.signIn(http, res, pending, Authorities.PERSON);
    http.getSession().setAttribute(TWO_STEP, true);
  }

  static boolean twoStepDone(HttpServletRequest http) {
    var session = http.getSession(false);
    return session != null && Boolean.TRUE.equals(session.getAttribute(TWO_STEP));
  }

  static boolean passwordProven(HttpServletRequest http) {
    var session = http.getSession(false);
    return session != null && Boolean.TRUE.equals(session.getAttribute(PASSWORD));
  }

  /** The signed-in person on the shared address, fully signed in, or null. */
  static @Nullable SessionUser person() {
    var auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth == null || !(auth.getPrincipal() instanceof SessionUser user) || !user.isPerson()) return null;
    return auth.getAuthorities().stream().anyMatch(a -> Authorities.PERSON.equals(a.getAuthority())) ? user : null;
  }

  /**
   * After the person changed their password from a company's page: the person counts as signed in from then, and so does
   * every company they have open here, so this session carries on while every other one ends.
   */
  void resignPerson(HttpServletRequest http, HttpServletResponse res, Instant at) {
    var auth = (Authentication) http.getAttribute(PERSON_AUTH);
    if (auth == null || !(auth.getPrincipal() instanceof SessionUser person)) throw new IllegalStateException("No person on this request");
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(person.resignedAt(at), null, auth.getAuthorities()));
    contexts.saveContext(context, http, res);
    var session = http.getSession(false);
    if (session == null) return;
    for (String name : List.copyOf(java.util.Collections.list(session.getAttributeNames()))) {
      if (name.startsWith(OPEN_PREFIX) && session.getAttribute(name) instanceof Opened o) {
        session.setAttribute(name, new Opened(o.tenantId(), o.membershipId(), at, o.viaSso()));
      }
    }
  }

  // ---- Companies ----

  static @Nullable Opened opened(HttpServletRequest http, UUID tenantId) {
    var session = http.getSession(false);
    return session != null && session.getAttribute(OPEN_PREFIX + tenantId) instanceof Opened o ? o : null;
  }

  static void close(HttpServletRequest http, UUID tenantId) {
    var session = http.getSession(false);
    if (session == null) return;
    session.removeAttribute(OPEN_PREFIX + tenantId);
    session.removeAttribute(SEEN_PREFIX + tenantId);
  }

  /** After "sign everyone out" from this company's page: the caller counts as having opened it from then, and carries on. */
  static void reopenedAt(HttpServletRequest http, UUID tenantId, Instant at) {
    var o = opened(http, tenantId);
    if (o != null) http.getSession().setAttribute(OPEN_PREFIX + tenantId, new Opened(o.tenantId(), o.membershipId(), at, o.viaSso()));
  }

  /** When this company last saw a request from this session, for its idle time. */
  static @Nullable Long lastSeen(HttpSession session, UUID tenantId) {
    return session.getAttribute(SEEN_PREFIX + tenantId) instanceof Long l ? l : null;
  }

  static void seen(HttpSession session, UUID tenantId, long when) {
    session.setAttribute(SEEN_PREFIX + tenantId, when);
  }

  /**
   * Opens a company for the signed-in person, applying its own rules (ADR 0052 points 4 and 5): an active member, from an
   * allowed network, and with a password only where single sign-on isn't required, except an owner who has done two-step,
   * which is recorded. Someone who isn't a member gets exactly the answer for a company that doesn't exist.
   */
  TenantDirectory.Tenant open(HttpServletRequest http, SessionUser person, String slug) {
    var tenant = tenants.findBySlug(slug == null ? "" : slug.strip().toLowerCase(java.util.Locale.ROOT)).orElseThrow(CompanySessions::notFound);
    TenantContext.set(tenant.id());
    var membership = memberships.findActiveByUser(person.id()).orElseThrow(CompanySessions::notFound);
    if (!tenant.active()) throw new ApiException(HttpStatus.FORBIDDEN, "tenant_suspended", "This organisation is suspended. Contact Company Brain support.");
    var policy = settings.getIfAvailable();
    if (policy != null && !IpRules.allowed(policy.policy().ipAllow(), IpRules.clientIp(http, props))) {
      throw new ApiException(HttpStatus.FORBIDDEN, "ip_not_allowed", "This workspace only allows sign-in from its office network.");
    }
    if (!passwordProven(http)) {
      // A sign-in through one company's single sign-on never opens another (ADR 0052 point 5).
      throw new ApiException(HttpStatus.FORBIDDEN, "password_required", "Sign in with your password to open this workspace.");
    }
    if (http.getSession().getAttribute(VIA_PROVIDER) instanceof String provider && policy != null && !policy.policy().allowsLogin(provider)) {
      throw new ApiException(HttpStatus.FORBIDDEN, "provider_not_allowed",
          "This workspace doesn't allow signing in with " + SocialLogins.label(provider) + ". Sign in with your password instead.");
    }
    if (sso.status().enforced()) {
      // The owners' way in when the identity provider fails is their password, never Google or Microsoft (ADR 0053).
      boolean viaProvider = http.getSession().getAttribute(VIA_PROVIDER) != null;
      if (viaProvider || !permissions.tenantRoles(membership.id()).contains("owner")) {
        throw new ApiException(HttpStatus.FORBIDDEN, "sso_required", "This workspace uses single sign-on. Use the single sign-on button instead.");
      }
      if (!twoStepDone(http)) {
        throw ssoNeedsTwoStep();
      }
      recordOwnerPassword(person.id(), person.name(), membership.id(), "shared address");
    }
    http.getSession().setAttribute(OPEN_PREFIX + tenant.id(), new Opened(tenant.id(), membership.id(), Instant.now(), false));
    return tenant;
  }

  static ApiException ssoNeedsTwoStep() {
    return new ApiException(HttpStatus.FORBIDDEN, "sso_requires_two_step",
        "This workspace uses single sign-on. Owners can sign in with a password only with two-step verification turned on.");
  }

  /** An owner used their password while single sign-on is required: allowed as a way in, and recorded (ADR 0052 point 5). */
  void recordOwnerPassword(UUID userId, String name, UUID membershipId, String where) {
    tx.executeWithoutResult(s -> audit.recordAs("user", userId, name, "sso.owner_password_sign_in", "membership", membershipId,
        Map.of("where", where, "twoStep", true)));
  }

  /** The company's member for this request, built from the person and what they opened. Never saved to the session. */
  static Authentication memberFor(SessionUser person, Opened opened) {
    return UsernamePasswordAuthenticationToken.authenticated(person.asMember(opened.tenantId(), opened.membershipId(), opened.openedAt()), null,
        List.of(new SimpleGrantedAuthority(Authorities.TENANT_USER)));
  }
}
