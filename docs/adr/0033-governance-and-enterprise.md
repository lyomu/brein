# 0033. Governance and enterprise (Phase 5, first bundle)

Status: proposed, for the owner to review. Covers p5-01 to p5-06 as they are built; each section says what was decided and why.

## p5-02 Custom roles, temporary access, access requests

- **Custom roles** are a named set of the workspace's existing permissions (seven today: see the people directory, invite, manage members, manage the organisation, manage roles, read the audit log, manage agents). They live in the same `roles` table as the built-in roles, flagged custom, and work everywhere a built-in role works (including "change someone's role").
- **No climbing.** Nobody can create a role, grant a role, or approve a request for something that carries a permission they do not hold themselves. This blocks the classic trick of a role manager making themselves more powerful.
- **Temporary access** is an extra role assignment with an expiry. It stops counting the moment it expires (every permission lookup ignores expired rows), so there is no gap while waiting for a clean-up job. An hourly job removes expired rows and writes one audit entry.
- **Access requests:** a member asks for a role for 1 to 90 days with a reason; anyone who can manage roles answers. Nobody answers their own request; the owner role can't be requested; guests can't ask. Approval creates the temporary assignment; both outcomes notify the requester and are audited.
- **Consequence:** the permission list is short because other modules mostly check "manager or not". Later modules (finance, CRM, reports) add their own permission names so custom roles become more useful.
- **Not built:** access requests for a single wiki page or project (owners already share those directly); role templates; approvals by more than one person.

## p5-03 Retention, export, deletion and data region

- **Retention is a per-workspace policy** (owner changes it, managers read it): meeting transcripts (default 90 days), chat messages, notifications and assistant conversations (default: keep). A job runs every six hours and an owner can run it now. It replaces the transcript-only job from ADR 0032. Chat deletion takes replies, reactions and the files in MinIO with it.
- **The audit log is never trimmed.** The application's database login can only add to it, never change or delete. That is deliberate (it is the tamper-evident record) and it means audit entries outlive a retention policy. Stated in the screen.
- **Workspace export (owner only)** is a zip with one JSON-lines file per record type, covering shared company records. It leaves out private and direct messages, message text, private wiki pages, personal calendars, personal AI history and drafts, private memories, HR reviews and one-to-ones, and all secrets. An owner can already see most of this through other routes, but a bulk download of private conversations is a different act, so the export does not include them.
- **Personal export:** anyone can download everything the system holds that they wrote or were sent (tasks, comments, chat messages, pages, memories, notifications, assistant conversations, their audit entries).
- **Erasure of a member** (owner only): deactivates them (ends sessions), deletes their private history, blanks their chat messages and clears their job title. Work they created stays, because it belongs to the company. Their sign-in account is global across workspaces, so it is not touched here. This is erasure within a workspace, not a legal "right to be forgotten" process end to end.
- **Data region** is recorded from the install setting `REGION` and shown; it is not enforced in code. Real residency means a separate deployment in that region (the self-hosted packaging in p5-05 is the route). I did not build region routing across installs.
- **Not built:** workspace deletion with a grace period (belongs with the platform console, p5-04), scheduled exports, per-record legal holds.

## p5-01 Single sign-on and SCIM provisioning

- **OpenID Connect only, for now.** It covers Okta, Microsoft Entra, Google and most identity providers. **SAML is not built**: it needs XML signature checking, which is the classic place for security bugs, and every major provider that offers SAML also offers OIDC. Say so if a customer needs SAML and I will scope it on its own.
- **One provider per workspace**, set by an owner: provider address (the keys and endpoints are read from its standard discovery document), client id, client secret (stored encrypted, never returned), trusted email domains, a default role for new people, switch on/off, and "require it".
- **The sign-in flow** is the standard authorisation-code flow with PKCE, a one-time state (valid ten minutes, used once) and a nonce. The ID token must be signed with RS256 by one of the provider's published keys (never `none` or a shared secret), and its issuer, audience, expiry, nonce and verified email are all checked before anything else happens. The call to the provider happens outside any database transaction.
- **Who gets in.** An existing active member signs in. A stranger is created only if "create people automatically" is on **and** their email domain is on the trusted list; they get the default role (never owner). A deactivated person is not brought back by signing in. Failures send the browser to the sign-in page with a short reason and no details.
- **"Require it"** turns off password sign-in for everyone except owners, who keep a password so a wrong setting can't lock the workspace out. Providers do their own two-step checks, so we don't ask for ours again after SSO.
- **SCIM 2.0** (users only): an owner makes a token (shown once, stored as a hash, revocable). The provider can create, find (by email), rename, switch on or off, and "delete" (which deactivates) people. Switching off ends sessions at once. A token can do nothing else: it can't read content or change roles, and it can't remove the last owner. Groups are not mapped to roles (the provider can't change anyone's role).
- **Not built:** SAML, SCIM groups, IdP-initiated sign-in, a per-domain "home realm" for several providers, session lifetime rules per workspace.
- **Tested against** a stand-in provider (a local server that signs real RS256 tokens), not against Okta, Entra or Google.

## p5-21 Workspace settings and security policy

