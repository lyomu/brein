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
8. **Late payment (built in stage 3).** Cloud workspaces: 7 days of reminders, 14 days read-only, then suspended, with export always available. Self-hosted installs keep today's rule: an expired licence only blocks new people.
9. **Support access (built in stage 5):** read-only, granted by the workspace, 72 hours at most.
10. **Saved daily figures (stage 2).** Every hour the console saves each workspace's people, active people, storage, emails sent, AI calls and cost, and errors for today and yesterday, so the list and overview never count live across all workspaces. Days are UTC days. "Active" is one mark per person per day that they used the workspace, never what they opened. History starts when this shipped, except AI use, which was filled in from what was already recorded.
11. **A fifth permission, contact (stage 2):** staff notes and messages to workspace admins. Owner, Support and Billing have it; Read-only does not. Helping someone sign in (clearing a lockout, sending a reset, ending their sessions) needs workspace management, so Owner and Support only. Each needs a reason, the person is told by email, and the workspace's own audit log records it.
12. **A new address (stage 2)** needs a fresh code. The old address answers `workspace_moved` with the new one for 90 days, and nobody else can take it meanwhile. The web app follows it to the same page. Owners are emailed; workspaces using single sign-on must update the redirect address at their identity provider.
13. **Logins are found by exact email only**, never by a partial search across people.

## Consequences

- An existing database needs the `cb_platform` login created once before upgrading (docs/self-hosting.md). Without it the API stops at start-up and says so.
- The first administrator, created from the environment, is an Owner. Existing administrators become Owners.
- `platform_admins` is now `platform.staff`.
- Stage 2 adds `daily_activity` (a workspace table, isolated like the others), and `platform.usage_daily`, `workspace_notes`, `old_addresses` and `admin_messages`. Figures in the console can be up to an hour old.
- A message to admins is refused if the number of people it reaches has changed since the preview.
- A console action that also writes through the app's login (creating, suspending) is two transactions. The staff audit row is written after the change, so a crash in between can lose that row; the workspace's own log still has it.
