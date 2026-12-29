# ClickUp comparison: what to add, and when

Company Brain already covers most of ClickUp's core. The gaps are in personal productivity, chat extras, AI flexibility, and a few large products such as whiteboards, calls and mobile apps.

**Recommended order:** Batch 1 together with working Google, Microsoft and Slack connections, then Batch 2, Batch 3 and the larger products.

Based on 89 ClickUp screenshots compared with our code, database, API and plan, December 2026. Nothing was run or tested. Claims about ClickUp cover only what the screenshots show.

## Decisions needed

| Decision | Recommendation |
|---|---|
| Start with Batch 1? | Yes. Begin with task trash, assigned comments, and the timer with timesheets. Then build task import. |
| Rail or classic sidebar? (d-16) | The rail; it suits a product this broad. The new finish is on the rail only, and the classic sidebar still works. The plan says a user test decides this (p2-14). |
| Let people call the AI inside chat? | Only when someone mentions it, and only for that thread. Today chat is deliberately kept out of what the AI reads. |
| Are Anthropic's data terms acceptable? (d-06) | Settle this first. It blocks using AI on real customer data. |
| What are the mobile and desktop priorities? (d-13) | Decide before any app work starts. |

## Before adding much

- **Most of the plan is still “In review”.** New features compete with finishing and checking what is already built.
- **Our integrations have never run against real providers.** Working connections are ClickUp's biggest visible lead. Get Google, Microsoft and Slack working alongside Batch 1.

## Add now

These build on what we already have. S, M and L are relative sizes, not time estimates.

### Batch 1: what people miss daily, or what stops a team switching

| Feature | What we have today | Size |
|---|---|---|
| Import tasks from CSV, then Jira, Trello, Asana and Monday | Wiki import, plus CSV for CRM and assets | M–L |
| Live timer and weekly timesheet with approval | Typed-in time entries only | M |
| Trash for tasks | Wiki trash only; deleting a task is permanent | S |
| Assign and resolve comments | Plain task comments | S |
| Personal reminders and a notepad | Reminders on wiki dates and events only | S–M |
| Custom status, do not disturb and quiet hours | Online presence and channel mute | S–M |
| Browser push and notification presets | In-app and email switches per type | M |

### Batch 2: work and chat

| Feature | What we have today | Size |
|---|---|---|
| Turn a chat message into a task | Possible from email, not from chat | S |
| Scheduled messages and titled posts | Instant messages only | S–M |
| Channel bookmarks and a task tab | Pins and shared files | M |
| Workspace-wide custom fields and more field types | Set per project: text, number, date, select | M |
| Task templates, a tag manager and custom task types | Project templates, free-text labels, four fixed types | M |
| Several assignees per task | One assignee. The change touches filters, workload and reports | L |
| Public forms that create tasks, with conditional questions | Forms need sign-in and create requests | M |
| More automation triggers, and webhooks that post to a channel | Task created or status changed, new request, webhook, schedule | M |
| Team page with stand-up, priorities per person and workload | People, projects and lead | M |

### Batch 3: AI and setup

| Feature | What we have today | Size |
|---|---|---|
| AI skills that users write themselves | Built-in skills only | M |
| Model choice, with more providers | Anthropic only; the code is ready for others | M |
| Save or share Studio drafts as wiki pages | Drafts stay in Studio | S |
| Voice dictation | Whisper transcribes uploaded meeting recordings | M |
| Directory of ready-made MCP connections | Servers are added by hand | S–M |
| Google and Microsoft sign-up | Single sign-on, set up per workspace | S–M |
| Favourites everywhere, a custom sidebar and accent colours | Wiki favourites, two layouts, light and dark themes | M |

## Add later

Large, or blocked by something else. In suggested order:

1. **Custom dashboards.** Drag-and-drop cards, templates and sharing. Our dashboards have fixed tabs.
2. **Public API keys and our own MCP server.** Lets other tools use Company Brain.
3. **Search across Drive, Gmail, Slack and SharePoint.** Needs real provider connections, and must respect each person's permissions.
4. **Mobile and desktop apps.** Waiting on decision d-13.
5. **AI notetaker that joins calls.** Today we only transcribe uploaded recordings.
6. **Web research in AI, then AI-made web pages and slides.** The assistant answers from company sources only; Studio drafts text.
7. **Whiteboards.** We have nothing like this today.
8. **Voice and video calls, then screen recordings.** Until then, events can carry a Zoom or Meet link.
9. **Full spreadsheets and offline use.** We have trackers and wiki tables; offline work has not started.

## Skip

- **GIFs, custom emoji, a Labs programme, upgrade banners and AI credit locks.** They add little for our users.
- **Agents that act without approval.** This would break our rule that every change waits for a person.

## The menu

**Steps 1 to 5 were built on 29 December 2026.** The table compares ClickUp with the menu as it was before.

Our structure already matches ClickUp's: an icon rail with a panel beside it. The difference is in the finish and in what the panel holds.

|  | ClickUp | Ours before |
|---|---|---|
| Layers | The panel is a rounded surface, slightly lighter than the frame | Rail, panel and page share one flat colour, split by thin lines |
| Icons and words | Icons are quieter, so you read the labels first | Same colour and strength, so they compete |
| Selected item | Soft background; the icon stays in outline | The icon turns solid and the text gets heavier, so the row seems to jump |
| Rail labels | Bold and light-coloured | Very small and grey |
| Panel content | Your own channels, messages and spaces, each with an “add” row | Overview shows Home, Inbox and My tasks, then empty space |

### Changes to make

On the rail layout only:

1. Give the frame, panel and page their own tones in light and dark, and drop most divider lines.
2. Make icons softer than labels, and keep them in outline when selected.
3. Make the rail names smaller, like ClickUp's, and keep their colours. Knowledge gets a document icon.
4. Fill the Overview panel with your projects, channels, direct messages and recent AI chats. Each section collapses and has its own “add” row.
5. Stop reusing icons. Operations, Workflows and Org chart share one; so do Meetings and Teams, and Drafts and Studio.
6. Afterwards, let people pin, hide and reorder items.

### What not to copy

- **The crowded rail.** Theirs has 14 items, “Whiteboards” is cut off, and Labs, Install and Upgrade take up space. Ours has 12, all real work areas.
- **Their look.** Keep our warm light theme, sharp icons and own colours, so the product is clearly ours.

## What we already have

| Area | Built |
|---|---|
| Work | Tasks, subtasks, dependencies, recurring work, sprints, backlog, releases, epics, goals, portfolios, risks, workload, and list, board, table, timeline, calendar and gallery views |
| Knowledge | Wiki with live editing, versions, comments, suggestions, import and export; decisions register |
| Communication | Channels, direct messages, threads, reactions, pins, saved messages, announcements; full email with shared inboxes |
| Calendar | Day to month views, find-a-time, rooms, meeting notes and summaries, automatic focus time |
| AI | Answers with sources, memory, agents with approvals, briefings, Studio, small apps, usage budgets |
| Operations | Requests with response targets, workflow builder, approvals, CRM, quotes, invoices, procurement, finance, assets, leave |
| Administration | Custom roles, single sign-on, SCIM, audit log, data retention, two-step sign-in, billing |

The screenshots show no built-in ClickUp version of these: CRM with quotes and invoices, finance, procurement, HR, shared mailboxes, a decisions register and self-hosting.