- **One row per workspace** (`tenant_settings`, V77, row-level security) holds the time zone, week start, working days and hours, defaults for new people, the logo (at most 256 KB, PNG, JPEG or WebP, checked by its first bytes) and the security policy. The name stays on `tenants`; a security-definer function lets a workspace rename only itself.
- **Who changes what.** Any member reads the general settings (the calendar and day-load bars use them); people with org.manage change them. The security policy is read by org.manage and changed only by an owner. Every change is audited with before and after.
- **Enforced per request.** A filter ends sessions older than the session length, idle past the idle limit, or started before "sign out everyone" (the caller is signed in again). It refuses addresses outside the IP allow list (403 `ip_not_allowed`); the client address is read from X-Forwarded-For only when the installation trusts its proxy. When two-step verification is required and the grace date has passed, a person without it can reach only the sign-in and set-up routes (403 `mfa_required`) and the web sends them to set it up; single sign-on counts as done, because the provider owns that step.
- **No self-lockout.** Saving an allow list that excludes your own address is refused (409 `would_lock_you_out`). If an owner is locked out anyway, platform staff can clear the allow list and the requirement (`POST /platform/workspaces/{id}/security/reset`, with a reason, recorded in the staff audit and told to the workspace).
- **The policy is cached** for 30 seconds on each server and evicted everywhere through Redis when it changes.
- **Audit log in words.** Entries name the person and the record (with a link) and replace ids in the details with names; filters by date, person, area and record kind; CSV export of the filtered rows, itself audited.
- **Not built:** per-role policies (one policy for the whole workspace), passkeys as the required second step, a stored time of the last retention run, the last single sign-on sign-in on its page.
- **Tested** against a real database (`WorkspaceSettingsIT`, `TenantIsolationIT`, `AuditCoverageIT`, `PeopleAndPlacesIT`) and in web tests with an accessibility check (`admin-workspace.test.tsx` and the admin screen tests). Not tried in a browser.

## p5-04 Platform operations

- **Counts, never content.** Platform admins see per-workspace numbers (people, tasks, AI calls and cost, failed events, failing integrations) through three security-definer database functions that return only aggregates. They still cannot open a workspace's pages, chats or tasks.
- **Plans and seats.** Each workspace has a plan, an optional seat limit and an optional licence expiry. Seats count active people, not guests. Inviting, accepting an invite, SCIM provisioning and reactivation all stop with 409 `seat_limit` when the workspace is full.
- **Feature switches** are opt-out: everything is on unless a platform admin switches it off. Four are enforced today: studio, sso, meeting_audio, agents (409 `feature_off`). Only switched-off flags are stored.
- **Deletion** is two steps: "request" suspends the workspace and starts a 14-day grace period; "delete now" is only accepted after the grace period and when the operator types the workspace address. Deleting removes every tenant row (iterating over all tables with a `tenant_id`) and the workspace's MinIO files. All of it is written to the platform audit trail. The platform admin can cancel during the grace period.
- **Consequences / not built.** User accounts are global, so a deleted workspace's people accounts remain as orphans (no memberships). There is no per-workspace release or migration rollout, because all workspaces share one schema. Billing belongs to p5-06.
- **Tested** against a real database (`PlatformOpsIT`, `PlatformAdminIT`, `TenantIsolationIT`) and in the web console (`platform-ops.test.tsx`, with an accessibility check). Not tried in a browser.

## Update · 2026-12-27: setup guide, roles in a dialog, SAML single sign-on

- **Setup guide** (Administration → Setup): a new workspace's owner lands on it. It lists basics, currency, security, organisation, invitations, integrations, document numbering, a first project and Company AI, each ticked from the real configuration (`GET /workspace/setup`), never from clicks. Optional steps can be skipped. Owners and admins see a banner with how far setup has got until it is finished; it can be hidden for a week or for good. Skips and the reminder choice are stored per workspace (`tenant_setup`).
- **Roles open in a dialog** to create, edit, copy or read, with permissions grouped and explained; nobody can give a permission they don't hold. Built-in roles can be read and copied, not changed. Deleting a role that people hold asks which role they move to (`DELETE /access/roles/{key}?moveTo=`).
- **Single sign-on over SAML 2.0 as well as OpenID Connect**, set up from provider cards (Okta, Entra, Google, OneLogin, JumpCloud, Keycloak, any other) that show the steps and our addresses to copy. SAML is read with the JDK's own XML signature checking, hardened against entity and wrapping tricks (one signed assertion, references by ID, allowed transforms only, audience, recipient, request and time checked), so no new library was added.
  - **Test before use:** single sign-on can't be switched on until a test sign-in has passed since the provider last changed; the test shows what the provider sent.
  - **Certificates** show their expiry and can be added before the old one is removed, for roll-over.
  - **Verified domains** (DNS TXT record) let sign-in find the workspace from someone's email address and let new people in from that domain. Public mail domains can't be claimed, and a domain belongs to one workspace.
  - **Groups to roles:** groups sent by the provider map to roles when people are created and on later sign-ins (adding roles, never owner). SCIM tokens show when they were last used.
  - The owner's password stays as the way back in.
- Not yet: SCIM groups, refreshing SAML metadata from its address on a schedule.
