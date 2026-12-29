# 0052. One shared address for every company

**Status:** Decision accepted (owner, 2026-12-29). Design below proposed; nothing is built. Replaces the address, session and hand-off parts of [ADR 0005](0005-subdomain-tenancy.md), and decision 4 of [ADR 0043](0043-platform-admin-extensions.md).

## Context

Today each company has its own subdomain (`acme.<domain>`), and the server works out the company from the address. A platform admin tool also lets staff prove that a company owns a custom domain, though nobody can open the app on one. The owner wants neither: every company uses the same address.

## Decision

- Every company uses one address, `app.<domain>`.
- No company gets its own subdomain, and there are no custom domains.
- The public site stays on `<domain>` and the platform console on `admin.<domain>`.

## Proposed design

1. **The company is in the path:** `app.<domain>/w/acme/work`. Links then say which company they belong to, and two companies can be open in two tabs. Keeping the company only in the session would break both. The `/w/` keeps company names from clashing with pages such as `/signin`.
2. **The path is a request, never proof.** API calls carry the company in their path too, because images, downloads and live updates can't send a header. The web app passes it to the API, which checks on every request that the person is an active member before setting the tenant. Someone who isn't a member gets the same answer as for a company that doesn't exist. Row-level security stays as it is.
3. **One sign-in, but each company is opened separately.** The session records who the person is and which companies they have opened. Opening one applies that company's own rules: two-step sign-in, allowed networks, session length, idle time and "sign everyone out".
4. **Single sign-on counts only for the company that runs it.** A company's administrators control their identity provider, so a sign-in through it must never open another company. A company that requires single sign-on can't be opened with a password.
5. **After sign-in,** a person with one company goes straight in. A person with several picks one, and can switch from the workspace menu. The one-time hand-off token between addresses is no longer needed for this.
6. **Callbacks use one fixed address** for single sign-on and for integrations. The one-time `state` value says which company the reply is for. Our Google, Microsoft and Slack apps then need one callback address each, not one per company.
7. **Live chat** accepts connections only from `app.<domain>` pages. The signed token still decides the company.
8. **Support sessions** keep a separate cookie, limited to the company being supported, so they never mix with a staff member's own account.
9. **Saved data in the browser** (drafts, preferences, offline wiki pages) is stored under the company and person, because all companies now share one browser store.

## What we give up

Separate addresses meant the browser itself kept companies apart. With one address, a script injected in one company could reach any other company the same person has open. So before launch:

- the content security policy must block, not only report (`CSP_ENFORCE=true`);
- uploaded files that a browser could run, such as HTML and SVG, must download or come from a separate address;
- the isolation tests must cover a signed-in person asking for a company they don't belong to, on every API operation.

## Order of work

1. The API accepts the company from the path, with the membership check and isolation tests.
2. Sign-in, choosing and switching company, and each company's own rules.
3. The web app: pages under `/w/<company>`, links, browser storage.
4. Links in emails, invitations, password resets, billing returns, webhooks, single sign-on and integration callbacks.
5. Live chat and support sessions.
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
