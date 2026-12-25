# ADR 0041: The platform admin console

Status: Accepted (owner, 2026-12-24). Replaces the deletion grace period in ADR 0033 and, for cloud workspaces, the late-payment rule in ADR 0034.

## Context

The console could create, suspend and delete workspaces and set plans, but had one shared kind of admin, no lasting record of what admins did, no way back in after losing an authenticator, and faults in deletion: stored mail stayed behind, and deleting a workspace deleted the record of who did it.

## Decisions

1. **Its own database login.** The console connects as `cb_platform`, which can use the `platform` schema, the `tenants` table and a few functions that return counts or do one narrow thing. It cannot read workspace content. The app's login (`cb_app`) can no longer read staff accounts, delete a workspace or read cross-workspace usage. The one exception is creating a workspace, which writes tenant tables and so runs as `cb_app`.
2. **Four staff roles:** Owner, Support, Billing and Read-only. Every console endpoint names the permission it needs; an endpoint that names none is refused.
3. **A staff audit log that outlives the workspace.** It stores the workspace's id, address and name as plain values. The login can add and read rows, never change or delete them. Changes to a workspace are also written to that workspace's own audit log, without the staff member's private reason.
4. **Fresh code.** Sensitive actions need an authenticator code entered in the last five minutes.
5. **Second approval.** Permanent deletion, making or removing an Owner, and lifting a legal hold need another Owner. When there is only one active Owner the action waits 24 hours instead and can be cancelled. Waiting actions are carried out by a person, never automatically.
6. **Deletion:** 30 days' grace (was 14), refused under a legal hold. All stored files go, including mail and attachments, as do login accounts left with no workspace. A deletion record stays.
7. **Export for owners.** Staff can send a workspace's owners an export link that lasts seven days. It opens only after an owner signs in with their own password (and code), so it also works while the workspace is suspended. Staff never receive the file.
8. **Late payment (stage 3).** Cloud workspaces: reminders to owners on days 0, 3 and 7 with nothing blocked; read-only from day 8; suspended from day 22, with the data kept until someone schedules deletion. Paying at any point restores full access at once, and staff can push every step back with a reason. Self-hosted installs keep today's rule: an expired licence only blocks new people. This replaces ADR 0034's "a late payment never locks the workspace".
9. **Support access (built in stage 5):** read-only, granted by the workspace, 72 hours at most.
10. **Saved daily figures (stage 2).** Every hour the console saves each workspace's people, active people, storage, emails sent, AI calls and cost, and errors for today and yesterday, so the list and overview never count live across all workspaces. Days are UTC days. "Active" is one mark per person per day that they used the workspace, never what they opened. History starts when this shipped, except AI use, which was filled in from what was already recorded.
11. **A fifth permission, contact (stage 2):** staff notes and messages to workspace admins. Owner, Support and Billing have it; Read-only does not. Helping someone sign in (clearing a lockout, sending a reset, ending their sessions) needs workspace management, so Owner and Support only. Each needs a reason, the person is told by email, and the workspace's own audit log records it.
12. **A new address (stage 2)** needs a fresh code. The old address answers `workspace_moved` with the new one for 90 days, and nobody else can take it meanwhile. The web app follows it to the same page. Owners are emailed; workspaces using single sign-on must update the redirect address at their identity provider.
13. **Logins are found by exact email only**, never by a partial search across people.
14. **One answer to "can this workspace do this?" (stage 3).** A feature is decided by, in order: a kill switch, the workspace's override, a feature flag, then its plan; with none it is on. A limit comes from an override, then the seats bought, then the plan; with none there is no limit. Rules are cached for five seconds on each instance, so a change reaches every instance within ten seconds without a release.
15. **Plans are settings, not code (stage 3).** Staff edit name, price, seats, storage, AI allowance and features. A workspace keeps the seat price it was put on the plan at: a price change reaches it only when it is moved onto the plan again. The trial plan can't be archived, because cancelled subscriptions move to it.
16. **Overrides end by themselves (stage 3).** An override turns one feature on or off, or raises one limit, for one workspace, with a reason and an optional end date. The four per-workspace switches became overrides with no end date. Feature overrides need flag permission; limit overrides need billing permission.
17. **Flags and kill switches (stage 3).** A flag is on for everyone, for chosen plans, for chosen workspaces and for a percentage of the rest. A workspace's place in the percentage depends only on the flag and the workspace, so raising it only ever adds workspaces. A kill switch turns a feature or an AI model off everywhere; switching one on needs a fresh code.
18. **Limits warn and then act (stage 3).** Owners are emailed at 80% and at 100% of seats, storage and the plan's AI allowance, once each a month. At 100% no one new joins, nothing new uploads and AI calls are refused. Nothing already stored is removed.
19. **Read-only mode (stage 3)** is one check in front of the API. It refuses every change except a short list: signing in and out, two-step, passwords, billing, the payment provider's events, live-connection tokens and marking things read. Jobs that send or change things (agents, workflows, scheduled reports, outgoing mail) pause; mail still syncs in. The payment provider's signed events also reach a suspended workspace, so paying restores it.
20. **Credits need a reason** and can't be changed once given. They are recorded for the next invoices; charging them through a provider waits for one to be chosen (d-14).

## Consequences

- An existing database needs the `cb_platform` login created once before upgrading (docs/self-hosting.md). Without it the API stops at start-up and says so.
- The first administrator, created from the environment, is an Owner. Existing administrators become Owners.
- `platform_admins` is now `platform.staff`.
- Stage 2 adds `daily_activity` (a workspace table, isolated like the others), and `platform.usage_daily`, `workspace_notes`, `old_addresses` and `admin_messages`. Figures in the console can be up to an hour old.
- A message to admins is refused if the number of people it reaches has changed since the preview.
- Stage 3 adds `platform.plans`, `overrides`, `flags`, `kill_switches`, `credits` and `limit_alerts`, and payment dates and an access mode on `tenants`. The `PUT /tenants/{id}/features` endpoint is gone: per-workspace switches are overrides.
- The app login reads plans, flags, kill switches and active overrides only through `cb_entitlement_rules()` and `cb_workspace_overrides()`, which leave out staff reasons. Subscriptions, invoices and AI cost reach the console through functions the app login can't call.
- Real payments also need the chosen provider's test mode (d-14). The steps were tested against signed events from a stand-in.
- A console action that also writes through the app's login (creating, suspending) is two transactions. The staff audit row is written after the change, so a crash in between can lose that row; the workspace's own log still has it.
