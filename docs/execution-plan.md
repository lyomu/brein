# Company Brain: execution plan

The whole blueprint scoped into seven phases, in dependency order: design system, foundation, work management, collaboration and operations, intelligence and agents, enterprise, and launch readiness. Company Brain ships as one release, so the phases are build order, not separate launches. Each ends at a checkpoint where everything built so far runs end to end.

**Status:** Phase 0 is built and in review. 38 of 108 items done. 16 decisions open, 7 of them needed during Phase 1.

**Latest round (24–25 December 2026):** a type scale and shared page, field and list components across every screen; tasks on their own page; projects that open on their tasks; finished Operations, Customers and Procurement screens; meetings, decisions and workload screens; workflows as versioned graphs with a visual editor and schedules (ADR 0042). Checked with focused tests and in a browser; the full API and web suites were not rerun this round. Demo data: `infra/tools/seed-demo.mjs`, `seed-more.mjs`, then `seed-extra.mjs`.

Source of truth for scope: [company-brain-blueprint.md](company-brain-blueprint.md). Live tracker: the Company Brain execution plan artifact. Update this file when statuses change.

Status values: `Not started`, `In progress`, `In review`, `Done`, `Blocked`.

## Phase summary

| Phase | Goal | Estimate | Progress |
| --- | --- | --- | --- |
| 0. Design system | A reusable component library and app shell, so every later screen is assembled, not designed from scratch. | Built; awaiting your review | 12/13 |
| 1. Platform foundation | Tenancy, identity and permissions proven safe, then the wiki and a first AI assistant that only sees what the asker may see. | Foundation, people, search, wiki, AI gateway, assistant and wiki AI built and tested; only the offline app (p1-27) left | 26/27 |
| 2. Work management | Projects, tasks, calendar and meetings on the shared model: the Jira/Linear/Asana half of the core goal. | 6–8 wks (team estimate) | 0/14 |
| 3. Collaboration and operations | Native chat on the Elixir service, plus the operational modules that run a company day to day. | 6–10 wks (team estimate) | 0/12 |
| 4. Intelligence and AI workforce | The brain proper: company memory, a context engine that enforces permissions, and governed agents that act. | 6–10 wks (team estimate) | 0/13 |
| 5. Enterprise and ecosystem | What larger customers need to buy: identity, governance, self-hosting, finance, CRM and a wider ecosystem. | Ongoing (team estimate) | 0/13 |
| 6. Launch readiness | Prove the full product is safe to release, with design partners already using it. | Runs alongside Phase 5; gates the release | 0/16 |

## Phase 0: Design system

**Goal:** A reusable component library and app shell, so every later screen is assembled, not designed from scratch.  
**Checkpoint:** You approve the gallery at /gallery; Step 1 starts with its own plan.  
**Estimate:** Built; awaiting your review  
**Blueprint:** §7.1, STARTER_PROMPT Step 0

### Built

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [x] | p0-01 | pnpm workspace: Next.js 16 web app, design-system package, Vitest | Done | §8.3 |
| [x] | p0-02 | content-engine tokens mapped onto shadcn; sidebar on the page surface; neutral-grey dark theme | Done | §7.1 |
| [x] | p0-03 | Instrument Sans and Material Symbols Sharp, self-hosted; text capped at 12px, medium weight by default | Done Superseded in December 2026 (ADR 0039): the 12px cap is gone. Type scale: page title 20px, section 15px, card title and body 13px, details 12px. | §7.1 |
| [x] | p0-04 | 17 shadcn components restyled (Button to Command) | Done | §7.1 |
| [x] | p0-05 | Ported patterns: StatusChip, MetricCard, EmptyState, AIGeneratingState, ConfidenceIndicator | Done | §7.1 |
| [x] | p0-06 | Avatars: per-person colours, initials, presence dots, agent squares | Done | §7.1 |
| [x] | p0-07 | App shell: 11-item nav, top bar, ⌘K command centre, placeholder pages | Done | §7.3, §7.5 |
| [x] | p0-10 | Rail-and-panel navigation (Asana/Linear style) with contextual module panels | Done | §7.2 |
| [x] | p0-11 | Notion-style workspace menu: settings, invites, account and organisation switching | Done | §7.2, §10.1 |
| [x] | p0-12 | Classic sidebar kept as a second design, switchable from the account menu | Done | §7.2 |
| [x] | p0-13 | Linear-style task list sample: views, grouping, breakdown filters | Done | §4.2 |
| [x] | p0-08 | Gallery plus accessibility, keyboard, contrast and type-scale tests (87 passing) | Done | §10.5 |

### Sign-off

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p0-09 | Design review and approval of the gallery | In review | Step 0 |

## Phase 1: Platform foundation

**Goal:** Tenancy, identity and permissions proven safe, then the wiki and a first AI assistant that only sees what the asker may see.  
**Checkpoint:** An organisation on its own subdomain signs up, invites people, builds its structure, writes wiki pages and gets cited AI answers; tenant-isolation tests pass.  
**Estimate:** Foundation slice built and tested; wiki and AI next  
**Blueprint:** §14 Phase 1, §20, STARTER_PROMPT Step 1

### Specification

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [x] | p1-01 | Product requirements with acceptance criteria for foundation modules | Done: accepted by the owner, docs/spec/01-foundation-requirements.md | §20.2 |
| [x] | p1-02 | Canonical domain model and entity relationship diagram | Done: accepted by the owner, docs/spec/02-domain-model.md | §9, §20.3 |
| [x] | p1-03 | Permission model: hybrid roles + item grants, incl. guests and agents (ADR 0008) | Done | §10.2, §20.4 |
| [x] | p1-04 | Core user journeys: executive, manager, employee, administrator | Done: accepted by the owner, docs/spec/03-user-journeys.md | §20.5 |

### Foundation slice

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [x] | p1-05 | Full monorepo: Java API, Elixir chat; Docker Compose with Postgres+pgvector, Redis, MinIO, Mailpit | Done | §8.3, §8.4 |
| [x] | p1-06 | Tenancy: tenant_id on every table, row-level security, tenant-scoped foreign keys, Flyway migrations | Done | §10.1 |
| [x] | p1-07 | Subdomain routing: tenant resolved from host in the API and the web app | Done | §10.1 |
| [x] | p1-08 | Authentication: sign up, sign in, MFA with recovery codes, password reset and change, invitations, sessions, workspace switching | Done | §10.2 |
| [ ] | p1-09 | Organisation structure: departments, teams, office locations and reporting lines with an org chart | In review: rebuilt December 2026 (ADR 0045). Organisations, department heads and team leads, editing, moving and deleting the structure, a page per department and team, and an org chart by manager or department, with the chart as of a past date | §4.1 |
| [x] | p1-10 | Roles and permissions through one permission layer | Done | §10.2 |
| [x] | p1-11 | Audit log, transactional outbox, Redis-backed workers | Done | §11 |
| [x] | p1-12 | Platform admin (minimal): create and suspend organisations, MFA-only login | Done | §10.6 |
| [x] | p1-13 | Shell wired to real sign-in and workspaces; generated, strictly typed OpenAPI client | Done | §8.5 |
| [x] | p1-14 | Tenant-isolation and permission test suites: 135 API, 10 chat and 255 web and design-system tests passing | Done | §15.1 |

