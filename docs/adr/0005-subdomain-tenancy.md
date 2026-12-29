# 0005. Each tenant on its own subdomain; organisations inside a tenant

**Status:** Superseded by [ADR 0052](0052-one-shared-address.md) for addresses, sessions and hand-off (built 2026-12-29). Every company now lives at `app.<domain>/w/<company>`, no host name names a company, and a company's old subdomain is an unknown host (404). Organisations inside a tenant, below, still hold. The rest is kept as the record of what was decided first.

## Context
Customers expect their own address. A customer with several legal entities needs them under one roof.

## Decision
- **Addresses.** A tenant (the customer) owns a subdomain: `acme.<domain>`. The bare domain is for sign-up; `admin.<domain>` is the platform console. Locally, `*.localhost` works with no setup.
- **Hosts are checked twice.** The API classifies every request's host and refuses unknown hosts (404) and suspended tenants (403). The web app does the same in `proxy.ts`. Behind the web app, the API trusts `X-Forwarded-Host`, which the web app's `/api` route always sets from the real `Host` header.
- **Sessions belong to one subdomain.** The session cookie has no `Domain` attribute. A session created on one tenant's subdomain is rejected on any other host, even if the cookie were replayed there.
- **Moving between workspaces uses a hand-off token.** After sign-up, or when switching workspace, the browser carries a one-time, 60-second token to the new subdomain.
- **Organisations.** A tenant starts with one default organisation; more can be added. Departments nest inside an organisation, and teams sit inside departments.

## Consequences
- There will be no custom domains (ADR 0052). Signing in to several workspaces at once comes with ADR 0052.
- Reserved subdomains (`admin`, `api`, `www`, …) can't be registered.
