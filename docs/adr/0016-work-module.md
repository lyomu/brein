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

## Update · 2026-12-25: tasks in the style of Jira and Linear
- **A task's page** has a main column (title, formatted description, sub-tasks, files, checklist, links, time, code, activity) and a properties panel (status, priority, assignee, labels, type, dates, estimate, milestone, sprint, repeat, custom fields, followers). Previous and next follow the list it was opened from, kept in the browser tab. Keyboard shortcuts work on lists and on the page; `?` lists them.
- **Formatted text** in descriptions and comments is edited as you type (TipTap) and **stored as Markdown**, so search, history and older text keep working. Comments may be up to 20000 characters, like descriptions, and their authors can edit them; authors or the project's owner can delete them.
- **Mentions** are stored as `<@membershipId>`, the same token as chat. Only people who are new in a saved text are told (`task.mentioned`), and only if they are active members who can open the project.
- **Followers** (`task_followers`): the creator, the assignee, commenters and mentioned people follow a task; anyone who can open it can follow or stop. Comments and changes to status, assignee or due date notify followers (`task.updated`) rather than only the creator and assignee. Creators and people assignees of existing tasks were added as followers by the migration.
- **Files on tasks** use the shared record files (`RecordFiles`, subject type `task`): viewing needs view access to the project, adding or removing needs edit access. Pictures pasted into the editor upload as task files and are shown through `/files/{id}/picture`, which serves only real images (checked by their first bytes) inline, sandboxed and not sniffed. Any other picture address in task text is shown as a link, never loaded.
- **Filters and search** are query parameters on a project's task list (`q`, status, assignee with `me` and `none`, priority, type, label, due from and to). They combine with AND and run after the usual access check. The page keeps them in its address so a filtered list can be shared as a link.
- **Saved views** (`task_saved_views`) keep filters, grouping and layout. A personal view belongs to its owner. A shared view is seen by everyone who can open the project, and can be changed by its owner or the project's editors. Only editors can share. At most 100 views per project.
- **Wiki task blocks** can show a shared view, or tasks assigned to the reader (“me” means whoever is reading) or with a label, up to a chosen number of rows. Tasks load as the reader, so the existing note still shows for anyone without access.
- **Assigning a task to an AI agent** starts an agent run with trigger `task` (`task_agent_runs` links them). The run **acts for the person who assigned it**, not the agent's owner, so it reaches only what that person can, and the task's text is passed inside `<event>` tags as data. Every change the agent wants is a proposal a person approves. The run's result and problem are shown only to that person, the agent's owner and managers. `work` reaches agents through the `TaskAgents` interface, which the agents module implements, so `work` does not depend on `agents`. The agents feature flag, AI provider policy, budgets and usage records apply; demo data only until d-06.
- **Not built:** story points and burndown, editing templates after saving, links from portfolios to goals, and risk history.