### Core modules

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p1-15 | People: directory with live presence, employee profiles, role changes, deactivation | In review: rebuilt December 2026 (ADR 0045). A profile page per person (photo, contact, bio, working hours, skills, employment details for HR, employee documents, job history with effective dates, work, out today); the directory as cards or a table with filters and search by skill; "who knows about X" behind a switch (d-06) | §4.1 |
| [x] | p1-16 | Notifications: in-app bell with live updates, email, per-type preferences | Done | §14 |
| [x] | p1-17 | Search foundation: permission-aware full-text search over people, teams, departments and places, in Ctrl/Cmd+K and /search; pgvector ready for a model (ADR 0011) | Done | §5.1, §19.1 |
| [x] | p1-18 | Wiki: nested pages, rich-text editor, versions, sharing, comments; pages in search, limited to who they are shared with | Done | §4.3 |
| [x] | p1-19 | Real-time collaborative editing for the wiki: Yjs edits checked and numbered by the API, relayed by the gateway, live cursors (ADR 0009, 0012) | Done | §19.3 |
| [x] | p1-22 | Wiki round 2: 40px page title and stepped headings (ADR 0013); "/" insert menu and selection toolbar with text colour and highlight; callouts, columns, toggles and toggle headings, to-dos, equations, coloured code, page links; page menu with lock, duplicate, move, favourites, notify me, analytics and appearance; export to Markdown, HTML and PDF; import from Markdown, HTML and Word | Done | §4.3 |
| [x] | p1-25 | Wiki page tree in the Knowledge side panel, like Notion: pages nest like folders, drag to reorder or drop one inside another, + to add a subpage | Done | §4.3 |
| [x] | p1-26 | Meaning-based search: Voyage AI or any self-hosted OpenAI-style embeddings server, chosen by setting; optional bundled server (ADR 0014) | Done | §5.1, §19.1 |
| [x] | p1-20 | AI gateway: Claude adapter first, pluggable adapters for any API model, usage metering (ADR 0010, 0015) | Done | §5.6, §13.1 |
| [x] | p1-21 | Basic AI assistant: permission-aware retrieval with source citations. Chat history is private to each person (checked: tests pass; not yet tried by eye). | Done | §5.1 |
| [x] | p1-23 | Wiki AI skills on selected text (improve writing, proofread, explain, reformat, edit with AI) and "Use with AI" in the page menu. Results are previewed, then applied through the editor | Done (API and web tests pass; not yet tried by eye or against the live model) | §5.6 |
| [x] | p1-24 | Wiki: suggested edits (cards editors accept or reject), emoji reactions, and offline editing (unsent edits survive a reload; chosen pages reopen without a connection) | Done (API and web tests pass; not yet tried by eye; offline is wiki-only and the app itself still needs a connection to load, see p1-27) | §4.3 |
| [ ] | p1-28 | Wiki blocks like Notion (ADR 0046): "+" and drag handle with a block menu, a sectioned insert menu with previews; image, video, audio, file, bookmark, table, person and page mentions, dates with reminders, emoji, table of contents, breadcrumb, synced blocks, buttons, Mermaid, embeds from allowed sites, live project, goal and calendar views, charts from a table, CSV and Notion/Confluence import, an AI block behind a switch (off); Export as PDF and Word as real documents | In review: API and web tests pass; headless Chrome checked the gutter, insert menu, table, Mermaid, mention, block menu, and the PDF and Word downloads; charts, table of contents and dates still to check in a browser; not yet tried by eye | §4.3 |
| [ ] | p1-27 | System-wide offline: app works without a connection (service worker, read cache, write outbox with idempotency keys, catch-up). Plan in docs/offline-plan.md; build later | Not started | §8 |

## Phase 2: Work management

**Goal:** Projects, tasks, calendar and meetings on the shared model: the Jira/Linear/Asana half of the core goal.  
**Checkpoint:** A team runs a real project end to end: goal, project, tasks across views, calendar, meeting, action items.  
**Estimate:** 6–8 wks (team estimate)  
**Blueprint:** §14 Phase 2, §4.2, §4.4

### Projects and tasks

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p2-01 | Projects and portfolios: templates, owners, milestones, risks, status reports | In review: projects with owner, description, tags, sharing, archive, milestones; portfolios with a roll-up over only the projects the reader can open; project templates (saved from a project, started from the new-project dialog); risks with a likelihood-times-impact score; status reports that notify the project owner when at risk or off track (V39, ADR 0036). API and web tests with axe pass. Not tried by eye in a browser. December 2026: the project page opens on Tasks, with Overview, Timeline, Backlog and Gallery tabs and one page scroll. Add risk and Post report open dialogs; archive, restore and custom fields work. Portfolios get full create and edit forms with an owner. December 2026: each task has a Jira/Linear-style page and a quick-create dialog (ADR 0016 update). 25 December 2026: projects rebuilt in Linear's style (V68, ADR 0016 update): a projects table with health, current milestone and progress sparklines; priority, icon and colour, summary, members and initiatives; drafts with a save-to-drafts prompt and Work → Drafts; a project page with property chips, latest update with progress since, and a side panel with a burn-up; an Activity tab with comments and updates; Tasks holding the list, timeline, backlog and gallery; "Create with Agent" behind a switch (off). API and web tests pass. 26 December 2026 (ADR 0036 update): programmes (a portfolio inside one top-level portfolio, figures rolled up with each project once), the goals a portfolio serves, a Templates page to edit saved templates, and risk history (a History button, and risk changes in the project's Activity). PortfoliosIT and web tests pass; a browser run before this work found and fixed a search bug that left Link work empty. Not yet looked at by eye. | §4.2 |
| [ ] | p2-02 | Tasks and subtasks: assignment to people or agents, recurring, checklists, custom fields, bulk actions | In review: tasks, subtasks, people assignment, comments, history, my tasks, plus checklists, custom fields (text, number, date, select), repeating tasks (next copy on completion) and bulk changes (ADR 0022). Not tried by eye in a browser. December 2026: each task has its own page at /work/tasks/KEY; old ?task= links redirect there. December 2026: tasks can be assigned to AI agents; the run acts for the person who assigned it and its changes wait for approval. Also files on tasks, @mentions, followers, formatted descriptions and comments (ADR 0016 update). | §4.2 |
| [ ] | p2-03 | Configurable statuses and workflows per department | In review: built and tested (ADR 0018). A default workflow plus one per department; five kinds (backlog, not started, in progress, done, cancelled) keep progress, blockers and My tasks working; admins edit under Administration → Workflows; projects that change department map tasks by kind. Not tried by eye in a browser. | §4.2 |
| [ ] | p2-04 | Views: list, board, calendar, timeline, table and gallery, also embeddable inside wiki pages | In review: list, board, table, timeline (bars and arrows), by-due-date and gallery views (ADR 0021, 0022). Not tried by eye in a browser. December 2026: a calendar view, search, filters, grouping and saved views (personal or shared) on a project's tasks; wiki task blocks can show a shared view or filters ("assigned to me" is the reader). Wiki embedding of views is built. | §4.2 |
| [ ] | p2-05 | Dependencies, blockers and critical path | In review: dependencies, blockers and the critical path (highlighted on the timeline; ADR 0021). Not tried by eye in a browser. | §4.2 |
| [ ] | p2-06 | Engineering: epics, backlogs, sprints, bugs, releases; GitHub and GitLab links | In review: built and tested (ADR 0022). Task kinds (epic, story, bug with severity), backlog, sprints (one active), releases; GitHub and GitLab repositories with verified webhooks that link pull requests to tasks by key. Tested against locally signed payloads, not run against the real GitHub or GitLab. Story points and burndown remain. Not tried by eye in a browser. December 2026: the task page shows a task's type and sprint, and the create dialog sets type, milestone and sprint. | §4.2 |
| [ ] | p2-07 | Project documents linked to the wiki | In review: built and tested. Attach wiki pages to a project and see the projects a page is used in; each side shows only what the viewer can open (V17). Not tried by eye in a browser. | §4.2 |

