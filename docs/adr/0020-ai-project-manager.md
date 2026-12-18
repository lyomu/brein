# 0020. AI project manager: read-only drafts and a proposed plan

**Status:** Accepted · 2026-12-18 (decided while the owner was away; to be reviewed together)

## Decision
- **It drafts; it never writes.** The AI project manager can write a summary, a status update or a stand-up digest from a project, and propose a task breakdown from a brief. It changes nothing in the project. For a plan, the browser shows the proposed tasks with tick boxes and creates the ticked ones through the normal task endpoints, as the person, so permissions, history and notifications apply exactly as if they had typed them.
- **Who may ask.** Drafts need the right to open the project. A plan needs the right to edit it (it ends in new tasks). The check runs before anything reaches a model, in its own short transaction; the model is called with none open.
- **What the model sees.** Only the asked-about project: its name, description, status, target date, milestones and up to 200 tasks (key, status name, assignee, due date, priority, overdue, blocked, title). Never other projects, never wiki pages, never comments. The text goes between `<project>` tags with a system instruction that it is data, not instructions, and the closing tag is neutralised inside it.
- **Plans come back as JSON** and are read defensively: code fences are tolerated, empty titles dropped, text and counts bounded (30 tasks, 8 subtasks each, priority names mapped to 0 to 4). Unreadable output returns a clear error (502) and nothing is created.
- **Routing.** Summaries and stand-ups use the `summarise` capability, status updates use `write`, plans use `chat`; settings pick the models. Every call is metered by feature (`work.summary`, `work.status`, `work.standup`, `work.plan`).
- **Not built here:** scheduled or proactive digests, an agent that acts on tasks by itself (p4), reading task comments, time-blocking suggestions (needs the calendar plus workload, p2-11).

## Consequences
- Until the owner has read Anthropic's data terms (d-06), only demo data should be used with it.
- Drafts are one-shot (no streaming); a long project can take several seconds.
