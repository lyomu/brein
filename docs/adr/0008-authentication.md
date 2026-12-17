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

## Account recovery
- **Recovery codes:** turning on two-step verification issues 10 single-use codes (stored hashed). Any one stands in for an authenticator code once; making new codes retires the old set.
- **Password reset by email:** asking always answers the same, so it never reveals whether an account exists, and is throttled. Links last an hour, work once, only on the workspace address they were asked from, and are stored hashed under row-level security. Two-step verification still applies after a reset.
- **Ending old sessions:** a reset or a password change stamps `credentials_changed_at`; any session signed in before it is ended on its next request. Changing your own password keeps the session you changed it from.

## Not yet built
SSO and SCIM (Phase 5).