### Time

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p2-08 | Native calendar | In review: built and tested (ADR 0019, V18 and V19). Personal, team, department and company calendars; events with invitations and answers, simple repeats, month and week views, your task due dates on the grid; busy times and a find-a-time suggestion; rooms with double-booking checks. Rebuilt 2026-12-25 in the style of Google Calendar and Outlook (ADR 0019 update, V61): day, week, month and agenda views on a time grid, drag to create, move and resize, quick create, peek, full editor with a scheduling assistant; time zones, richer repeats, editing one occurrence, reminders, video links, outside guests with .ics, leave as out of office, focus time. Not tried by eye in a browser. | §4.4 |
| [ ] | p2-09 | Two-way sync with Google Calendar and Outlook | In review. Built and tested against a stand-in Google calendar, not run against Google or Outlook. Two-way sync of a person's personal calendar: new, changed and deleted events both ways; if both sides changed, the outside copy wins and the summary says so (ADR 0025). 2026-12-25: syncs automatically every 15 minutes, and repeating and all-day events sync both ways (V62, V63, ADR 0025 update). Remains: attendees are not synced, no push-notification triggered sync, single-date changes made here are not pushed outside, Outlook adapter tested only through the same code path as Google shapes (no Graph stand-in test), not tried by eye in a browser. | §19.1 |
| [ ] | p2-10 | Meetings: agendas, notes, action items that become tasks | In review: built and tested (ADR 0021, V20). An event becomes a meeting with an agenda, a notes page in the wiki shared with attendees, and actions that become tasks. Meetings list page and AI summaries remain. Not tried by eye in a browser. December 2026: meetings list and page (Calendar → Meetings); action items become tasks. | §4.3 |
| [ ] | p2-11 | Workload and capacity views; estimates versus actual time | In review: built and tested (ADR 0021). Estimates, start dates and manual time entries; weekly workload against calendar busy time with overload flagged (Work → Workload). Per-person capacity and time zones remain. Not tried by eye in a browser. December 2026: the Workload page has totals, a period choice, search and filters. | §4.4 |

### Goals and AI

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p2-12 | Goals and OKRs aligned to projects and tasks | In review: built and tested (ADR 0021). Company, department and team goals; key results linked to projects, tasks and milestones with calculated progress and a manual override (Work → Goals). Not tried by eye in a browser. December 2026: goal create and edit forms with level, parent goal, owner, dates, and key results linked to projects or tasks. 26 December 2026 (ADR 0021 update): key results measured by a number (start, target, current, unit), personal goals, check-ins with health that tell the owner, a goal history on an Activity tab, milestones linkable from the page, projects and portfolios serving a goal shown on it, figures and filters on the Goals page, archived goals with Restore, and sub-goals kept when a goal is deleted. Bugs found in a browser run fixed: Link work search returned nothing, and the goal panel could stay on "Loading…" after saving. PlanningIT and web tests pass. Not yet looked at by eye. | §4.2 |
| [ ] | p2-13 | AI project manager | In review: built and tested (ADR 0020). On a project page, "AI" writes a summary, a status update or a stand-up from the project's own tasks, and proposes tasks from a brief that you tick and create. It reads and drafts only. Scheduled digests and acting on tasks remain. Not tried against a real model by eye; use demo data until d-06 is settled. | §5.2 |
| [ ] | p2-14 | Usability test of the two navigation designs with design partners; keep the winner, delete the other | Not started | §7.2 |

### Personal work queues

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p2-15 | Menu clean-up: no link leads to a placeholder page | In review. Leave points at Operations → People ops (Leave tab, chosen by ?tab=leave); /work and /people send people to My tasks and the directory; links to unbuilt screens removed (Views, Documents, Meetings, Agent activity, Admin General, the demo "Your teams" group and its sample task list); fixed counts removed; the "is coming" catch-all is gone. test/nav-routes.test.ts checks that every menu link has a route file. Not tried by eye in a browser. | §7.2 |
| [ ] | p2-16 | Work Inbox: what needs you, in one list | In review (ADR 0038). Work → Inbox lists open tasks assigned to you, workflow approvals, leave and expense requests you can decide, suggested edits on wiki pages you own, and unread mentions; each links to its source and leaves when you act there. A new inbox module asks each feature module, which applies its own access rules; no new tables. Live count badge from /inbox/counts, refreshed by notification and task events. InboxIT (viewer, outsider, guest, other workspace) and web tests with axe pass. Remains: snooze, service-desk requests, onboarding steps. Not tried by eye in a browser. December 2026: fixed a broken mail drafts query that took down Inbox, Reviews and Drafts. A source that fails is now skipped, and the list says it is incomplete. | §7.2, §14 |
| [ ] | p2-17 | Reviews: work waiting for your approval or review | In review (ADR 0038; the meaning is for you to confirm). Work → Reviews is a filtered view of the Inbox: workflow approvals, leave and expense decisions, and suggested edits on wiki pages you own, with its own live count. Task reviews are not included: tasks have no reviewer today. InboxIT and web tests with axe pass. Not tried by eye in a browser. | §7.2 |
| [ ] | p2-18 | Drafts: your unfinished things | In review (ADR 0038; the meaning is for you to confirm). Work → Drafts lists your mail drafts (synced from your own mailbox), Studio drafts and AI proposals waiting for you, each with a resume link; Studio drafts and proposals can be discarded there. Live count in the panel. DraftsIT (owner only, shared-inbox colleague, guest, other workspace) and web tests with axe pass. Also lists unpublished wiki pages (new page flag `draft`, V44: visible to the creator only, hidden from tree, search and export until published; publish and move back from the page menu; WikiDraftIT checks every read path) and replies you saved with Save draft in the mail composer (V45, yours alone, also in shared inboxes; removed on send; discard from Drafts). Drafts synced from a shared inbox are listed for nobody (no known author). Not tried by eye in a browser. | §7.2 |

## Phase 3: Collaboration and operations

**Goal:** Native chat on the Elixir service, plus the operational modules that run a company day to day.  
**Checkpoint:** People chat, run approvals and service requests, and see the decisions behind the work, all in one place.  
**Estimate:** 6–10 wks (team estimate)  
**Blueprint:** §14 Phase 3, §4.3, §4.5

### Communication

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p3-01 | Elixir/Phoenix realtime service adapted from sales-dashboard chat; tenant from subdomain, presence | In review. Built on the existing gateway (services/chat, ADR 0003/0024): a new room:<channel> topic, joined with a one-minute room token the API issues only to people who may open the conversation (cb-room audience, tenant and person checked); typing signals and who-is-here presence per conversation; message nudges (ids only, no text) reach the tenant channel through the outbox. Elixir tests: 12 pass with 'docker build --target test services/chat'. Remains: not tried by eye in a browser; no load test of many rooms. | §8.1, §20.9 |
| [ ] | p3-02 | Native chat: DMs, groups, channels, threads, reactions, files, announcements, search | In review. API module chat (V23): public and private channels, groups (up to 20), one-per-pair direct messages, announcement channels (admins post only), threads (one level), reactions, edits and deletes (author or admin), unread counts, mute, archive, mentions and DM notifications, message search limited to conversations the person can open. Files (up to 10 MB) now go to MinIO (V29, ADR 0032, run against a real MinIO container); older files stay in the database and still download; with no store configured they stay in the database. Web: Channels, Direct messages, Threads and Announcements screens with typing indicator. Remains: channel names in the global search; guests have no chat; a MinIO user limited to the bucket; not tried by eye in a browser. December 2026: the new-message picker is a dialog with people search, and people can be added to an existing channel or group. Later in December the screens were rebuilt in the style of Slack (ADR 0024 update, V57): one sidebar with presence, grouped messages with a New line, hover actions, emoji picker, light Markdown, mentions in the text, pins, saved messages, links to a message, file cards, link previews through the shared fetch guard, browse channels, and Saved and Threads views. | §4.3 |
| [ ] | p3-03 | Optional Slack and Teams integration: connect, sync, index | In review. Built and tested against a stand-in server, not run against Slack or Teams. Slack (OAuth, signed inbound events with challenge, channel messages) and Teams (incoming webhook address) post messages from the workflow builder (send_chat_message action, sent after the change is saved) and from a test button. Remains: Slack slash commands and mapping Slack people to members, indexing Slack content into search, Teams sign-in and bot, real apps from the owner, not tried by eye in a browser. | §4.3, §19.1 |
| [ ] | p3-04 | Meeting transcription and summaries, where permitted | In review. Consent and summaries built (ADR 0025). Audio transcription now built (ADR 0032): the organiser uploads a recording (up to 50 MB) after every attendee agreed; it goes to a self-hosted Whisper server (compose profile transcription) and only the text is kept; transcripts are deleted after 90 days by a worker. Tested against a stand-in speech server, not the real Whisper image. Remains: long recordings in the background, speaker names, d-06 data terms before summaries use real data, not tried by eye in a browser. | §5.5 |
| [ ] | p3-05 | Decision register: what, who, when, why, and the work that followed | In review: built and tested (ADR 0021). Decision register: what, who, when, why, status, linked meeting and the tasks that followed; permission-aware (Knowledge → Decisions). Not tried by eye in a browser. December 2026: decisions can be edited, searched and filtered by status. | §4.3 |

