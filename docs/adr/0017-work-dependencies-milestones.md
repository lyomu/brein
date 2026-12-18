# 0017. Work: dependencies, milestones and the table view

**Status:** Accepted · 2026-12-18

## Decision
- **Blockers warn, they never forbid.** A task can be blocked by other tasks. Marking a blocked task done asks for confirmation in the app; the API accepts the change. Real work does not always follow the plan, and a hard stop would push people to remove links just to get on.
- **Dependencies may cross projects.** One table, `task_dependencies (blocker_id, blocked_id)`, both sides cascade on delete. Adding a link needs editor on the blocked task's project and at least viewer on the blocker's. A link that would create a loop (any path from the blocked task back to the blocker, anywhere in the workspace) is refused. A duplicate is a no-op.
- **Redaction.** When someone can't open the other task's project, a link comes back as "a task you can't see": no key, no title, no project. The one thing it still reveals is `blockedByCount`, the number of unfinished blockers, so a task can show it is blocked. Accepted: it says something unfinished is in the way, never what.
- **Unblocked notification.** When the last open blocker of a task finishes, the task's assignee is told, if they can see the task.
- **Milestones.** A milestone belongs to one project and has a name, a date and a status (open or reached). A task belongs to at most one milestone, from its own project. Progress is the share of its tasks done. Reaching a milestone is a deliberate action; the screen suggests it when every task is done. Deleting a milestone leaves its tasks unassigned.
- **Table view** is a third way to see a project's tasks, sorted in the browser. It adds no new endpoint.
- **Not built here:** critical path and a timeline (both need these links first).

## Consequences
- Cycle checks walk the workspace's links with a recursive query. Fine at this size; add a depth cap or index if workspaces grow very large.
- Cross-project links make the task picker depend on search, so it offers only what the person can see.
