# 0022. Task tools and engineering (bundle B)

**Status:** Accepted · 2026-12-19 (decided while the owner was away; to be reviewed together)

## Decisions
- **Extras sit beside the task, not in the task record.** Checklists, custom fields and repeat settings have their own endpoints, so the existing task contract and tests stay untouched. Viewers read, editors change, only project owners define custom fields. Field values are checked by type (number, date, one of the select options).
- **Repeating tasks repeat on completion.** When a repeating task is finished the next copy is created (due date and start date moved by the interval, checklist copied, back in the first status) and the finished one stops repeating, so reopening and finishing again cannot multiply it. A clock-driven schedule (create on the 1st regardless) is not built.
- **Bulk changes never exceed your rights.** Each task is checked on its own; tasks you cannot edit are skipped and counted, never changed. Up to 200 per call. Changes go through the normal task update, so history and notifications apply.
- **Engineering data lives on tasks.** A task has a kind (task, story, bug, epic), an optional bug severity, an epic, a sprint and a release. The backlog is the project's top-level tasks. Only one sprint can be active; completing a sprint returns unfinished work to the backlog. Story points and burndown are not built; estimates in minutes (ADR 0021) are the measure for now.
- **GitHub and GitLab:** a project owner connects `owner/name` and gets a webhook secret shown once. The webhook endpoint (`POST /api/v1/webhooks/git/{repoId}`) has no session and no CSRF token; the proof is the signature: GitHub's `X-Hub-Signature-256` HMAC over the exact body, GitLab's `X-Gitlab-Token`, both compared in constant time before the body is read. A pull request, merge request or commit whose title or branch mentions a task key (ENG-12) links to that task and its state (open, merged, closed) follows later webhooks. A repository id from another workspace is refused because the workspace comes from the host. The secret is stored as plain text because the HMAC needs it; encrypting it with a key from configuration is a later hardening step.
- **Tested against stand-ins only:** the webhooks are exercised with locally signed payloads, never with a real GitHub or GitLab.

## Consequences
- Wiki embedding of task views is not built: it needs a new editor block (ADR 0012) and is recorded as remaining on p2-04.
- Gallery and backlog are separate project pages (linked from the project header) rather than extra tabs in the existing project view, to avoid reworking that screen.