### Operations

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p3-06 | Forms and service desk: HR, IT, leave, procurement; SLAs and escalations | In review: built and tested (ADR 0023). Forms with typed fields, requests with comments, a handler queue, SLA deadlines with lazy escalation (Operations → Requests). (Clock-driven escalation and the form builder screen are now built.) Not tried by eye in a browser. December 2026: requests have a priority, and a report shows what was opened and finished, deadlines met, and counts by form, priority and handler. 25 December 2026 rebuild (ADR 0023 update): queue views with counts and filters, a request page with a timeline, internal notes, files, SLA timers for first reply and resolution, "waiting for requester" pausing the clock, escalation and 80% warnings on a timer, and AI reply drafts behind cb.operations.ai-enabled (off). | §4.5 |
| [ ] | p3-07 | Workflow builder: triggers, conditions, approvals, webhooks, history | In review: built and tested (ADR 0023, V22). Rules with triggers, conditions, actions (notify, webhook, approval, create task), approvals, outgoing and incoming webhooks and run history (Operations → Workflows). Outgoing webhooks tested against a local stand-in server. Visual flow editor and schedule triggers remain. Not tried by eye in a browser. December 2026 (ADR 0042, V51): workflows are versioned graphs of checks, actions, approvals and waits, with branches. Drafts are checked before publishing, and a run finishes on the version it started with. Daily, weekly and monthly schedules run once per time slot, as the person who published. Visual editor with a canvas, a keyboard-friendly list view of the same steps, versions and run history. Not yet tried by hand: dragging and connecting on the canvas. | §4.5 |
| [ ] | p3-08 | Employee lifecycle: onboarding, offboarding, leave, reviews, one-to-ones | In review: built and tested (ADR 0023). Onboarding and offboarding checklists, leave with balances and manager approval, review cycles, private one-to-ones (Operations → People ops). Scheduling screens for reviews and one-to-ones remain. Not tried by eye in a browser. December 2026: screens to start onboarding and offboarding, add leave types and review cycles, submit reviews and cancel leave. 25 December 2026 rebuild (ADR 0023 update): a page per section, a who's-out calendar, team balances, leave asked in a side panel, review cycles with their own questions and self-reviews answered step by step, and one-to-ones with talking points, shared notes and private notes. | §4.1 |
| [ ] | p3-09 | Assets, licences, budgets and expense requests | In review: built and tested (ADR 0023). Assets, licences with seat limits, budgets, and expense requests with approval and over-budget protection (Operations → Assets, Finance). Not tried by eye in a browser. December 2026: screens to add and assign assets, asset history and maintenance, licence seats and renewal reminders, budgets, spending alerts, and marking expenses paid. 25 December 2026 rebuild (ADR 0023 update): an Operations landing page, one approvals inbox, approval tiers by amount, budget cards and budget pages with monthly charts, expense pages with receipts and approval steps, and expenses in any currency with tax. 26 December 2026 (ADR 0023 update, assets and licences completed): a sectioned New asset form with the next tag suggested, a fuller asset page (photo, make and model, serial, location, condition and its history, supplier and order, warranty days left, cost to own), teams as holders, licences billed monthly, yearly or once with a page, history and delete, CSV import that adds all or nothing, a person's equipment on their profile and leaving checklist with Take everything back, assets from a received purchase order, and every asset and licence change audited. 26 December 2026 (ADR 0047): expense claims are itemised, made in a dialog with the receipt, edited or withdrawn while waiting, sent again after a decline, and paid with a reference. | §4.4 |

### Integrations and reporting

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p3-10 | Integration framework: OAuth, scopes, webhook verification, sync health | In review. Built and tested against a stand-in server, not run against any real provider. Module integrations (V24): OAuth code flow with PKCE and a single-use ten-minute state tied to the person; tokens sealed with the existing SecretBox and never returned; scopes recorded and checked before a calendar sync; signed webhooks per connection (GitHub HMAC, Slack v0 signature with a five-minute window and challenge, Google channel token, Microsoft clientState) with a log of accepted and rejected calls; sync health (degraded after one failure, error after three, cleared by a success); token refresh. Admin screen at /admin/integrations. Remains: no scheduled background sync (sync is on demand), provider-side token revocation on disconnect, real OAuth apps (owner supplies client ids and secrets), not tried by eye in a browser. | §12 |
| [ ] | p3-11 | Core integrations: Google Workspace, Microsoft 365, GitHub | In review. Built and tested against a stand-in server, not run against the real provider. Adapters for Google Workspace (account, calendar), Microsoft 365 (account, calendar) and GitHub (account, repository count, signed webhooks). Remains: Drive, Gmail, Teams-via-Graph, SharePoint, importing GitHub repos into the work module (links already exist from bundle B), real OAuth apps from the owner, not tried by eye in a browser. | §12 |
| [ ] | p3-12 | Initial reporting and dashboards | In review. Insights module: one overview of counts across work, goals, people, requests, money, connections and chat, plus two weeks of activity, for people who manage the workspace; never returns titles, messages or names. Screen at /insights/dashboards. Remains: per-project and per-person reports, saved and scheduled reports, export, risks view, not tried by eye in a browser. December 2026: every dashboard figure links to its page; Risks gets filters. 26 December 2026 (ADR 0025 update): dashboards in tabs (Work, Sprints, Goals, Requests, People & money) with charts (created vs resolved, cumulative flow, cycle time, velocity, sprint burndown and burn-up, goal health and progress, request ageing, spending) and one row of filters kept in the address; open to every member, scoped to what they can see; sprint scope history (V75). | §4.6 |

## Phase 4: Intelligence and AI workforce

**Goal:** The brain proper: company memory, a context engine that enforces permissions, and governed agents that act.  
**Checkpoint:** An agent with a human owner runs on a trigger, stays inside its scopes, stops at approvals, and leaves a full audit trail.  
**Estimate:** 6–10 wks (team estimate)  
**Blueprint:** §14 Phase 4, §5, §6

