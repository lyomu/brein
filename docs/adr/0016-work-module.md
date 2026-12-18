# 0016. Work module: projects and tasks

**Status:** Accepted · 2026-12-18

## Decision
- **A new `work` module** holds projects and tasks (Phase 2, slice 1). It uses the same building blocks as the wiki: tenant tables with row-level security, composite tenant foreign keys, the outbox for live refresh, the audit log, notifications and the search index.
- **Access is the wiki's model.** A project has a workspace-wide level (none, viewer, commenter, editor) and grants to people and teams in `resource_grants` with resource type `project`. The person's level is the best of the two (guests only through grants). Tasks inherit the project's level: viewers read, commenters comment, editors create and change tasks, owners change settings and sharing. A project the person can't see is "not found".
- **Statuses are fixed for now:** backlog, todo, in progress, in review, done, cancelled. Per-department workflows (p2-03) will replace the check constraint with a table; task code reads statuses through one place so that change stays local.
- **Task numbers** are per project and never reused (`ENG-12`), from a counter on the project row.
- **Subtasks** nest up to three levels. A task belongs to exactly one project.
- **Board order** is a fractional `position` on each task (the midpoint between neighbours), so moving a card changes one row. A rebalance is deferred until a column is crowded.
- **Assignee** is a membership or an agent (`assignee_type`, `assignee_id`), the same shape as role assignments. A person must be an active member.
- **History** is append-only (`task_events`): who changed which field, from what to what. Project-level changes go to the audit log.
- **Comments** on tasks use their own small table for now; consolidating with wiki comments into one shared comment table is deferred until a third module needs them.
- **Search and the assistant** see projects and tasks through `SearchIndex` with the same visibility rules as pages, so permission checks before retrieval still hold (ADR 0011, 0010).
- **Idempotency:** creating a project or task accepts an `Idempotency-Key` header, so a retried request (a flaky connection, later offline replay) doesn't duplicate it.

## Not yet built
Dependencies, milestones, timeline, portfolios, templates, recurring tasks, custom fields, bulk actions and configurable workflows (later slices of p2-01 to p2-05).
