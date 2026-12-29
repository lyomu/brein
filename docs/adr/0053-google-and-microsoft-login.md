# 0053. Google and Microsoft login

**Status:** Accepted · 2026-12-29. Built against a stand-in provider only; not yet run against Google or Microsoft.

## Context
People sign in with an email and password, or through a company's own single sign-on (ADR 0052). Asked for as B3-6: "Continue with Google" and "Continue with Microsoft" on the sign-in, sign-up and invitation pages. It builds on the shared address (ADR 0052): sign-in names no company, and each company is then opened under its own rules.

## Decision

### Matching people
- **By the provider's permanent ID, never by email alone.** A linked login is the pair (provider, `sub`), kept in `user_logins`, unique per provider and per account. An email address can change, and some Microsoft work accounts carry an email nobody has verified.
- **A verified email is needed only where email is the proof:** creating an account and accepting an invitation. Google's `email_verified` is used as given. For Microsoft, an email counts as verified for personal accounts (tenant `9188040d-6c67-4c5b-b112-36a304b66dad`) or when the token carries `xms_edov: true` (the domain owner verified it). Otherwise the person is told to sign up with email and password and link Microsoft afterwards.
- **No silent linking.** If the provider's email belongs to an account that isn't linked, the person signs in with their password once, on the same screen, and the link is made then. That is the only time both are proven together.

### Checks
- Authorization code flow with PKCE (S256), `state` and `nonce`, held in the browser's own session, so the answer only completes the sign-in for the browser that started it. State is single-use and lasts 10 minutes.
- The ID token is checked by `OidcTokens`: RS256 signature against the provider's published keys, issuer, audience, expiry and nonce. Microsoft's multi-tenant endpoint issues tokens from `https://login.microsoftonline.com/{tid}/v2.0`, so the issuer is checked against the token's own `tid`.
- `prompt=select_account`, so the person always sees which account they are using.

### Companies' rules still apply
- A provider login proves the account the way a password does, so `/auth/open` treats it the same: a company that requires its own single sign-on refuses it (`sso_required`), with the owner's two-step exception unchanged (ADR 0052 point 5).
- Two-step sign-in still applies: a person with an authenticator enters a code after the provider.
- Allowed networks, session length, idle time and "sign everyone out" apply per company, unchanged.
- An owner can turn either button off for their company (`tenant_settings.google_login`, `microsoft_login`, both on at first). A person signed in through a provider that a company has turned off can't open that company with it (`provider_not_allowed`); they use their password. The change is in the audit log with the other security settings.

### Invitations
An invitation still opens only for the address it was sent to: the provider's email must be verified and equal the invited address. If that address already has an account, the provider login must already be linked to it; otherwise the person uses their password.

### Accounts without a password
- `users.password_hash` becomes optional (V86). An account made through Google or Microsoft has none.
- A wrong or empty password never matches an account without one, and still takes as long to check.
- To add a password, such a person uses "Forgot password": the link goes to their verified address.
- Turning on two-step needs a password (ADR 0052), so they add one first.
- In My account, a login can be unlinked only if the account keeps another way in: a password or another linked login.

### Audit
Linking, unlinking and first sign-up through a provider go to the audit log of every company the person belongs to (`SecurityEvents`). Owners' changes to the two switches go with the security settings.

### Configuration
Client IDs and secrets come from the environment (`GOOGLE_LOGIN_CLIENT_ID`, `GOOGLE_LOGIN_CLIENT_SECRET`, `MICROSOFT_LOGIN_CLIENT_ID`, `MICROSOFT_LOGIN_CLIENT_SECRET`), never the repo. They are separate from the integration apps' `GOOGLE_CLIENT_ID` and `MICROSOFT_CLIENT_ID`, so the sign-in consent screen asks only for the three sign-in scopes and the two apps can be managed apart. A provider without both is switched off, and its button is hidden. The provider addresses can be overridden for the stand-in provider in tests.

#### Registering the apps
- **Return addresses:**
  - `https://app.<domain>/api/v1/auth/social/google/callback`
  - `https://app.<domain>/api/v1/auth/social/microsoft/callback`
- **Google:** an OAuth client of type "Web application". Scopes `openid`, `email` and `profile` only, which need no verification review.
- **Microsoft:** an app registration for "Accounts in any organizational directory and personal Microsoft accounts", platform "Web".
  - Scopes `openid`, `email` and `profile` only. No Graph permissions.
  - Add the optional ID-token claims `email` and `xms_edov`.
- **Testing locally:** the providers may refuse `http://app.localhost`, so a test against the real services needs a real host name with HTTPS.

## Consequences
- People can join and sign in without a password, and fewer give up at sign-up.
- An account can exist with no password; every password path has to allow for that.
- A Microsoft work account whose domain isn't verified can link only from My account, after a password sign-in.