### AI platform

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p4-01 | Company memory (explicit, operational, conversational, procedural, historical) with correction and deletion | In review. Memory with five kinds, three scopes (workspace by managers, team, private), recall filtered by permission, corrections with notes and history, real deletion, expiry. Screen at Knowledge > Memory. API and web tests with axe pass. Remains: the AI does not read it yet (needs p4-02), not in global search, review prompts. Not tried by eye in a browser. ADR 0026. | §5.1 |
| [ ] | p4-02 | Context engine: relationship-aware retrieval; permissions checked before any model call | In review. Context engine gathers from wiki and people (search), company memory, projects, tasks and meeting transcripts; each source applies its own permission check before anything reaches a model; items carry a relation line (project, assignee, blockers, who recorded it). Chat is not a source (your decision). The assistant now uses it. API tests pass. Remains: multi-step relationship following, meaning-based matching outside the wiki, ranking across sources. Not tried by eye in a browser. ADR 0027. | §6.1 |
| [ ] | p4-03 | AI orchestrator: routing, fallback, tool selection, output validation | In review. Orchestrator runs a skill: the model picks tools, tools run as the signed-in person, results go back as data, step limit, output checked with one repair attempt, audit entry per run, metered through the gateway. Routing and fallback stay in the gateway. Screen: Admin > AI skills. API and web tests pass (scripted stand-in model). Remains: skills that write drafts, saved runs, user-defined skills. Not tried by eye in a browser and not run against a real model. ADR 0028. | §6.1 |
| [ ] | p4-04 | Skills registry and tool registry | In review. Registry of tools (read, draft, change kinds) and skills; unique names and unknown tools rejected at start-up; skills may not use tools that change data (your d-11 rule). Four read-only tools (search, my tasks, one task, memory) and two skills (research, my-week). Catalogue at Admin > AI skills. Remains: draft tools, change tools behind approvals (p4-08), extending without code. Not tried by eye in a browser. ADR 0028. | §6.1 |
| [ ] | p4-05 | AI evaluation suite: groundedness, citation accuracy, tool behaviour | In review (ADR 0030). Eight fixed, made-up cases (no company data): four on answers (grounded in one or two sources, says so when it cannot answer, ignores an instruction hidden in a source) and four on tools (uses the right tool, none when not needed, ignores an instruction in a tool result, proposes a change instead of making it). Measures groundedness, citation accuracy and tool behaviour by word matching, and keeps each run so a change of model or prompt can be compared. Admin > AI evaluation, for people who manage AI; about 15 model calls a run. The suite itself is tested against a good and a bad scripted model. Remains: scheduled or pre-release runs, comparison charts, cases made from your own questions. Never run against a real model. Not tried by eye in a browser. | §15.1 |

### Agents

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p4-06 | Agent runtime and builder: identity, owner, triggers, limits, memory, audit | In review (ADR 0029). Agents with a name, role, purpose, instructions, human owner, tool list, action level, limits (steps, runs a day), sharing, pause and delete. An agent acts for the person who runs it (or its owner on a schedule or from a workflow) and can reach only what they can. Run history with steps; per-agent stats; usage metered under the agent's id. Screen at Workforce > Agents. Remains: agent roles of their own, agent memory, per-agent cost limits, the stand-alone Workforce > Activity feed. Built and tested against a scripted stand-in model, not a real one. Not tried by eye in a browser. | §5.4 |
| [ ] | p4-07 | Scheduled and event-driven agents; bounded multi-agent delegation | In review (ADR 0029). Triggers: Run button, schedule (every 1 to 720 hours, a worker checks each minute), and a workflow action run_agent (event data passed in as data). Delegation: up to five other agents as extra tools, two levels deep at most, never in a circle, never with a higher level than the asker, each handed-over run recorded with its parent. Remains: triggers from chat mentions, task assignment, incoming webhooks and thresholds; offering run agent in the workflow builder screen. Tested with a stand-in model. Not tried by eye in a browser. | §5.4 |
| [ ] | p4-08 | Human approval checkpoints across action levels 1–3 | In review (ADR 0029). Your d-11 rule: read and draft only. Level 1 reads; level 2 may propose changes (create a task, comment on a task) that wait in Workforce > Approvals. Approving makes the change as the approver, once, through the normal permission checks; rejecting changes nothing; proposals expire after seven days. Tested: a member who cannot see a project cannot approve a change into it. Remains: level 3 (acting without asking), notification when a proposal is decided, more change tools. Not tried by eye in a browser. | §6.2 |
| [ ] | p4-09 | Agent performance and AI cost analytics; budgets, limits and alerts | In review. Usage by feature, model, person, agent and day; monthly budget with warning at a percentage and optional hard stop; alerts to managers once per threshold; screen at Admin > AI usage (ADR 0026). Agent performance: per-agent run counts (accepted, not accepted, failed, stopped), average model calls, proposals approved, rejected and waiting, shown on Workforce > Agents (ADR 0029). Remains: per-agent and per-person cost limits (you chose workspace-level only), cost per agent on the agent screen. Not tried by eye in a browser. | §13.1 |

### Intelligence

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p4-10 | Proactive alerts: risk, workload, bottlenecks, overdue decisions | In review. Built: fixed-rule alerts (project at risk, overload, bottleneck, approval and decision waiting), visibility per audience, hourly worker, notification, Risks screen. Remains: editable thresholds, AI explanations. Tested by API and web tests; not tried by eye in a browser. ADR 0031. | §4.6 |
| [ ] | p4-11 | Executive AI briefings | In review. Built: manager-only daily and weekly briefings from gathered figures, cited [F1], facts-only fallback, private to writer, Briefings screen. 26 December 2026 (ADR 0031 update): briefings about the company, a team or a project; figures compared with the period before and linked; readable sections with cited links; shared with people or posted to a channel; scheduled by day, hour and time zone, written as the owner (V76). Remains: per-department briefings, AI explanations on alerts. Not tried by eye in a browser. ADR 0031. | §14 |
| [ ] | p4-12 | AI writer and creation studio: drafts, decks, dashboards, trackers | In review. Built: Studio with 11 draft kinds, versions, optional company knowledge (permission-checked), JSON deck/tracker validation, tracker to tasks, private drafts, screen. Remains: save as wiki page, slide/spreadsheet files, sharing drafts. Not tried by eye in a browser. ADR 0031. | §5.3 |
| [ ] | p4-13 | Knowledge maintenance: stale and duplicate detection, review prompts | In review (ADR 0030). Pages not edited or reviewed for their review period (180 days by default, set per page) are listed with a Still right button that restarts the clock; look-alike pages are found by overlapping text; creators get one daily nudge per stale page. Only pages you can open are listed, guests are refused, nothing reaches a model. Screen at Knowledge > Keep it true. Remains: suggesting updates from changed tasks or decisions, finding undocumented recurring processes, recommending links between pages (all need a model and d-06). Not tried by eye in a browser. | §5.1 |

## Phase 5: Enterprise and ecosystem

**Goal:** What larger customers need to buy: identity, governance, self-hosting, finance, CRM and a wider ecosystem.  
**Checkpoint:** A self-hosted install runs from Compose or Helm with a licence key; SSO and SCIM work; retention rules apply to AI memory too.  
**Estimate:** Ongoing (team estimate)  
**Blueprint:** §14 Phase 5, §10, §12

