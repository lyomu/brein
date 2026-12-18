# 0018. Work: configurable statuses per department

**Status:** Accepted · 2026-12-18

## Decision
- **A workflow is an ordered list of statuses.** Every workspace has a default workflow; a department may have one of its own (at most one). A project uses the workflow of its department, otherwise the default. Moving a project to another department switches its workflow.
- **Each status has a kind**, from a fixed set: backlog, unstarted, started, completed, canceled. Everything that needs to know "is this finished?" (progress, blockers, My tasks, milestones, notifications) reads the kind and never a status name. A workflow must keep at least one unstarted or backlog status, one completed and one canceled.
- **A task stores the status key and the kind** (`tasks.status`, `tasks.status_kind`). The key is a stable slug (`todo`, `design_review`); renaming a status changes only its name. The kind is copied onto the task so queries stay simple; every write goes through one service so the copy cannot drift.
- **Switching workflows maps tasks by kind.** A task keeps its status if the new workflow has the same key with the same kind, otherwise it lands in the first status of its kind (falling back along started → unstarted → backlog if the kind is missing). Each change is written to the task's history.
- **Removing a status that tasks use** needs a "move them to" choice; the request is refused with `status_in_use` otherwise.
- **Who edits:** people with the organisation-management permission, checked at the workspace scope for the default workflow and the department scope for a department's, the same rule as the org structure.
- **Existing workspaces** get one default workflow with the six statuses that were fixed before, with the same keys, so nothing changes until someone edits it.
- **Not built here:** rules about which status may follow which, per-project overrides, workflow templates, automations on status change.

## Consequences
- The database no longer restricts `tasks.status`; the service validates the key against the project's workflow.
- A status rename changes the text in the search index, so the workflow's projects are re-indexed when it is saved.
