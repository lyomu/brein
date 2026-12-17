# 0008. Sign-in inside the API with Spring Security; Keycloak as fallback

**Status:** Accepted · 2026-12-17

## Decision
- **Sessions are server-side.** They live in Redis (Spring Session). The cookie is `CB_SESSION`: HttpOnly, SameSite=Lax, one subdomain only, with a new session id at every sign-in. CSRF protection uses a readable `XSRF-TOKEN` cookie that's echoed in a header.
- **Passwords** are hashed with Argon2, with at least 12 characters. An unknown email takes as long to check as a wrong password. Ten failures in 15 minutes lock that account's sign-in for the rest of the window.
- **Two-step verification** uses TOTP (authenticator apps). Secrets are encrypted at rest. A session that has passed the password but not the code can do nothing except enter the code. Five wrong codes end the session.
- **Platform admins** have separate accounts on `admin.<domain>`, must enrol an authenticator app at first sign-in (for local development only, `PLATFORM_REQUIRE_MFA=false` skips this; it defaults to on), and can create, suspend and reactivate tenants, but can't read tenant content.
- **Permissions** are a hybrid of roles and item grants:
  - roles carry down a hierarchy: tenant > organisation > department > child department > team
  - item-level sharing uses viewer, commenter, editor and owner
  - guests get no roles
  - an AI agent may only do what both it and the person invoking it may do
  - every check goes through `PermissionService`
- **Keycloak** remains the fallback if enterprise SSO (SAML, SCIM) outgrows this, in Phase 5.

## Not yet built
MFA recovery codes, password reset by email, and SSO.