### Governance

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p5-01 | SSO (SAML/OIDC) and SCIM provisioning | In review. Built (ADR 0033): OpenID Connect single sign-on per workspace (PKCE, state, nonce, RS256 signature and claim checks, trusted domains, optional automatic creation, optional 'require it' except owners), SCIM 2.0 users (tokens shown once and stored hashed, create, find, rename, switch off, never the last owner), sign-in button, admin screen. Tested against a stand-in provider only, not Okta, Entra or Google. Remains: SAML, SCIM groups, several providers. Not tried by eye in a browser. | §10.2 |
| [ ] | p5-02 | Custom roles, temporary access, access requests | In review. Built (ADR 0033): custom roles from the workspace's permissions (no giving what you do not hold), temporary role grants that stop counting the moment they expire plus an hourly clean-up, access requests with approve or turn down (not your own, never owner), notifications, audit, Roles and permissions screen. Remains: requests for a single page or project, role templates. Not tried by eye in a browser. | §10.2 |
| [ ] | p5-03 | Retention, export and deletion; data residency | In review. Built (ADR 0033): per-workspace retention (transcripts, chat with its files, notifications, assistant history) applied every six hours or on demand by an owner; audit log stays append-only; owner-only workspace export zip of shared records (private messages and pages, HR reviews and secrets left out); personal data export for everyone; owner-only erasure of a former member's personal traces; Data and privacy screen. Remains: data region is recorded not enforced, workspace deletion, scheduled exports, legal holds. Not tried by eye in a browser. | §10.3 |
| [ ] | p5-04 | Full platform admin: plans, seats, feature flags, usage, health, migrations | In review. Plans, seat limits, licence expiry, four enforced feature switches (studio, sso, meeting_audio, agents), per-workspace usage counts and health, and two-step deletion (30-day grace period since p5-15) and typed confirmation, in the platform console. Tested with PlatformOpsIT and a web test with axe. Not built: per-workspace rollout (one shared schema), billing (p5-06). Not tried by eye in a browser. | §10.6 |
| [ ] | p5-05 | Self-hosted packaging: Compose and Helm, licence keys, upgrade path, per-install AI and OAuth | In review. Signed (Ed25519) install licences with seats and expiry and a 30-day grace (blocks only new people and workspaces, never sign-in), vendor licence tool, Compose self-host override, Helm chart, self-hosting guide with the upgrade path. Licence logic unit-tested; Compose files resolve. NOT installed on a clean server or cluster; Helm chart not linted (no Helm here); no images published; web chat address is baked at build time. Not tried by eye in a browser. | §10.1 |
| [ ] | p5-06 | Billing and subscriptions | In review. Plans and seat prices (placeholders), owner-only subscribe and cancel through a provider adapter, seat limit follows the purchase, signed provider webhooks (HMAC) for invoices and payment status, billing screen under Administration. Built and tested against a stand-in provider, not run against a real one (no provider chosen: new decision d-14). Not built: tax, coupons, usage billing, proration, card portal, dunning. Not tried by eye in a browser. | §13 |

### Business modules

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p5-07 | Finance administration and procurement: vendors, POs, invoices, cost centres | In review. Cost centres, vendors, purchase orders (decided by cost centre owner or finance, never the requester), invoices with order checks, new finance.manage permission, audit and notifications. Screen: Operations > Procurement. Tested with BusinessIT and a web test with axe. Not built at first: multi-currency, attachments, tax, approval limits, accounting export (now built, see below). Not tried by eye in a browser. December 2026 (ADR 0040): vendor, cost-centre, order and invoice screens with detail pages, attachments, spending by department, budget summaries and CSV export. 25 December 2026 (ADR 0023 update): multi-currency with daily ECB rates and finance overrides, tax on orders and invoices, approval limits by amount, and a ledger export are built. 26 December 2026 (ADR 0047): orders, vendor invoices and expenses are made of lines; goods are received line by line and invoice lines are matched against order lines; orders can be edited while waiting and cancelled; invoices are dated, fall due after the vendor's terms and are paid with a method and reference; vendors have full details; orders print as PDFs. Not tried by eye in a browser. | §4.5 |
| [ ] | p5-08 | CRM expansion: leads, opportunities, contracts, onboarding | In review (ADR 0040, ADR 0044). Leads, customers, contacts, history with linked mail, follow-ups that are tasks, a pipeline board, contracts with renewal reminders, onboarding and files, behind crm.manage. December 2026 (ADR 0044, V55): leads, deals without a contract and draft contracts can be removed and customers archived; a lead converts into a new or existing customer with a first deal; lost deals need a reason, deals carry a chance of winning and the pipeline a weighted total; a product list and quotes (lines, discounts, tax, draft, sent, accepted or declined, revise, print or save as PDF; accepting sets the deal's value and can win it at the quote's total); CSV import of leads, customers and contacts with a preview, and CSV export of every list; customers, contacts, deals and leads in search; mail linked to customers through their contacts; Email on a contact opens Compose. Tests written (CrmIT, MailSharedIT, business.test.tsx) but not yet run. Not built: sending quotes by mail from the app, multi-currency, quote expiry reminders, two-way HubSpot or Salesforce sync. 26 December 2026 (ADR 0047): renamed CRM at /operations/crm (old links redirect); invoices to customers (from accepted quotes, contracts or blank; draft, issued, paid, void; overdue reminder); contract, lead and opportunity pages; customers with billing details and invoiced, paid and outstanding; quotes, invoices and contracts as real PDFs. Not tried by eye in a browser. | §4.5 |
| [ ] | p5-09 | Advanced BI: custom and scheduled reports, exports | In review. Saved reports from a fixed catalogue (tasks, requests, expenses, purchase orders, opportunities; one grouping, one measure, date range), permission checked on every run, CSV export with formula escaping, daily/weekly/monthly schedules that notify the owner. Screen: Insights > Reports. Tested with ReportsIT and a web test with axe. Not built: charts, PDF, emailing files, multi-group, dashboards of reports. Not tried by eye in a browser. | §4.6 |

