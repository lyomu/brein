package com.companybrain.shared;

import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;

/**
 * Who is signed in, kept in the session. A tenant user is bound to one tenant (the subdomain they
 * signed in on); a platform admin to the platform host only. A support session is a staff member
 * inside one tenant with that tenant's permission (ADR 0041 decision 30): its membershipId is the
 * support session's id, which matches no membership. A person on the shared address (ADR 0052) is
 * bound to no company: each company they open is kept beside them in the session, and a request to
 * one company's path runs as that company's member for that request only.
 */
public record SessionUser(Kind kind, UUID id, UUID tenantId, UUID membershipId, String name, String email,
    Instant signedInAt) implements Serializable {

  public enum Kind { TENANT_USER, PLATFORM_ADMIN, SUPPORT, PERSON }

  public static SessionUser tenantUser(UUID userId, UUID tenantId, UUID membershipId, String name, String email) {
    return new SessionUser(Kind.TENANT_USER, userId, tenantId, membershipId, name, email, Instant.now());
  }

  /** Someone signed in on the shared address, before or between companies (ADR 0052). */
  public static SessionUser person(UUID userId, String name, String email) {
    return new SessionUser(Kind.PERSON, userId, null, null, name, email, Instant.now());
  }

  /** This person as a member of one company they opened, for one request; signedInAt is when they opened it. */
  public SessionUser asMember(UUID tenantId, UUID membershipId, Instant openedAt) {
    return new SessionUser(Kind.TENANT_USER, id, tenantId, membershipId, name, email, openedAt);
  }

  public static SessionUser platformAdmin(UUID adminId, String name, String email) {
    return new SessionUser(Kind.PLATFORM_ADMIN, adminId, null, null, name, email, Instant.now());
  }

  /** A staff member in a support session: never a member, never a seat (ADR 0041 decision 30). */
  public static SessionUser support(UUID staffId, UUID tenantId, UUID sessionId, String staffName) {
    return new SessionUser(Kind.SUPPORT, staffId, tenantId, sessionId, "Company Brain support (" + staffName + ")", "", Instant.now());
  }

  /** The same person, signed in afresh at the given moment (after changing their own password). */
  public SessionUser resignedAt(Instant when) {
    return new SessionUser(kind, id, tenantId, membershipId, name, email, when);
  }

  public boolean isTenantUser() {
    return kind == Kind.TENANT_USER;
  }

  public boolean isPerson() {
    return kind == Kind.PERSON;
  }

  public boolean isSupport() {
    return kind == Kind.SUPPORT;
  }
}
