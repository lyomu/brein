# ADR 0050: Break-glass access, support repairs and the public status page

Status: Accepted (owner, 2026-12-25). Extends ADR 0041 (decisions 30–35, support access) and ADR 0043 (stage 6 of the platform admin build plan).

## Context

Three stage 6 items waited for stages 4 and 5: emergency access without the workspace's grant, support sessions that can change something, and a public status page. Both stages are now merged, and the owner chose to build all three. For repairs the owner chose four kinds: restoring deleted items, fixing task workflow, sharing fixes and re-running integrations.

## Decisions

1. **Break-glass is read-only and needs two Owners.** A staff member with `BREAK_GLASS` asks with a reason and the areas needed, after entering a fresh code. It is carried out only when a second Owner approves; with one active Owner it is refused (`second_owner_needed`) rather than waiting 24 hours, because an emergency that can wait a day is not an emergency. Approval creates a grant of kind `break_glass` that lasts one hour and can't carry repairs. The workspace's own audit log records it at once. Its admins are emailed when the session ends, with the reason, or when the grant expires unused. They can revoke it like any grant.
2. **Repairs are granted, not assumed.** A grant or offer may list repairs (`restore`, `workflow`, `sharing`, `integrations`), each needing its area: work for the first three, settings for integrations. The database enforces both rules. A session copies the grant's repairs, and an area that is not open turns its repairs off.
3. **Each repair is one narrow endpoint** under `/api/v1/support/repairs`, added to the support allow-list only for sessions that hold that repair. The change is made by the module that owns the data (`WorkRepairs`, `WikiRepairs`, `Integrations.syncForSupport`):
   - Restore: an archived project, or a deleted wiki page and its deleted children. Deleted tasks are removed for good and can't be restored.
   - Workflow: move a task to another status of its project, or hand one person's open tasks to another.
   - Sharing: change how a project or wiki page is shared with the whole workspace. Pages and projects that are private (`none`) are out of reach, so support can't open one up.
   - Integrations: run a connection's sync again as the person who connected it. A connection whose person has left is refused (`connector_left`).
4. **Every repair is kept with before and after.** One transaction makes the change and writes a `support_repairs` row (what, target, before and after as JSON), the workspace audit entry `support.repaired` and the staff audit entry. Repairs don't notify followers or run workflow rules. Task history shows "Company Brain support" as the actor. Admins see each session's repairs in Administration → Support access; staff see them on the workspace's Support access tab.
5. **The status page is a static file.** It is built from service checks and the incidents staff mark "On status page", showing resolved ones for 14 days. It contains no workspace names, no counts and no scripts. It is written as `index.html` and `status.json` to file storage under `cb.status.prefix` every five minutes and whenever such an incident changes, so it stays up when the product is down. Staff can preview it and publish it at once. Without file storage it is not published and the console says why. Serving it at a public address waits for production hosting (`cb.status.public-url`).

## Consequences

- Migration V84 adds `kind` and `repairs` to grants and sessions, the `support_repairs` table, `cb_support_break_glass`, `cb_support_changes`, `platform.incidents.on_status_page` and `platform.status_page`. `task_events.actor_id` may now be empty.
- New staff permission `BREAK_GLASS` (Owner only).
- New settings: `cb.status.prefix`, `cb.status.public-url`, `cb.status.product-name`.
- Not tried with a real second Owner or a real public address; tests use stand-ins.