### Ecosystem

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p5-10 | Integration ecosystem: HubSpot, Salesforce, Figma, Zoom, Dropbox, MCP | In review. HubSpot, Salesforce, Figma, Zoom and Dropbox added to the integration framework (sign-in, sealed tokens, account name, health check), plus MCP servers: managers add one, discover its tools, switch on exact tools; agents propose calls through a change-kind tool that a person must approve; results wrapped as data; address safety checks. Built and tested against stand-in servers, NOT run against any real provider or MCP server (needs your OAuth apps). Not built: indexing their content into search, exposing Company Brain as an MCP server, MCP resources and prompts. Not tried by eye in a browser. | §12 |
| [ ] | p5-11 | Custom applications and artifacts | In review. Trackers (typed columns, rows) and calculators (server-evaluated formulas) as validated specs, never code; private/people/workspace sharing, versions with restore, AI drafts that a person must save. Screen: AI > Apps. Tested with AppsIT, FormulaTest and a web test with axe. Not built: workspace data inside apps, charts, column editor in the screen, per-row permissions. Not tried by eye in a browser. | §14 |
| [ ] | p5-12 | Mobile experience (technology decided then) | Blocked: needs decision d-13 (mobile technology). Nothing built; see ADR 0034. | §19.1 |
| [ ] | p5-13 | Desktop and voice companion | Blocked: needs product and privacy decisions (operating systems, voice scope, audio processing, consent). Nothing built; see ADR 0034. | §5.5 |
| [ ] | p5-14 | Email | In review. Data model, credential vault, domain DNS setup and watcher, IMAP sync (IDLE push plus a safety-net poll), formatted mail in a sandboxed frame (cleaned in the browser, outside pictures held back), outbound queue with undo send (SES, Postmark, own SMTP), bounce webhooks, shared inboxes (assign, status, notes, links, collision warning), CRM auto-link, web inbox at /mail and setup at /admin/mail (ADR 0037). Built and tested against stand-ins (GreenMail, HTTP stand-ins), not run against a real mail server or provider. Attachments are virus-scanned (ClamAV, tested against a stand-in) and only clean ones download; managers get a mail health view. Inline pictures, the picture proxy and the health view are built. The web client is complete: compose, reply, reply all, forward, Bcc, formatted text, files, autosaved drafts, star/archive/junk/trash on one or many conversations, unread counts, signatures, keyboard shortcuts, and mail in global search (live, only mailboxes the person can open). AI summary and AI reply drafts are built behind `cb.mail.ai-enabled`, off by default until d-06 is settled. Junk is synced; forwards keep the original's formatting and pictures. Checked in a headless browser on the local stack (desktop, phone, light, dark). Remains: a person's walkthrough, a real mail server and provider (needs accounts), and choosing Brain's real mail domain. | spec | Inline (cid) pictures and a picture proxy for linked pictures are built (ADR 0037); the https path of the proxy was not tried against a real server.
| [x] | p5-15 | Platform admin 1, Safety: own database login, staff team and roles, recovery, staff audit log, fresh codes, second approval, complete deletion, console frame | Done (approved 2026-12-25). (ADR 0041). Tested with PlatformSafetyIT (every role against every endpoint, the database login, deletion, approvals, exports), StaffAccessIT, the chat socket tests and platform-console.test.tsx with axe. Walked through in Chrome on the local stack with two-step off | §10.6 |
| [x] | p5-16 | Platform admin 2, Core console: overview, workspace search and detail, timeline, notes, user lookup, daily usage history, message admins | Done (approved 2026-12-25). (ADR 0041, decisions 10-13). Tested with PlatformConsoleIT: saved figures match a direct count, the list answers under 500 ms with 1,000 workspaces, no console response carries workspace content, notes, a new address with forwarding, owner invite again, sign-in help with notices in both audit logs, messages with a preview. PlatformSafetyIT's role sweep covers every new endpoint. Web: platform-console tests with accessibility checks. Walked through on the local stack with a throwaway workspace (2026-12-25) | §10.6 |
| [x] | p5-17 | Platform admin 3, Commercial: plan catalogue, entitlements, overrides, flags, kill switches, late payment and read-only mode, credits, AI cost | Done (approved 2026-12-25). (ADR 0041, decisions 8 and 14-20). Tested with PlatformCommercialIT: kill switch, override, flag, plan in that order; a switch written to the database reaches a workspace within 10 s; overrides end by themselves; seat limits and 80%/100% warnings; a price change reaches a workspace only when it is moved; credits need a reason; AI cost CSV; every non-GET endpoint refused in read-only mode unless on the short list; failed payment, read-only, suspension, extension and recovery against signed events from a stand-in. AiGatewayIT: plan allowance and model kill switches. EntitlementsTest: percentage rollout. PlatformSafetyIT's role sweep covers every new endpoint. Web: platform-console and billing tests with accessibility checks. Not tried against a real payment provider (d-14). Walked through on the local stack with a throwaway workspace (2026-12-25) | §10.6 |
| [x] | p5-18 | Platform admin 4, Operations: failed-event retry, health, incidents, banners, AI and sending pauses, abuse reports, accepted terms, settings | Done (approved 2026-12-25). (ADR 0041, decisions 21-29). Tested with PlatformOperationsIT: one workspace's AI and mail pause within 10 s while another keeps working; held mail is kept; the automatic mail pause only past 100 messages and its thresholds; a retried failed event is delivered; a stopped job raises one alert an hour; health lists services and jobs; banners reach only their audience; incidents tell affected workspaces; abuse reports are rate limited; closed sign-up and reserved addresses; trial end, extension and plan change; new terms ask owners again. PlatformSafetyIT: the role sweep covers every new endpoint, and the app login can't call the console's functions. PlatformCommercialIT: new changes refused in read-only mode. Web: platform-console and platform-notices tests with accessibility checks. Walked through on the local stack with a throwaway workspace (2026-12-25): staff-made workspace on a 14-day trial, a banner for it alone, the owner accepting the draft terms, an AI pause and resume, an ended trial's read-only notice and its lifting by an extension, a public abuse report closed by staff, an incident marking and then resolving the workspace, and sign-up opened again; the walk-through found and fixed three console endpoints that answered an empty 200 instead of 204 | §10.6 |
| [x] | p5-19 | Platform admin 5, Support access: grants, read-only sessions, permission check | Done (approved 2026-12-25). (ADR 0041, decisions 29-35). Tested with SupportAccessIT: without a grant every workspace endpoint refuses staff, search and AI included, and a request alone opens nothing; during a session a sweep of every endpoint refuses each one off the list and every change; private projects and pages and drafts stay hidden; settings show no secrets; revoking, leaving and running out each end the session on its next request, and admins are emailed at start and end; a link opens only its own workspace, once; reads are in the workspace's log, the staff log and the session's list; no membership is created; the permission check answers yes or no with the rule and is refused without a grant. PlatformSafetyIT: the role sweep covers the new console endpoints and the app login can't call the console's support functions. TenantIsolationIT and ReleaseGatesIT cover the new tables. Web: platform-console and support-access tests with accessibility checks. Walked through on the local stack with a throwaway workspace (2026-12-25): support asked, the owner was emailed and approved work and settings for 24 hours, a session started from the console with a fresh code, the permission check answered yes with its sharing rule, the read-only frame showed its banner and areas, the shared project was listed but not the private one, a change, search and chat were refused, leaving ended the session at once (401), the owner saw the pages opened and revoked access, admins were emailed at start and end, every step is in both audit logs, and no membership was made. A second walk-through (projects and wiki for 4 hours, then a revoke) also checked that the private project, the draft, roles and chat stay closed, and found that an ended session sent staff to the workspace's sign-in page; it now shows the ended page, and the frame checks the session every 30 seconds | §10.6 |
| [ ] | p5-20 | Platform admin 6, Extensions: custom domains, status page, revenue, self-hosted tools, break-glass, read-write support | In review (ADR 0043): revenue, licences and installs with check-in, releases, custom domains up to DNS verification, and the console on a self-hosted install. Tested with a stand-in vendor and DNS. Walked through on the local stack on 2026-12-25 (revenue, installs, a domain added, checked against real DNS and removed, check-in refused without a known token). Still waiting: certificates and routing for domains (hosting), status page (stage 4), break-glass and read-write support (stage 5) | §10.6 |

## Phase 6: Launch readiness

**Goal:** Prove the full product is safe to release, with design partners already using it.  
**Checkpoint:** Every release gate passes and the launch criteria are met.  
**Estimate:** Runs alongside Phase 5; gates the release  
**Blueprint:** §15, §16, §17

### Release gates (§15.2)

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p6-01 | Tenant isolation | In review. ReleaseGatesIT checks, from the database catalogue, that every tenant table has the isolation policy, the API role cannot bypass it and every link between tenant tables carries tenant_id; TenantIsolationIT as before. Open: rerun on a production-like copy. Not tried by eye in a browser. | §15.2 |
| [ ] | p6-02 | Authentication and authorisation | In review. ReleaseGatesIT sweeps all 432 API operations: a stranger gets 401/403 except listed public routes, unsigned webhooks and SCIM get 4xx, workspace owners are refused on platform routes. Open: SAML not built; independent penetration test. Not tried by eye in a browser. | §15.2 |
| [ ] | p6-03 | Permission enforcement across APIs, jobs, search and AI | In review. Guest sweep (no server errors, closed to admin and money routes), private-page walk across lists, search and by id, plus each module's own viewer/editor/outsider tests. Open: no endpoint-by-permission table, so over-broad access for a role is not machine-checked; manual review wanted. | §15.2 |
| [ ] | p6-04 | Data integrity and migrations | In review. ReleaseGatesIT: no failed migration, no unvalidated constraint, tenant-safe foreign keys; all 38 migrations run from empty in every run. Open: rehearse upgrading a populated older database. | §15.2 |
| [ ] | p6-05 | Audit coverage for sensitive operations | In review. AuditCoverageIT proves role changes, offboarding, leave, budgets, expenses, assets, service requests and exports write audit rows with an actor; this pass added audit for money, leave, offboarding and service-desk decisions, which had none. Open: no screen shows the audit log. | §15.2 |
| [ ] | p6-06 | Backup and restoration | In review. infra/tools/backup-restore-check.sh dumps the running database, restores to a scratch database and compares tables, row counts, row-level security and migrations: passed on the demo database. Open: MinIO files not covered; scheduled off-machine encrypted backups are the operator's job (docs/operations.md). | §15.2 |
| [ ] | p6-07 | Critical user journeys (end-to-end tests) | In review. JourneysIT runs the isolation, private-page, leaver and platform walks from the journeys spec. Open: no browser end-to-end tests (needs Playwright, your decision); dropped-connection walk is covered only by web unit tests. | §15.2 |
| [ ] | p6-08 | Integration failure handling | In review. Provider failures move connections to degraded then error and heal; tokens never leak into errors; unsigned events refused; every outbound call has a timeout (IntegrationsIT, McpIT, EcosystemAdaptersIT, BillingIT). Stand-ins only; real providers will need fixes at first contact. | §15.2 |
| [ ] | p6-09 | AI tool permission enforcement | In review. AiToolGatesIT runs every registered tool with nobody signed in (must refuse) and forbids data-changing tools in skills; plus OrchestratorIT, ContextEngineIT, AgentsIT. Open: real-model injection resistance is only measured by the evaluation suite on demo data (d-06). | §15.2 |
| [ ] | p6-10 | Agent approval and execution controls | In review. AgentsIT covers level-1 agents never offered change tools, proposals waiting for a person, approval never reaching further than the approver, delegation limits, limits and pausing, workspace isolation. No gaps known beyond real-model testing. | §15.2 |

