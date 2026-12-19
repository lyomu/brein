# Security review (p6-12)

A review I did of my own work, from the code and from probing the running stack. **It is not a penetration test.** The release needs an independent one (see the end).

## What I checked and found

| Area | Finding |
|---|---|
| **Tenant isolation** | Row-level security on every table with `tenant_id`, enforced by tests that read the database catalogue (`ReleaseGatesIT`): policy present, API role cannot bypass it, every link between tenant tables includes `tenant_id`. |
| **Authentication** | Every endpoint in the published API contract (about 370 operations) refuses a stranger with 401/403, except the listed public ones (sign-in, invitations, signed webhooks, SCIM, SSO). Platform endpoints refuse workspace owners. Login is throttled per account (`LoginThrottle`). |
| **Webhooks and SCIM** | Unsigned calls are rejected (4xx), tested for every webhook route. |
| **Guests** | Cannot read members, audit, billing, vendors, leads; no endpoint answers them with a server error. |
| **Server errors** | A sweep of every GET (as owner and as guest) and every write with an empty body found no 500s. It found one 503 (AI evaluation with no model configured), which is correct. |
| **Cookies** | Session cookie: `HttpOnly`, `SameSite=Lax`, `Secure` when `COOKIE_SECURE=true` (**must be set in production**). CSRF: token in a cookie the page reads and sends as a header, on every write. |
| **Outbound calls** | Webhook actions and MCP servers go through `UrlGuard` (blocks private and internal addresses). Timeouts everywhere: 5 s connect, 10 to 30 s request. |
| **Secrets** | Provider tokens are sealed in the database (`SecretBox`); none appear in API answers or logs (tested). A scan of the repository for key patterns found only AWS's published documentation example in a test. `.env` is not tracked. |
| **Web** | No `dangerouslySetInnerHTML` anywhere. Added headers on every page: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, and a CSP limited to `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`. `X-Powered-By` removed. |
| **Operational endpoints** | Only `/actuator/health` is public; `/actuator/metrics` is platform-admin only; other actuator endpoints are not exposed. |
| **Dependencies** | `pnpm audit --prod`: one low-severity finding (katex, a transitive dependency of the editor's maths block; the fix is a major version). The Java side has no scanner installed; add OWASP Dependency-Check or similar to CI. |
| **AI** | Permission checks run before any retrieval or tool call; tools run as the signed-in person; changing tools need human approval; project text goes to the model as data between tags. A gate test runs every registered tool with nobody signed in. |

## Not done, in order of importance

1. **Independent penetration test** by a person (SSO, SCIM, file upload, the editor's live relay, the chat gateway's sockets).
2. **Full Content-Security-Policy** with a `script-src` (needs per-request nonces in Next.js); today's CSP stops framing and form hijacking but not injected scripts.
3. **General rate limiting.** Only sign-in and password reset are throttled. Put a limit on expensive endpoints (AI, export, search) at the proxy or add one in the API.
4. **Java dependency scanning** and image scanning in CI.
5. **HSTS** at the HTTPS proxy, and TLS itself: nothing here terminates TLS.
6. **Upload checks:** chat files and audio are size-limited; they are not virus-scanned.
7. **Backups encryption** and access are the operator's job; the repository does not do it.
