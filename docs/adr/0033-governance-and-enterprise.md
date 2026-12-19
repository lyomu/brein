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