### Readiness

| | ID | Item | Status | Ref |
| --- | --- | --- | --- | --- |
| [ ] | p6-11 | Performance and load tests against p95 < 500 ms | In review. infra/tools/load-test.mjs: 20 parallel users, 9 read endpoints, 2,365 requests, 0 errors, worst p95 238 ms against a 500 ms target. Open: demo data is tiny; needs a run on realistic volume and on write-heavy and AI-heavy mixes. | §10.5 |
| [ ] | p6-12 | Security review and penetration test | In review. Own review in docs/security-review.md (not a penetration test); added browser security headers, X-Powered-By removed. Open: independent penetration test, full script-src CSP, general rate limiting, Java dependency scan, HSTS and TLS at the proxy. | §10.3 |
| [ ] | p6-13 | WCAG 2.2 AA accessibility audit | In review. Every screen has an automated axe check (the projects list was the last gap). Open: a manual audit with keyboard only, 200% zoom, a screen reader and contrast in both themes; axe finds only part of the problems. | §10.5 |
| [ ] | p6-14 | Observability, incident response and service-level objectives | In review. Request id in every log line and response header, slow-request log, metrics for platform operators only, docs/operations.md with signals, proposed SLOs, incident steps, release and rollback. Open: metrics pipeline and alerting (needs a library and a monitoring service); real SLOs are d-14. | §10.3 |
| [ ] | p6-15 | Design partners onboarded and using it | Not started. Needs you: choose design partners (d-09), onboard and listen. Nothing to build. | §19.3 |
| [ ] | p6-16 | Production deployment and CI/CD release pipeline | In review. Jenkinsfile (types, web, design system, whole API suite, chat tests, dependency audit, images, smoke test with load and restore check, manual deploy approval) and docs/operations.md. Never run on a real Jenkins; Helm chart never installed; no staging or production environment exists. | §20 |

## Decisions tracker

Open decisions from blueprint §19.3 and §19.2, with the phase that needs each one.

| | ID | Decision | Needed by | Note | Status |
| --- | --- | --- | --- | --- | --- |
| [ ] | d-01 | Launch criteria for the full release | Phase 1: Platform foundation | Defines what 'full product' means at release; Phase 5 items like mobile and desktop are 'later' in the blueprint | Open |
| [ ] | d-02 | Authentication provider and enterprise identity strategy | Phase 1: Platform foundation | Needed before p1-08 | Open |
| [ ] | d-03 | Detailed permission model, including agent permissions | Phase 1: Platform foundation | Needed before p1-10; tracked as p1-03 | Open |
| [ ] | d-04 | Repository and monorepo tooling for Java and Elixir | Phase 1: Platform foundation | pnpm already chosen for the web side in Phase 0 | Open |
| [ ] | d-06 | Verify Anthropic's data-processing and retention terms | Phase 1: Platform foundation | Provider decided: Claude first, any API model pluggable (ADR 0010). Needed before customer data reaches the assistant, p1-21 | Open |
| [ ] | d-17 | Embeddings provider for meaning-based search | Phase 1: Platform foundation | Decided: Voyage AI hosted, plus a self-hosted option (ADR 0014). Still to do: supply a Voyage key, and read their data terms with d-06 before real customer data goes through | Open |
| [ ] | d-07 | Data retention and residency policies | Phase 1: Platform foundation | Built in Phase 5, but shapes the schema from Phase 1 | Open |
| [ ] | d-08 | Exact integration priorities | Phase 2: Work management | Calendar sync in Phase 2, core integrations in Phase 3 | Open |
| [ ] | d-09 | Design-partner profile: the first companies to use it | Phase 2: Work management | Early partners can test work management | Open |
| [ ] | d-16 | Navigation design: rail and panel, or classic sidebar | Phase 2: Work management | Both are built; decided by the test in p2-14 | Open |
| [ ] | d-10 | Elixir as realtime gateway for the whole product, not chat only (recommended) | Phase 3: Collaboration and operations | §19.2; decide before p3-01 | Open |
| [ ] | d-11 | Agent governance and approval matrix | Phase 4: Intelligence and AI workforce | Decided: read and draft only; every change waits for a person (ADR 0029) | Decided |
| [ ] | d-12 | AI usage and pricing model | Phase 4: Intelligence and AI workforce | Decided: workspace budget, warn only unless a manager turns on the hard stop; no per-agent limits for now (ADR 0027) | Decided |
| [ ] | d-13 | Mobile and desktop release priorities | Phase 5: Enterprise and ecosystem |  | Open |
| [ ] | d-14 | Product analytics and operational service-level objectives | Phase 6: Launch readiness |  | Open |
| [ ] | d-15 | Final brand identity and visual direction | Phase 6: Launch readiness | Beyond the design system and typeface | Open |
| [ ] | d-18 | What happens when a workspace does not pay | Phase 5: Enterprise and ecosystem | Decided: 7 days of reminders, 14 days read-only, then suspended; export always available; self-hosted licences never lock people out (ADR 0041) | Decided |

## Risks to watch

| Risk | Mitigation |
| --- | --- |
| Full product in one release, built mostly solo | The blueprint's estimates assume a team. Without launch criteria (d-01) the end date is open. Set them in Phase 1 and review at every checkpoint. |
| Permissions leak through AI or search | Permission checks before retrieval and tool calls; isolation tests from the first slice (p1-14), release gates p6-03 and p6-09. |
| Modules drift apart | One domain model (p1-02), shared entities and the event outbox; acceptance criteria for every module (p1-01). |
| AI costs grow unseen | Metering in the gateway from Phase 1 (p1-20), budgets and alerts in Phase 4 (p4-09). |
| Scope creep inside phases | Each phase ends at a checkpoint where everything built so far runs end to end; anything new waits for the next plan. |

## Estimates

Indicative ranges from blueprint §14.1. They assume a team; a mostly solo build will take considerably longer. They are not delivery commitments.

| Workstream | Indicative duration |
| --- | --- |
| Product specification and architecture | 3–4 weeks |
| Core platform foundation | 6–10 weeks |
| Work management | 6–8 weeks |
| Collaboration and operations | 6–10 weeks |
| AI expansion and agents | 6–10 weeks |
| Enterprise hardening | Ongoing |

## How to work through it

1. Each phase starts with a short plan for approval, as Step 0 did.
2. Settle the decisions a phase needs before its build starts.
3. Build in vertical slices; tenant isolation and permissions are tested from the first one.
4. A phase closes only when its checkpoint runs end to end.
5. Update item status here and in the live tracker as work moves.
