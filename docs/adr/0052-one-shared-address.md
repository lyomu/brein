# 0052. One shared address for every company

**Status:** Decision accepted (owner, 2026-12-29). Design agreed the same day, after a check against the code (see "Corrections after checking the code"). Built 2026-12-29, all six steps: the API, sign-in, the web app, links and callbacks, live chat and support sessions, and the clean-up (subdomain routing and the custom domains tool removed, migration V85). Not live yet: SA-3 (an enforced content security policy, and risky uploads that download) comes first. Replaces the address, session and hand-off parts of [ADR 0005](0005-subdomain-tenancy.md), and decision 4 of [ADR 0043](0043-platform-admin-extensions.md).

## Context

Today each company has its own subdomain (`acme.<domain>`), and the server works out the company from the address. A platform admin tool also lets staff prove that a company owns a custom domain, though nobody can open the app on one. The owner wants neither: every company uses the same address.

## Decision

- Every company uses one address, `app.<domain>`.
- No company gets its own subdomain, and there are no custom domains.
- The public site stays on `<domain>` and the platform console on `admin.<domain>`.

## Design

1. **The company is in the path:** `app.<domain>/w/acme/work`. Links then say which company they belong to, and two companies can be open in two tabs. Keeping the company only in the session would break both. The `/w/` keeps company names from clashing with pages such as `/signin`.
2. **The path is a request, never proof.** API calls carry the company in their path too (`/api/v1/w/acme/...`), because images, downloads and live updates can't send a header. One filter checks that the person has opened that company and is still an active member, sets the tenant, and removes the prefix, so controllers keep their paths. Someone who isn't a member gets the same answer as for a company that doesn't exist, and that check comes before any other answer about the company (suspended, read-only, moved). Row-level security stays as it is.
3. **Callers that aren't people** prove themselves with their own token or signature, as today: SCIM, webhooks (Git, mail, automation, integrations) and single sign-on replies. They carry the company in their path and skip the membership check. They are a fixed list in one place; everything else needs an opened membership.
4. **One sign-in, but each company is opened separately.** The session holds one person. Each opened company is its own record in the session (one attribute per company, so two tabs can't overwrite each other), with when it was opened, when it was last used, whether two-step was done and whether it was opened through single sign-on. Each request uses the record for the company in its path, so code that reads the signed-in member stays as it is. Opening applies that company's own rules: two-step sign-in, allowed networks, session length, idle time and "sign everyone out". A rule that fails closes that company only. A sign-in as a different person replaces the whole session.
5. **Single sign-on counts only for the company that runs it.** A company's administrators control their identity provider, so a sign-in through it opens that company only, never another. A company that requires single sign-on can't be opened with a password, except by an owner (a way in if the provider fails), and only with two-step sign-in, recorded in the audit log. Changing account-wide settings (authenticator app, recovery codes, password) needs the password or a current code, so a session opened through one company's provider can't change them.
6. **Signing in.** Password sign-in happens at `app.<domain>/signin`, with no company. Failed attempts are counted per email. Signed-out visitors to `/w/acme` get the same plain sign-in page, without the company's name or logo; single sign-on is found from the email's verified domain. Company names are not secret (sign-up's availability check shows them), so the "same answer" rule protects content: signed-in non-members, the API and chat. After sign-in, a person with one company goes straight in; a person with several picks one, and can switch from the workspace menu. The one-time hand-off token between addresses is no longer needed for this.
7. **Callbacks.** Each company's own single sign-on keeps a callback per company under its path (`/api/v1/w/acme/auth/sso/...`), so the `state` lookup stays inside the company and each company keeps its own SAML entity ID. The `state` is also tied to the browser that started the sign-in. Our own apps (Google and Microsoft login, Slack and other integrations) use one fixed callback each, with the company in the one-time `state`.
8. **Live chat** accepts connections only from `app.<domain>` pages. The signed token still decides the company.
9. **Support sessions** move to their own pages, `/s/<company>/...`, with their own cookie limited to that path, so they never mix with a staff member's own account and stay limited to one company.
10. **Saved data in the browser** (drafts, preferences, offline wiki pages) is stored under the company and person, because all companies now share one browser store.

## Corrections after checking the code

Agreed by the owner on 2026-12-29:

- Support sessions never had a cookie of their own: one cookie (`CB_SESSION`) served both, and only the subdomain kept them apart. Hence point 9.
- A membership check can't apply to callers that aren't people. Hence point 3.
- Today a suspended, read-only or moved company answers before anyone is checked, which would show strangers that it exists. Hence the order in point 2.
- One fixed callback for customer single sign-on would take the `state` lookup outside the company and lose the per-company SAML entity ID. Only our own apps get a fixed callback (point 7).
- Already true today: a session opened through single sign-on could replace the person's authenticator app and recovery codes without a password or code. Fixed in step 2 (point 5).

## Notes from building

- Step 2: the session's principal on the shared address is a person (`SessionUser.Kind.PERSON`); each opened company is a `CompanySessions.Opened` attribute. A request to `/w/<company>` runs as that company's member for that request only, and `SessionAuth.signIn` refuses to save a session from a company's path, so one company's member can never replace the person. Opening a company needs a password sign-in in this session: a session that only came through one company's single sign-on (step 4) opens nothing else.
- Step 3: pages live under `app/w/[company]/`, whose layout passes the company to `CompanyProvider`. `@/lib/nav` wraps Next's `Link` and `useRouter` to put the company in front of paths inside the app, and its `usePathname` answers without the company, so code keeps linking to `/work/tasks`. API calls get the company in `apiUrl` (`lib/company.ts`), used by the typed client's middleware and by every direct `fetch`, download link and picture address. Pictures in task text stay stored without the company and get it when shown. Browser data that holds company content (chat drafts, synced-block clips, task lists, dashboard filters) is keyed by company and person with `scopedKey`; offline wiki copies were already keyed by membership. Opening `/w/<company>` while signed in opens that company with `/auth/open`; a company the person isn't in shows the same "nothing here" page as one that doesn't exist. Old addresses (`acme.<domain>/work`) redirect to `app.<domain>/w/acme/work`.
- Step 4: links the server sends open on the shared address (`CbProperties.workspaceUrl`, `workspaceApiUrl`). Invitations, password resets and event invitations open at `/w/<company>/invite/...`, `/reset-password` and `/event-invite/...`, and their API calls go under the company's path, where the token is the proof (they skip the membership check, like SCIM and webhooks). Asking for a new password names no company: the reset is kept under one of the person's companies, so row-level security is unchanged, and the new password works everywhere. Sign-up hands off to `app.<domain>/signin` with the new company as `next`. Customer single sign-on answers at `/api/v1/w/<company>/auth/sso/...`; the start puts the state's hash in the browser's session, and only that browser can finish. A SAML answer is posted from the provider's site without our cookie, so it is held for a minute and the browser collects it at `/auth/sso/finish`. A sign-in through single sign-on opens that company only and proves no password, so other companies still ask for one. Each integration provider has one callback, `app.<domain>/api/v1/integrations/callback/<provider>`; the state starts with the company's name and the shared address sends the browser on to that company's path, where the usual membership check runs first. Webhook addresses shown to admins include the company's path. Identity providers and integration apps registered with the old addresses must be updated; nothing is live yet.
- Step 5: live chat needed no change in how it decides the company: the socket token comes from `/api/v1/w/<company>/realtime/token`, so only a member with that company open gets one, and the chat service already accepted `app.<domain>` as a page's origin (its test now says so). Support sessions open from the console's link at `app.<domain>/s/<company>/support/enter`. Their API calls go to `/api/v1/s/<company>/...`, where only that company's support session gets past (`WorkspaceAccessFilter`), and security then allows only the areas the company opened. The session is kept in its own cookie, `CB_SUPPORT`, set for the path `/api/v1/s/<company>` only (`SessionCookies`), so a browser never sends it to the member pages or another company, and on a support path the usual cookie is never read. The web app shows the company's own screens under `/s/<company>` (the proxy rewrites to `/w/<company>` and marks the request; nobody else can set that mark), and links there stay under `/s/`.
- Step 6: no code reads the company from a host name. `RequestHost` knows the bare domain, `app`, `admin` and unknown; a company's old subdomain is unknown, so the web app and the API answer 404 there, without a redirect (nothing was live, so no old links need keeping). The subdomain sign-in, hand-off and `/auth/switch` are gone, and so are the session attributes only they used. Chat sockets are accepted only from `app.<domain>`. The custom domains tool and its table are removed (V85; the table held no rows). The Helm chart's ingress names the three hosts instead of a wildcard. The API tests' browser stands in for the web app: a browser made for `acme.localhost` talks to `app.localhost`, sends company calls under `/api/v1/w/acme/`, and opens acme after signing in.
- Turning on two-step takes the password; replacing an authenticator that is on, or making new recovery codes, takes a current code (recovery codes also accept the password). Someone created through single sign-on with no password can't turn on two-step here; their identity provider does that.

## What we give up

Separate addresses meant the browser itself kept companies apart. With one address, a script injected in one company could reach any other company the same person has open. So before launch:

- the content security policy must block, not only report (`CSP_ENFORCE=true`);
- uploaded files that a browser could run, such as HTML and SVG, must download or come from a separate address;
- the isolation tests must cover a signed-in person asking for a company they don't belong to, on every API operation.

## Order of work

1. The API accepts the company from the path, with the membership check and isolation tests.
2. Sign-in, choosing and switching company, each company's own rules, and the account-settings fix.
3. The web app: pages under `/w/<company>`, links, browser storage.
4. Links in emails, invitations, password resets, billing returns, webhooks, single sign-on and integration callbacks.
5. Live chat and support sessions (`/s/<company>`, own cookie).
6. Remove subdomain routing and the custom domains tool, with its table in a new migration. Update the self-hosting guide: two names and no wildcard certificate.

## Done when

- Two companies work side by side in two tabs with nothing crossing over.
- A non-member gets "not found" on every company path, API operation and chat connection.
- A sign-in through one company's single sign-on can't open another company.
- Every link in an email opens the right company, after sign-in if needed.
- No code reads the company from the host name.

## Consequences

- It should be done before the first customer, because it changes every saved link and every single sign-on setup.
- Locally the app moves to `app.localhost:3000/w/demo`.
- Sign-up still asks for a short company name, now used in links instead of a subdomain.
- Task p6-17 included custom domains on branch `platform/stage-6b`. It was cut down to the status page's public address when that branch merged (2026-12-29).
