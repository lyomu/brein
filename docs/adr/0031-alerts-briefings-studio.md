# 0031. Proactive alerts, executive briefings and the AI writer studio

Status: proposed, for the owner to review. Covers tracker items p4-10, p4-11 and p4-12.

## Decisions

**Alerts (p4-10) are found by fixed rules, not by an AI.** Rules are easy to explain and test, cost nothing to run, and cannot invent a problem.
- A project is at risk when at least 3 tasks are overdue and they are at least 25% of its open tasks (critical at 50%).
- A person is overloaded when more than 40 estimated hours fall due in one of this week and the next two (critical at 48).
- A task is a bottleneck when it is late or unassigned and holds up at least 2 open tasks.
- An approval waits too long after 3 days; a proposed decision after 14 days.
- A worker scans hourly. An alert is raised once, notifies once, can be dismissed, and closes itself when the cause goes away.
- Each alert is shown only to the people it concerns: project alerts to people who can see the project, person alerts to that person and managers, approval alerts to the approver.

**Briefings (p4-11) gather the figures first, then ask the model only to word them.**
- Only workspace managers can write one, because the figures are company-wide. The figures are collected as that manager, before any model call.
- The model must cite figures as [F1], [F2]; citations to numbers that do not exist are removed.
- If the model is unavailable, the briefing is saved as the plain facts and marked "Facts only".
- A briefing is private to the person who wrote it.

**Studio (p4-12) drafts are private, versioned text.**
- Kinds: procedure, policy, brief, email, announcement, agenda, report, rewrite, translate, slide deck outline, tracker.
- Company knowledge is used only if the person ticks the box, and then only what they can already read, through the context engine (ADR 0027).
- The model is told to write "[to be confirmed]" instead of guessing facts.
- Deck and tracker drafts must be valid JSON; if not, the model gets one repair attempt, then the request fails clearly.
- A tracker becomes real tasks only on request, through the normal task creation, so a person cannot create tasks in a project they cannot edit.

## Consequences
- Alerts are blunt: thresholds are fixed in code. A settings screen for thresholds is a later step.
- Briefings are written on request or on a schedule (see the update below).
- Studio cannot save a draft as a wiki page: wiki content is built in the browser editor, so a server cannot write it. People copy the text in.
- Nothing here sends company text to a model before d-06 (Anthropic data terms) is settled, except the briefing figures and drafts a person asks for.

## Not built
AI explanations on alerts; slide or spreadsheet files (decks and trackers are JSON shown as text); media generation; sharing drafts with others; editable thresholds.

## Update (2026-12-26): scoped, compared, shared and scheduled briefings
- **Scope.** A briefing is about the whole company (workspace managers only, as before), one team (its members, or a manager) or one project (anyone who can see it). The facts come from the same filtered Insights queries as the dashboards (ADR 0025 update), run as the writer, so a team or project briefing only holds numbers the writer can see.
- **Compared.** Counted figures carry the previous period's value (the day or the week before), and the writer is asked to say what moved. Each fact is kept as a list (`fact_list`: number, text, value, previous value, link to the page behind it), next to the numbered text sent to the model.
- **Readable and linked.** The page shows the headline and the three sections as cards, each `[F3]` as a link to the fact's page, and the compared figures as a chart with a table. A facts-only briefing shows the facts as links.
- **Shared.** The writer can share a briefing with chosen people. Each is notified (new "Briefings" notification type) and can read it under "Shared with me", but cannot share it on. The writer can also post it to a channel they are in, as a message from them, with the citations stripped. Before sharing, the page warns that readers see every figure in it, including ones they could not open themselves. That is the writer's choice, as with forwarding a report.
- **Scheduled.** A schedule (daily, or weekly on a chosen day; an hour in a named time zone; a scope; recipients; a channel) is run by a worker every ten minutes. The worker writes the briefing as the schedule's owner with their access at that moment, then delivers it to the recipients and the channel, and notifies the owner. The schedule moves on before writing, so a failure never repeats in a loop. It is paused if the owner can no longer write that scope, and removed if the owner leaves. Each person can keep up to 10 schedules.
- **Tests.** BriefingsIT covers the project scope with previous values and links, a hidden project (404) and a member asking for a company briefing (403). It also covers sharing, reading, refusing to share on, the channel post and unsharing; a schedule run as its owner and delivered, not due again, then paused and deleted; the next-run arithmetic across time zones; and the existing facts-first, model-down and privacy tests. TenantIsolationIT includes the new tables. Web tests cover the sections, the linked citations, writing, sharing and the schedules list. Not tried by eye in a browser.
- **Still not built.** AI explanations on alerts, editable thresholds, and per-department briefings (teams and projects cover most of it).
