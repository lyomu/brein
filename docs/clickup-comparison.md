# ClickUp comparison: what to add, and when

Company Brain already covers most of ClickUp's core. The gaps are in personal productivity, chat extras, AI actions, controls and choice, and a few large products such as whiteboards, calls and mobile apps.

**Recommended order:** Batch 1 together with working Google, Microsoft and Slack connections, then Batch 2, Batch 3 and the larger products. AI permissions by role come before AI actions across the app, and can move ahead of Batch 2 if larger companies are the target.

Based on 121 ClickUp screenshots compared with our code, database, API and plan, December 2026. Only the menu changes were run and looked at; the rest comes from reading the code. Claims about ClickUp cover only what the screenshots show.

## Decisions needed

| Decision | Recommendation |
|---|---|
| Start with Batch 1? | Yes. Begin with task trash, assigned comments, and the timer with timesheets. Then build task import. |
| Rail or classic sidebar? (d-16) | The rail; it suits a product this broad. The new finish is on the rail only, and the classic sidebar still works. The plan says a user test decides this (p2-14). |
| Let people call the AI inside chat? | Only when someone mentions it, and only for that thread. Today chat is deliberately kept out of what the AI reads. |
| Are Anthropic's data terms acceptable? (d-06) | Settle this first. It blocks using AI on real customer data. |
| What are the mobile and desktop priorities? (d-13) | Decide before any app work starts. |

**Decided on 29 December 2026:**

- **AI spending (d-12):** AI spending can be limited per person and per agent, as well as for the whole workspace. Personal limits stop AI, managers see their own team's spending, and one setting covers all guests. The design is under AI controls, and nothing is built yet.
- **Who approves AI actions (d-11):** The person who asked approves first, then the owner of the client, project, page or budget if that's someone else. Every change still waits for a person. The design is under AI actions, and nothing is built yet.
- **Company addresses (d-20):** Every company uses one address, such as app.companybrain.app/w/acme, with no subdomain per company and no custom domains. The path names the company, and the server checks membership on every request. Not built yet. It should be done before the first customer, because it changes sign-in and every saved link.

## Tracker

One line for every change in this document. Last updated 29 December 2026. When work starts or finishes, change the status here first. There are 58 changes.

| Status | Changes | Meaning |
|---|---|---|
| Built | 20 | In the app, on the branch site/landing. Not pushed or released. |
| Ready, not in the app | 0 | Built and tested, but kept on its own branch until you want it. |
| In progress | 2 | Being built now. |
| Agreed, not started | 2 | You asked for it or decided it. Work hasn't begun. |
| Proposed | 25 | I recommend it. You haven't agreed to it yet. |
| Later | 9 | Large, or blocked by something else. |

### Tracker: Shared address

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| SA-1 | One shared address for every company, replacing subdomains (d-20) | L | Built | All six steps built on 29 December 2026: the API, sign-in, the web app, links and callbacks, live chat and support sessions, and removing subdomains. Goes live after SA-3 |
| SA-2 | Remove the custom domains tool | S | Built | Removed on 29 December 2026 with SA-1's last step; migration V85 drops its empty table |
| SA-3 | Block injected scripts, and make risky uploads download | M | Agreed, not started | Needed before SA-1 goes live |

### Tracker: Before adding much

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| PR-1 | Google, Microsoft and Slack connections working against the real services | L | Proposed | Accounts and app registrations with each provider |
| PR-2 | Finish and check the plan items still “In review” | L | Proposed | Your review of each item |

### Tracker: Batch 1: what people miss daily, or what stops a team switching

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| B1-1 | Import tasks from CSV, then Jira, Trello, Asana and Monday | M–L | Proposed | Start with CSV; the other tools follow |
| B1-2 | Live timer and weekly timesheet with approval | M | Proposed | – |
| B1-3 | Trash for tasks | S | Built | Built 2026-12-29; not yet tested. Kept 30 days, then removed with its files |
| B1-4 | Assign and resolve comments | S | Built | Built 2026-12-29 (migration V89); not yet tested. Anyone who can comment assigns; the person, the author or a project owner resolves. Open ones wait in the Inbox |
| B1-5 | Personal reminders and a notepad | S–M | Proposed | – |
| B1-6 | Custom status, do not disturb and quiet hours | S–M | Proposed | Build before browser push |
| B1-7 | Browser push and notification presets | M | Proposed | Custom status and quiet hours (B1-6) |

### Tracker: Batch 2: work and chat

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| B2-1 | Turn a chat message into a task | S | Proposed | – |
| B2-2 | Scheduled messages and titled posts | S–M | Proposed | – |
| B2-3 | Channel bookmarks and a task tab | M | Proposed | – |
| B2-4 | Workspace-wide custom fields and more field types | M | Proposed | – |
| B2-5 | Task templates, a tag manager and custom task types | M | Proposed | – |
| B2-6 | Several assignees per task | L | Proposed | Your choice: several assignees, or one owner plus helpers |
| B2-7 | Public forms that create tasks, with conditional questions | M | Proposed | Protection from spam and harmful files |
| B2-8 | More automation triggers, and webhooks that post to a channel | M | Proposed | – |
| B2-9 | Team page with stand-up, priorities per person and workload | M | Proposed | The timer (B1-2) would make workload more reliable |

### Tracker: Batch 3: AI and setup

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| B3-1 | AI skills that users write themselves | M | Proposed | AI permissions by role (AC-1) |
| B3-2 | More AI providers and a choice of model | M | Proposed | A check of each provider's data terms, like d-06 |
| B3-3 | Save or share Studio drafts as wiki pages | S | Proposed | – |
| B3-4 | Voice dictation | M | Proposed | – |
| B3-5 | Directory of ready-made MCP connections | S–M | Proposed | A trust check of each listed server |
| B3-6 | Google and Microsoft login | M | Built | Built on 29 December 2026 (ADR 0053) against a stand-in provider only. It hasn't run against the real Google or Microsoft, whose apps are still to be registered; the buttons stay hidden until they are. Not yet tested |
| B3-7 | Customise the navigation | M | Built | First stage built 2026-12-29 (migration V90): show, hide and reorder, More, reset, saved to the account per company. Not yet tested. Home links, panel sections, icons only, theme pictures and accent colours wait for a go-ahead |
| B3-8 | Favourites everywhere | S | Proposed | Pairs well with B3-7 |

### Tracker: Help centre

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| HC-1 | A help centre with step-by-step guides | L | In progress | Started 2026-12-29: pages, search and the first guide (Connect a mailbox) built, not yet tested. The other guides wait for approval. A real support address before it goes live |
| HC-2 | Screenshots that stay up to date | M | In progress | Started 2026-12-29: the screenshot script is written; its pictures wait for the local API to be rebuilt from this branch |
| HC-3 | Help where you need it | S–M | Agreed, not started | The first guides (HC-1) |

### Tracker: AI actions across the app

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| AA-1 | Ask the AI to do things, not only answer | L | Built | Built on 29 December 2026 in four parts: chat messages, email drafts and sends, events; contacts, customer history, draft quotes, Knowledge pages and decisions; client documents from each company's own templates, with draft contracts, response targets and a reply-due clock on client mail (ADR 0055, migration V92); service requests, leave, expense claims, purchase orders and draft customer invoices. A send outside the company is its own card with a confirmation, outside addresses and amounts must come from the person, and the existing approvals still decide requests, leave and money. Not yet tested. Real customer data waits on decision d-06 |
| AA-2 | Approval cards that show the whole change | M | Built | Built on 29 December 2026 (ADR 0054, migration V91) with the two existing actions: a card in the assistant and on its own page, the asker then the owner, edit, run once, Undo. Waiting proposals were moved over. Not yet tested |
| AA-3 | Ask AI from any page | M | Built | Built on 29 December 2026: an Ask AI panel in the top bar that knows which record is open (projects, tasks, customers, contracts, quotes and Knowledge pages) and offers only what this person could do there. The server checks the record again, and a record they can't open reads as not found. Hidden without the AI ability or with actions switched off. Not yet tested |

### Tracker: AI controls

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| AC-1 | AI permissions by role | M | Built | Built on 29 December 2026 (migration V87). Existing roles keep today's access; only built-in roles' AI abilities can change, never Owner's. Not yet tested |
| AC-2 | AI spending limits per person and per agent | M | Built | Built on 29 December 2026 with AC-1 and AC-3: limits per person and agent, one 80% warning a month, Team AI usage for managers. Not yet tested |
| AC-3 | Switches for single AI features | S | Built | Built on 29 December 2026: 13 switches and the guest switch; the four d-06 features stay off on the server. Not yet tested |
| AC-4 | A models page | M | Proposed | A second AI provider (B3-2) and AC-1 |
| AC-5 | Agent comparison table | S | Proposed | – |
| AC-6 | Create an agent from a description | M | Proposed | AI permissions by role (AC-1) |
| AC-7 | Mailbox username field | S | Built | Built on 29 December 2026. The form also sent the server settings in a shape the API refused, so no mailbox could be connected from it; fixed with this. Not yet tested |

### Tracker: Interface

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| UI-1 | Rail names smaller, in the same colours | S | Built | – |
| UI-2 | New icons, including a document icon for Knowledge | S | Built | – |
| UI-3 | Separate surfaces for the menu, panel and page | S | Built | – |
| UI-4 | Calmer selected items | S | Built | – |
| UI-5 | Overview panel with projects, channels, messages and AI chats | M | Built | – |
| UI-6 | Administration at the foot of the rail, and one notification bell | S | Built | – |
| UI-7 | Clearer choices in the new task form | S | Built | – |

### Tracker: Later

| ID | Change | Size | Status | Notes |
|---|---|---|---|---|
| LT-1 | Custom dashboards | – | Later | First of the later group |
| LT-2 | Public API keys and our own MCP server | – | Later | AI permissions by role (AC-1) |
| LT-3 | Search across Drive, Gmail, Slack and SharePoint | – | Later | Connections tested against the real services (PR-1) |
| LT-4 | Mobile and desktop apps | – | Later | Decision d-13 |
| LT-5 | AI notetaker that joins calls | – | Later | A consent rule that covers guests |
| LT-6 | Web research in AI, then AI-made web pages and slides | – | Later | A switch for it (AC-3) |
| LT-7 | Whiteboards | – | Later | Embedding an existing tool is cheaper |
| LT-8 | Voice and video calls, then screen recordings | – | Later | Zoom and Meet links cover this for now |
| LT-9 | Full spreadsheets and offline use | – | Later | Serves fewer people than the items above |

### Tracker: decisions

| Decision | Subject | Status |
|---|---|---|
| d-20 | Company addresses | Decided: one shared address |
| d-12 | AI spending limits | Decided: per person and per agent; personal limits stop AI |
| d-11 | Who approves AI actions | Decided: the person who asked, then the record's owner |
| d-06 | Anthropic's data terms | Open. Blocks AI on real customer data |
| d-13 | Mobile and desktop priorities | Open. Blocks LT-4 |
| d-16 | Rail or classic sidebar | Open. The new menu finish is on the rail only |
| No number | Start with Batch 1 | Open. Affects B1-1 to B1-7 |
| No number | AI inside chat, only when mentioned | Open. Not in the list above until you agree |

## Before adding much

- **Most of the plan is still “In review”.** New features compete with finishing and checking what is already built.
- **Our integrations have never run against real providers.** Working connections are ClickUp's biggest visible lead. Get Google, Microsoft and Slack working alongside Batch 1.

## Add now

These build on what we already have. S, M and L are relative sizes, not time estimates.

### Batch 1: what people miss daily, or what stops a team switching

#### Import tasks from CSV, then Jira, Trello, Asana and Monday

**Size:** M–L

- **What it does:** A team brings its existing projects and tasks with it instead of retyping them. The importer reads the old tool's file, shows which column becomes which field, and previews the result before saving.
- **Today:** The wiki imports Markdown, HTML, Word, CSV, Notion and Confluence. CRM contacts and assets import from CSV. Tasks have no import.
- **What we'd build:** A CSV importer first: column matching, a preview, matching people by email, a list of rows that failed, and one-step undo of a whole import. Then ready-made mappings for exports from Jira, Trello, Asana and Monday.
- **Why, and what to watch:** A team with hundreds of open tasks won't switch without this. Comments, attachments and history are harder to carry over, so the screen must say what is left behind.

#### Live timer and weekly timesheet with approval

**Size:** M

- **What it does:** Someone presses Start on a task and Stop when done. A weekly grid shows hours by task and day, gaps can be filled in by hand, and a manager approves the week.
- **Today:** People type minutes into a task by hand. Tasks also hold estimates. There is no timer, weekly grid or approval.
- **What we'd build:** One running timer per person, visible from every page, that saves into the time entries we already have. A weekly timesheet page, a submit step, and approval through the existing approvals screen. Approved weeks are locked.
- **Why, and what to watch:** Agencies and consultancies bill from this. It would also make workload and project cost figures more reliable.

#### Trash for tasks

**Size:** S

- **What it does:** A deleted task goes to a trash list and can be restored for a set time, with its comments, files and subtasks.
- **Today:** Deleting a task is permanent. Only wiki pages have a trash.
- **What we'd build:** Mark tasks as deleted instead of removing them, hide them from lists, search and reports, and add a trash page with restore. A scheduled job clears old items under the workspace's retention rules.
- **Why, and what to watch:** It protects people from an ordinary mistake. Every task list and report must leave out deleted tasks, so that needs careful testing.

#### Assign and resolve comments

**Size:** S

- **What it does:** A comment can be given to a person as a small to-do. It stays open until someone marks it resolved, and each person sees all the comments waiting for them.
- **Today:** Task comments are plain text with mentions. They have no assignee and no resolved state.
- **What we'd build:** An assignee and a resolved state on task comments, a filter for open ones, an inbox notification, and a list of comments assigned to me.
- **Why, and what to watch:** Requests made in comments often get lost. This keeps them visible without making a new task for each one.

#### Personal reminders and a notepad

**Size:** S–M

- **What it does:** “Remind me about this on Thursday” from any task, message or page, plus a private scratch space for quick notes that can become a task or wiki page.
- **Today:** Reminders exist only for dates in wiki pages and for calendar events. There is no private notepad.
- **What we'd build:** A reminder with a time, an optional link to the item and a snooze, delivered through our notifications. A private notepad that opens from anywhere and can turn a line into a task.
- **Why, and what to watch:** Small, but used every day. It keeps personal notes in the product instead of another app.

#### Custom status, do not disturb and quiet hours

**Size:** S–M

- **What it does:** People show a short status such as “In a meeting” or “On leave until Monday”, pause notifications for a while, and set the hours when they don't want to be disturbed.
- **Today:** We show whether someone is online, away, busy or offline, and a person can mute a channel. Nothing else.
- **What we'd build:** A status with text, an emoji and an end time, shown beside names. A pause button, and quiet hours in the person's own time zone. Held notifications arrive together afterwards.
- **Why, and what to watch:** Needed before browser push, or push becomes a nuisance. Status could later follow the calendar and approved leave.

#### Browser push and notification presets

**Size:** M

- **What it does:** Important notifications reach people when the app isn't in front of them. Simple presets such as “Everything”, “Only what's for me” and “Quiet” replace a long list of switches.
- **Today:** Each notification type has an in-app and an email switch. Nothing reaches a closed tab.
- **What we'd build:** Browser push with permission asked at a sensible moment, a push column beside in-app and email, three or four presets, and a test button.
- **Why, and what to watch:** Chat depends on it. Notification text can show on a lock screen, so sensitive details should be left out.

### Batch 2: work and chat

#### Turn a chat message into a task

**Size:** S

- **What it does:** From a message's menu, create a task with the text filled in and a link back to the conversation. The message then shows the task it became.
- **Today:** We can do this from an email, but not from chat.
- **What we'd build:** A “Make a task” action that opens the normal new-task form, filled in, and a two-way link between message and task.
- **Why, and what to watch:** Much work is agreed in chat. A private conversation must not leak to people who can see only the task.

#### Scheduled messages and titled posts

**Size:** S–M

- **What it does:** Write a message now and have it sent at 9:00 tomorrow. A post is a longer message with a title, for news people should find again.
- **Today:** Messages are sent at once. Announcement channels exist, but messages there have no title.
- **What we'd build:** A send-later choice with a list of waiting messages to edit or cancel, and a post type with a title and its own list in the channel.
- **Why, and what to watch:** Useful for teams across time zones. Permission must be checked again at the moment of sending.

#### Channel bookmarks and a task tab

**Size:** M

- **What it does:** Each channel keeps its important links along the top, and a tab shows the tasks of the project it belongs to.
- **Today:** Channels have pinned messages and a list of shared files and links.
- **What we'd build:** A bookmarks row for links, pages and projects, an optional link from a channel to a project, and a tab that reuses our task list.
- **Why, and what to watch:** It ties conversation to work. People see only the tasks they may open.

#### Workspace-wide custom fields and more field types

**Size:** M

- **What it does:** An admin defines a field once, such as “Customer” or “Cost centre”, and uses it in many projects. Reports can then compare projects on that field.
- **Today:** Custom fields are set up separately in each project, with four types: text, number, date and select.
- **What we'd build:** A field manager for the workspace, and new types: multiple choice, person, checkbox, link, money and a link to a customer record.
- **Why, and what to watch:** Fields with the same name but different meanings can't be reported on together. Existing project fields need a safe way to move over.

#### Task templates, a tag manager and custom task types

**Size:** M

- **What it does:** A repeated piece of work, such as onboarding a customer, starts from a template with subtasks, checklist and fields ready. Admins keep tags tidy and add their own task types.
- **Today:** We have project templates. Task labels are free text, so “Urgent” and “urgent” are different. There are four fixed types: task, story, bug and epic.
- **What we'd build:** Save any task as a template. A page to rename, merge, colour and delete tags. Extra task types with a name and icon.
- **Why, and what to watch:** It saves repeated typing and makes filters dependable. Sprint and epic features rely on the built-in types, so those must stay.

#### Several assignees per task

**Size:** L

- **What it does:** Two or more people share a task, and it appears in each person's list.
- **Today:** A task has one assignee. Others can follow it.
- **What we'd build:** A list of assignees with one person still marked as responsible, then updates to filters, boards, workload, reports, notifications, automations and imports.
- **Why, and what to watch:** This is often asked for, but it touches most of the work module and can blur who is responsible. Decide whether “one owner plus helpers” is enough.

#### Public forms that create tasks, with conditional questions

**Size:** M

- **What it does:** A customer or partner fills in a form at a public link, and it becomes a task in the right project. Questions appear depending on earlier answers.
- **Today:** Our forms need sign-in and create service requests, not tasks.
- **What we'd build:** A public link that can be switched off, a choice of project and field mapping, rules for showing questions, and optional file upload.
- **Why, and what to watch:** Useful for support, sales and briefs. A public page needs protection from spam and harmful files.

#### More automation triggers, and webhooks that post to a channel

**Size:** M

- **What it does:** Workflows can start from more events, such as a due date passing or a comment being added. Other systems can post messages into a chat channel.
- **Today:** Workflows start from a task being created or changing status, a new request, an incoming webhook or a schedule.
- **What we'd build:** Triggers for assignment, due date, comments, project status and approvals. An action that posts to a channel, and a private address per channel for outside systems.
- **Why, and what to watch:** The visual builder already exists, so each trigger adds a lot for little work. We must stop workflows from setting each other off in a loop.

#### Team page with stand-up, priorities per person and workload

**Size:** M

- **What it does:** A lead sees what each person is working on, their top priorities, and who has too much. People post a short daily update in one place.
- **Today:** The team page shows its people, projects and lead. Workload is a separate page.
- **What we'd build:** Tabs for priorities, stand-up and workload. Stand-ups could be drafted from the person's own activity, and that person checks the draft before posting.
- **Why, and what to watch:** It replaces a daily status meeting. It should help planning and not feel like monitoring.

### Batch 3: AI and setup

#### AI skills that users write themselves

**Size:** M

- **What it does:** Someone writes instructions once, such as “Write our weekly client update”, gives them a name, and colleagues run them with one click.
- **Today:** Two skills are built into the code: research, and a summary of my week. The plan lists user-written skills as still to do.
- **What we'd build:** A skill editor with a name, instructions, inputs and allowed tools, a test run, sharing with a team or everyone, and version history.
- **Why, and what to watch:** It lets each team shape the AI without a developer. Skills must keep our rule that any change waits for a person.

#### More AI providers and a choice of model

**Size:** M

- **What it does:** A workspace can use models from more than one company, and a person can pick a faster or stronger one for a question.
- **Today:** Only Anthropic is connected. The server's configuration decides which model does each kind of work, with fallback order. The code was designed to accept other providers.
- **What we'd build:** A connection for servers that follow OpenAI's format, which also covers many self-hosted models, then a small model picker in the assistant.
- **Why, and what to watch:** Some customers insist on a provider or on their own server. Each provider's data terms need checking, as with d-06.

#### Save or share Studio drafts as wiki pages

**Size:** S

- **What it does:** A policy, brief or report drafted in Studio becomes a normal wiki page, or is shared with a colleague for review.
- **Today:** Drafts stay in Studio with their versions. They can't be shared or saved to the wiki.
- **What we'd build:** “Save as wiki page” with a choice of place, and read or comment access for chosen people.
- **Why, and what to watch:** Without it people copy and paste, and the finished document never joins the company's knowledge.

#### Voice dictation

**Size:** M

- **What it does:** Press the microphone, speak, and the words appear in the message, comment or question.
- **Today:** Our self-hosted Whisper server turns uploaded meeting recordings into text. There is no microphone button anywhere.
- **What we'd build:** One microphone button for the assistant, chat and comments, sending short recordings to that same server. The person checks the text before sending.
- **Why, and what to watch:** Using our own server keeps recordings away from outside companies. Speed depends on the hardware.

#### Directory of ready-made MCP connections

**Size:** S–M

- **What it does:** An admin picks a known tool from a list and connects it, without looking up addresses. MCP is a standard way for AI to use other software.
- **Today:** Admins can add an MCP server by hand, choose exactly which of its tools are allowed, and each call is logged.
- **What we'd build:** A checked list with name, description, address and sign-in type, leading into the setup we already have. All tools start switched off.
- **Why, and what to watch:** A cheap way to offer more connections. Each listed server needs a trust check, because it can receive company data.

#### Google and Microsoft login

**Size:** M

- **What it does:** “Continue with Google” and “Continue with Microsoft” on the sign-in, sign-up and invitation pages. People use the account they already have, with no new password.
- **Today:** People sign in with an email and password. A company can also set up its own single sign-on, including through Google or Microsoft, but an administrator has to configure it first. There are no general Google or Microsoft buttons.
- **What we'd build:** Both buttons on those three pages. Someone who already has an account confirms it once with their password before the two are linked. In My account, people can link or unlink Google and Microsoft, but can't remove their only way to sign in. Administrators can turn either button off for their company.
- **Why, and what to watch:** Fewer people give up at sign-up, and there are fewer forgotten passwords. Accounts must be matched by the provider's permanent ID, not by email alone, because an email address can be changed or, with some Microsoft accounts, never verified. Two-step sign-in and a company's rule to use only its own single sign-on must still apply. We need an app registered with Google and one with Microsoft.

#### Customise the navigation

**Size:** M

- **What it does:** Each person arranges the menu for their own work: which areas show on the rail, their order, what the Home panel lists, whether icons have labels, and an accent colour. ClickUp does this in one “Customize” window, opened from its More menu.
- **Today:** Very little. People choose between two menu layouts and light, dark or system theme, and can hide the side panel and fold its sections. The menu layout and folded sections are remembered only in that browser. The areas and their order are the same for everyone.
- **What we'd build:** One “Customise” window, opened from the rail and from appearance settings, with choices saved to the person's account so they follow them to any device. It includes “Reset to default”, and dragging has a keyboard alternative. The table after Batch 3 lists each part.
- **Why, and what to watch:** We have 12 areas and most people use only a few. Hiding is for tidiness, not security: roles still decide what someone may open, and a hidden page still opens from search or a link. Build the show, hide and reorder part first, because it helps most.

#### Favourites everywhere

**Size:** S

- **What it does:** Someone stars any project, page, channel, dashboard or CRM record, and finds it in one Favourites list.
- **Today:** Only wiki pages can be favourites.
- **What we'd build:** A star on every kind of item, and a Favourites section at the top of the Home panel. Items a person can no longer open disappear from their list.
- **Why, and what to watch:** It pairs well with customising the navigation, and later lets people make sections of their own.

#### What people could change in the navigation

Taken from ClickUp's Customize window (Navigation, Home, Sections and Themes) and its More menu, set against what we have.

| Part | In ClickUp | Ours today | What we'd build |
|---|---|---|---|
| Areas on the rail | Tick which areas show. Home always stays. | Fixed: 12 areas in a set order. | Show, hide and drag to reorder. Overview always stays, and so does Administration for anyone who runs the workspace. |
| More menu | Unpinned areas sit behind “More”, with a pin on each and a link to customise. | None. | Hidden areas move to “More”, so nothing is ever lost. It appears only when something is hidden. |
| Links in the Home panel | Tick from 15 links, such as My Tasks and Meeting Notes. Three always stay. | Home, Inbox and My tasks, fixed. | Pick extra links from pages we already have, such as Reviews, Drafts, Approvals, Meetings, Saved messages and Announcements. Home and Inbox always stay. |
| Panel sections | Drag to reorder, hide, or create your own section. | Projects, channels, direct messages and AI chats, in a set order. Each folds and stays folded. | Reorder and hide first. Sections people make themselves come later, together with favourites. |
| Rail labels | Icons only, or icons with labels. | Icons with labels. A setting already switches between the rail and the classic sidebar. | Add “icons only”. The names still appear when you point at an icon or reach it by keyboard. |
| Light and dark | Light, Dark and Auto, each with a small picture. | Light, dark and system. | Show the same choices as small pictures, in the same window. |
| Accent colour | Ten colours. | None. | Five or six colours, each checked for readable contrast in light and dark. The brand blue stays the default. |
| AI mascot style | Different looks for the Brain character. | No mascot. | Skip. |

### Help centre

#### A help centre with step-by-step guides

**Size:** L

- **What it does:** Someone who is stuck searches “connect my email” and finds a short guide with numbered steps, screenshots and fixes for common problems. ClickUp's has categories, search, related articles and a contact button.
- **Today:** A small Help window in the app, with links to the main areas and four keyboard shortcuts. The public site has a questions page. There are no guides.
- **What we'd build:** Public pages under /help on our site, open without signing in. Guides are kept as files with the code, so each release and each self-hosted installation carries the guides that match it.
- **Why, and what to watch:** New customers can set themselves up, and support answers fewer repeat questions. Writing and checking the guides is most of the work, not the pages.

#### Screenshots that stay up to date

**Size:** M

- **What it does:** Each guide shows the real screen with the right button marked.
- **Today:** None. The demo workspace already has believable sample content to photograph.
- **What we'd build:** A script that opens the demo workspace, takes every screenshot in the guides, and shows which ones changed.
- **Why, and what to watch:** Many screens are about to change (AI controls, navigation), so pictures taken by hand would soon be wrong.

#### Help where you need it

**Size:** S–M

- **What it does:** Pressing Help on the Mail setup page opens the mailbox guide beside the form, so the person doesn't lose their place.
- **Today:** The Help window shows the same links on every page.
- **What we'd build:** Each page names its guide, the Help window shows it first, and difficult forms get a “How this works” link.
- **Why, and what to watch:** Most people won't go looking for a separate site. Build it once the first guides exist.

You asked for this on 29 December 2026, using ClickUp's help centre as the example. It isn't built. The plan below is a proposal.

#### The help centre's front page

Its job is to get someone to the right guide quickly. It would use our own look, not ClickUp's.

| Part | In ClickUp | Ours |
|---|---|---|
| Search | A large “How can we help?” box, with quick links to four topics. | The same idea. Results appear as you type, and it accepts everyday words, so “email” finds “Connect a mailbox”. Quick links: Connect a mailbox, Invite people, Roles, Billing. |
| Categories | Nine cards, each with an icon, a name and one line. | Nine cards too, using the icons from our menu so people recognise the area. The table of first guides lists them. |
| Popular guides | Eleven “most viewed” articles, each with a short summary. | Six guides chosen by hand to start. Later, “most viewed” from simple page counts that don't identify anyone, because our site has no tracking. |
| Contact | “Contact us” near the top, at the foot of every page, and a floating “Get Help” button. | A contact card and a line at the foot of each page. No floating button, because it covers the content on phones. |
| Service status | A Status link in the header. | The same link, once the public status page from the stage 6 work is merged and live. |
| My tickets | People sign in to follow their support requests. | Later. We have no support ticket system for customers yet; email comes first. |
| Other links | Templates, a training university, videos, communities and feature voting. | Leave out until they exist. A “Suggest a feature” link can go to the contact address. |
| Languages | A language menu at the foot of the page. | English first. The files are arranged so other languages can be added. |

#### What each guide looks like

The same layout every time, so people learn where to look. This follows what works in ClickUp's article, in our own design.

- **Finding it:** search at the top, categories, a path back up, and the other guides in the same category at the side.
- **What you'll need:** which role or plan it takes, and whether guests can do it, before the steps start.
- **Steps:** numbered and short, using the exact words on the buttons, with a screenshot where a picture helps.
- **Notes:** a tip or warning only where people really go wrong.
- **If something goes wrong:** the common problems and their fixes, in the same guide.
- **At the end:** “Was this helpful?”, related guides, a “last checked” date and a way to contact us.

#### How the screenshots work

ClickUp's IMAP article has no pictures in the parts you sent. Ours would, and stale pictures are the main risk.

- **Taken by a script,** from the demo workspace, so every picture has the same size, theme and sample people.
- **Never real data.** Only the demo company appears, with no customer names, addresses or passwords.
- **Easy to follow:** the button or field in question is outlined and numbered to match the step.
- **Kept current:** the script retakes them all after a screen changes, and a person looks over the ones that differ.
- **Readable by everyone:** each has a text description, opens larger, and the steps make sense without it.

#### The first guides

Written for features that exist today. New features get their guide as part of being finished.

| Category | Guides to write first |
|---|---|
| Getting started | Create your workspace; invite your team; find your way around; set up your profile and notifications |
| Work | Create a project; add and assign tasks; use the board, table and timeline; plan a sprint |
| Knowledge | Write a wiki page; share a page; suggest and review edits; record a decision |
| Communication and mail | Channels and direct messages; connect a mailbox (Gmail, Outlook, Yahoo and others); share an inbox; set up a sending domain |
| Calendar | Create an event; find a time; book a room; keep meeting notes |
| Company AI | Ask a question and check the sources; what the AI can and can't read; use Studio; set up an agent and approve its proposals |
| Operations | Send and handle requests; build a workflow; manage clients, quotes and invoices; request leave and expenses |
| Fix a problem | I can't sign in; an email never arrived; my mailbox stopped updating; I can't see a page or project |
| Administration | Roles and permissions; two-step sign-in and single sign-on; AI usage and budget; billing; export your data |

#### Example: “Connect a mailbox”

A good one to write first: the steps differ by email provider, and there is plenty to go wrong.

- **Before you start:** your address, your password or an app password, and who may connect a mailbox.
- **Steps:** open Mail setup, enter the address, press “Find settings”, check the servers, then connect.
- **App passwords:** what one is, when you need it, and links to the Gmail, Outlook, Yahoo and Apple instructions.
- **If it won't connect:** typing errors, aliases, company firewalls, and Microsoft accounts that no longer accept passwords for IMAP.

#### Order of work for the help centre

| Step | What it adds |
|---|---|
| 1. The pages | The front page, categories, search and the guide layout, plus the screenshot script, proven with “Connect a mailbox”. |
| 2. The first guides | The list above, starting with Getting started, then mail and administration. |
| 3. Help inside the app | The Help window opens the guide for the page you're on, and forms link to theirs. |
| 4. Ask a question | Company AI answers from the guides, with a link to each one it used. |

### AI actions across the app

#### Ask the AI to do things, not only answer

**Size:** L

- **What it does:** Someone types “Create an SLA for Acme with a 4-hour response” or “Tell the design team the launch moved to Friday”. The AI finds the right client or channel, asks for anything missing, and shows a card with exactly what it will create or send. Nothing happens until a person approves it.
- **Today:** The assistant only answers questions. Agents can propose two changes: create a task and comment on a task. Those proposals wait for approval, and an approved change is made with the approver's own permissions.
- **What we'd build:** Give the assistant the same propose-and-approve step, and add actions area by area, starting with the most used. Each action goes through the same checks as the screen it replaces, so the AI can never do more than the person could.
- **Why, and what to watch:** This is what turns the assistant from a search box into a helper. It fits your rule d-11 that every change waits for a person. Real customer data still waits on decision d-06.

#### Approval cards that show the whole change

**Size:** M

- **What it does:** A card in the conversation shows every field, the client or recipient, and the full text to be sent. The person can edit, approve or reject it. A request with several steps shows them all, and each can be left out.
- **Today:** Proposals wait in Work → Drafts and on the Workforce approvals page as a one-line summary. They expire after seven days, can't be approved twice, and go in the audit log. They can't be edited before approval.
- **What we'd build:** The card, editing before approval, and routing to the right approver. Proposals waiting for someone else's approval appear in that person's Reviews, and approved items link to what was created.
- **Why, and what to watch:** People approve quickly without reading, so messages and money need the full text and amounts in view. After an edit, the approved version is the one that runs.

#### Ask AI from any page

**Size:** M

- **What it does:** A person opens AI on a client, project or request and says “draft a follow-up”. The AI already knows which record they mean, and suggests actions that suit the page.
- **Today:** The search bar opens the assistant from anywhere. AI buttons exist in some places, such as wiki pages and projects, but each does one fixed job.
- **What we'd build:** One AI panel available on every page, which passes along the record being viewed and offers only the actions this person may take there.
- **Why, and what to watch:** Without it people must name every client and project in full. Text inside records must be treated as information, never as instructions, so a hostile email or document can't trigger an action.

You asked for this on 29 December 2026. The same day you decided who approves: the person who asked, then the record's owner if that's someone else. It isn't built, and the finer details below are still proposals. AI permissions by role, feature switches and spending limits should come first, because they decide who may use these actions.

#### What people could ask for

The screens and server functions for most of these exist already; the AI would learn to fill them in. Items marked * need something new first.

| Area | Examples | Who approves |
|---|---|---|
| Clients | “Create an SLA for Acme” \*, “Add Jane as a contact”, “Draft a quote for 20 seats”, “Log yesterday's call” | The person asking. Quotes and contracts also go to the client's owner, if that's someone else. |
| Messages and mail | “Tell the design team the launch moved”, “Reply to this email and offer Tuesday” | The person whose name is on the message, always |
| Work | “Turn these notes into tasks”, “Move my overdue tasks to Friday”, “Set up a launch project” | The person asking. If it changes other people's tasks, the project's lead. |
| Calendar | “Book 30 minutes with Kofi and Priya this week” | The person asking |
| Knowledge | “Write an onboarding guide from this project”, “Record this decision” | The person asking, then the page owner for changes to an existing page |
| Requests and leave | “Ask IT for a laptop”, “Request leave next Friday” | The person asking, then the approver these already have |
| Money | “Draft an invoice for Acme”, “Raise a purchase order for chairs” | The person asking, then finance or the approver these already have |
| Workflows | “When a deal is won, create an onboarding project” \* | Someone who manages workflows |

#### Worked example: “Create an SLA for Acme”

We don't have an SLA record for a client today. Response targets exist only on request forms, and a client can have contracts with files. So this needs a new part, marked below.

1. **Find:** the AI looks up Acme among the clients this person may open. If two match, it asks which one.
2. **Ask:** it asks for what's missing, such as response time, support hours and start date. It never invents terms.
3. **Draft:** it writes the SLA from your company's own template \*, with gaps marked “to be confirmed”.
4. **Review:** a card shows the document, the client and the targets. The person edits or approves it.
5. **Second approval:** if the client's owner is someone else, it goes to them next.
6. **Create:** the document is saved on the client as a contract, and the response targets apply to that client's requests \*.
7. **Send:** sending it to the client is a separate step with its own approval.

#### Rules for every action

- **Nothing runs without approval,** even when the person asking is the workspace owner.
- **Two approvals at most from this rule.** The person who asked approves first. If the client, project, page or budget belongs to someone else, its owner approves next. If it's the same person, or nobody owns it, one approval is enough.
- **The AI never exceeds the person.** If they can't create invoices, the AI can't propose one for them.
- **Approving means doing it yourself.** The change is made with the approver's permissions and recorded in the audit log as proposed by AI and approved by them.
- **Existing approvals still apply.** Asking the AI for a purchase order doesn't skip finance.
- **Sending outside the company is always its own approval,** showing the recipients and the full text.
- **Some things stay off limits:** deleting records, changing roles or security settings, making payments, and approving anything itself.
- **Undo where possible.** Created items get an Undo link. A sent message can't be undone, and the card says so.

#### Order of work for AI actions

Each step is useful by itself.

| Step | What it adds |
|---|---|
| 1. Approve in the conversation | The assistant proposes tasks and task comments, using the two actions that exist, with the new card. |
| 2. Messages and calendar | Chat messages, email drafts and replies, and events. |
| 3. Clients and knowledge | Contacts, activities, quotes, wiki pages and decisions, plus templates and client SLAs. |
| 4. Requests, leave and money | Requests, leave, expenses, purchase orders and invoices, through their current approvals. |
| 5. Ask AI on every page | The panel, with suggested actions for each kind of record. |

### AI controls for administrators

ClickUp gives admins a whole section for AI. We cover usage, budgets and agents well, but have little control by role, person or model.

| ClickUp screen | Do we have it? | What we have | What is missing |
|---|---|---|---|
| Email account (IMAP and SMTP) | Yes | Personal and shared inboxes, sending domains and mail health. | The form has no username field. |
| AI on or off for the workspace | Mostly | One switch for all AI, and allowed providers. | Switches for single features. |
| AI usage | Yes | Cost and requests by feature, model, person, agent and day, with a budget, warning level and hard stop. | Nothing important. |
| Agents | Yes | Tools, schedules, run and step limits, handing work to other agents, and approvals. | Templates, and creating one from a description. |
| Agent performance | Partly | Runs, successes, failures and approvals for each agent; cost on the usage page. | One table for all agents, and a budget for each. |
| AI permissions by role | Very little | One “manage agents” permission. | Separate control of each AI ability. |
| Limits per person | No | We show what each person spent. | A limit, and what is left. |
| AI models | No | Models are set in the server's configuration. Only Anthropic is connected. | Turning models on or off, and limits by role. |
| AI notetaker | Partly | Transcripts and summaries of uploaded recordings, with everyone's consent. | A bot that joins calls, languages and note settings. |
| Time and money saved | No | Nothing. | ClickUp's figure rests on assumed times and $50 an hour. |
| Image, audio and video generation | No | Nothing. | I'd skip this. |

#### AI permissions by role

**Size:** M

- **What it does:** An admin decides, role by role, who may use the assistant, create agents, run agents, use Studio and AI Apps, and connect outside tools. ClickUp shows this as a grid of roles and switches.
- **Today:** One permission, “manage agents”, covers creating agents, AI usage, the budget and providers. Owners and admins have it. Which roles may use the assistant can't be set.
- **What we'd build:** Separate permissions for each of those abilities, shown on our existing Roles page and usable in custom roles. Built-in roles can't be edited today, so their AI abilities would become editable, except Owner's. The server checks them, not only the screen. Current access stays the same until an admin changes it.
- **Why, and what to watch:** Larger companies ask who can use AI and what it may do before they buy. Build this first; the other controls rest on it.

#### AI spending limits per person and per agent

**Size:** M

- **What it does:** An admin sets a monthly amount for everyone, with exceptions for a person or agent. People see what they have left, and get a clear message when it runs out.
- **Today:** One monthly budget covers the workspace, with a warning level and an optional hard stop. We already record the cost of each call by person and by agent. An agent also has daily run and step limits, but no money limit.
- **What we'd build:** A default limit plus exceptions, checked before each AI call, with a warning before the limit and a table of limit, used and left. The strictest limit wins.
- **Why, and what to watch:** It stops one person or a faulty agent from using the whole budget. You changed decision d-12 to allow this. Calls to a model without a set price can't count towards a limit.

#### Switches for single AI features

**Size:** S

- **What it does:** An admin turns off one feature, such as meeting summaries or AI email drafts, and keeps the rest.
- **Today:** One switch turns all AI off for the workspace, and each provider can be allowed or blocked. Nothing sits in between.
- **What we'd build:** A list of AI features with a plain description of what each one reads, and a switch for each. Switched-off features disappear from the screens and are refused by the server.
- **Why, and what to watch:** Some companies accept AI on tasks but not on email or meetings. Every AI call already carries a feature name, which gives us a place to check.

#### A models page

**Size:** M

- **What it does:** Admins see each model with its relative speed and cost, turn models on or off, and choose which roles may use the expensive ones.
- **Today:** Models and prices are set in the server's configuration. The admin page shows providers, not models.
- **What we'd build:** A page listing the models the operator has set up, with on/off, allowed roles and a default for each kind of work. The server refuses a model that isn't allowed.
- **Why, and what to watch:** Build it after a second provider is connected and role permissions exist. Until then there is little to choose between.

#### Agent comparison table

**Size:** S

- **What it does:** One table shows every agent with its owner, runs, success rate, approved and rejected changes, and cost, so an admin can spot the ones that don't earn their keep.
- **Today:** Each agent has its own figures for runs, failures and approvals. Cost by agent is on the AI usage page.
- **What we'd build:** Bring both together in one sortable table with a period filter and a link to each agent.
- **Why, and what to watch:** ClickUp also shows money saved, worked out from assumed times and $50 an hour. I'd leave that out unless it rests on real numbers.

#### Create an agent from a description

**Size:** M

- **What it does:** Someone writes “Check overdue invoices every Monday and draft reminders”, and the AI fills in the agent's name, instructions, tools and schedule. Ready-made examples help people start.
- **Today:** Agents are made with a detailed form: role, purpose, instructions, tools, action level, schedule and limits.
- **What we'd build:** A description box that fills in that same form, plus a few templates. A person reviews every setting, especially the tools, before saving.
- **Why, and what to watch:** The form is powerful but slow for beginners. The AI must never give an agent access by itself.

#### Mailbox username field

**Size:** S

- **What it does:** Some mail servers use a sign-in name that isn't the email address. The person can enter it when connecting a mailbox.
- **Today:** The server already accepts a separate username. The form doesn't ask for it, so it always uses the email address.
- **What we'd build:** Add an optional username field to the form, with the hint “Leave empty if it's your email address”.
- **Why, and what to watch:** A very small fix. Without it, those mailboxes can't be connected from the screen.

### Design for the first four AI controls

You approved changing decision d-12 on 29 December 2026, so AI money limits per person and per agent are now allowed. The same day you decided that personal limits stop AI, that managers see their team's spending, and that guests get one setting. Nothing below is built yet; the finer details are still proposals.

#### Who may do what

Six abilities, set role by role. The starting column matches what people can do today, so nobody gains or loses access when this ships. The server checks each one; the screens only follow.

| Ability | What it allows | Who has it at the start |
|---|---|---|
| Use AI | Ask the assistant, and use AI help in pages, projects, meetings and briefings. Without it, every AI button is hidden and the server refuses the call. | Every role |
| Use Studio and AI Apps | Draft documents and decks in Studio, and have the AI draft a tracker or calculator. Apps that already exist stay usable without it. | Every role |
| Run agents | Start an agent that is yours or shared with you, and give it tasks. | Every role |
| Create agents | Make agents, and change or delete your own. Sharing one with everyone stays with people who manage agents. | Owner, Admin, and custom roles that can manage agents |
| Connect outside tools | Add an MCP server and choose which of its tools the AI may use. Today this comes with “manage the workspace”. | Owner, Admin, Manager, and custom roles that can manage the workspace |
| Manage agents (exists today) | See and change every agent, and manage AI usage, budgets, limits, providers and feature switches. | Owner, Admin, and custom roles that have it |

#### How roles would change

Built-in roles can't be edited today, so an admin couldn't take AI away from ordinary members without moving them all to a custom role. These rules fix that.

- **Only the AI abilities of built-in roles become editable.** Everything else about Admin, Manager and Member stays fixed. Owner always keeps every ability, so nobody can lock the workspace out.
- **Roles add up.** Someone with two roles has an ability if either role gives it. To remove it, remove it from both.
- **You can only give what you hold.** This rule already protects the Roles page, and it would cover the new abilities too.
- **Changes apply at once and go in the audit log,** with who changed what.

#### How spending limits would work

Limits are in US dollars per calendar month (UTC), like the workspace budget. That budget stays as it is.

| Question | Answer |
|---|---|
| Which limits can be set? | A default for every person, an exception for one person (a different amount, or no limit), and an amount for any agent. Nothing is limited until an admin sets an amount. |
| What happens at 80%? | The person gets one notification that month. For an agent, its owner gets it. |
| What happens at 100%? | The next AI call is refused, with a message saying whose limit was reached, when it resets and who can raise it. This differs from the workspace budget, which only warns unless the hard stop is on. |
| Which limit wins? | The strictest. A call must fit the plan's allowance, the workspace budget if its hard stop is on, the person's limit and the agent's limit. |
| Who pays for an agent's run? | It counts towards the agent and the person it acts for. A scheduled run acts for the agent's owner, so it counts towards the owner. |
| Can a limit be passed? | Slightly. The cost is known only after a call finishes, so the call that crosses the line completes and the next one stops. |
| What isn't counted? | Calls to a model with no price in the server's configuration. The page would say so and show how many there were. |
| Who sees what? | People who manage agents see limit, used and left for every person and agent. Managers see the same for their own team, read-only. Everyone else sees only their own figures. |

#### What managers would see

A manager here is someone our records name as one: a person's manager, a team's lead or a department's head. It isn't the workspace role called Manager.

- **Whose spending:** people who report to them directly, members of teams they lead, and people in departments they head. Nobody else's.
- **What they see:** each person's limit, amount used, amount left and number of AI requests this month, and which features the money went on.
- **What they don't see:** the questions asked, the answers or the documents used.
- **What they can change:** nothing. They ask someone who manages agents to raise a limit.
- **Openness:** each person's own usage view says that their manager can see these figures.

#### Guests

One “Guests may use AI” switch covers every guest, and it starts on because guests can use some AI today.

| Question | Answer |
|---|---|
| What can guests use now? | From the code: the assistant, AI help on pages and projects shared with them, briefings on those projects, and summaries of meetings they were invited to. The AI reads only what the guest may open. |
| What is already closed to them? | Studio, drafting apps with AI, agents and ready-made skills are for members only. That stays the same. |
| What happens when it's off? | AI disappears from every guest's screens and the server refuses their calls. Their pages, projects and meetings still work. |
| Do limits apply to guests? | Yes. The default personal limit covers guests too, and an admin can set an exception. |

#### Which features get a switch

Each switch shows this text, so an admin knows what the AI reads before deciding. In every case the AI reads only what the person asking may open.

| Feature | What the AI reads | When it's off |
|---|---|---|
| Assistant | Wiki pages, people, company memory, projects, tasks and meeting transcripts. Not chat or mail. | The assistant is hidden. Old conversations stay readable. |
| Writing help in Knowledge | The page or the text you selected. | The AI menu disappears from the editor. |
| Project summaries and drafts | The project's details and tasks. | The buttons disappear. Existing text stays. |
| Focus time ordering | Your own open tasks. | Focus time still works, ordered by due date and priority. |
| Create a project with AI \* | Only what you type in the conversation. | The normal new-project form is used. |
| Studio | Your request, any text you paste, and company knowledge only if you ask for it. | No new drafts. Saved drafts stay. |
| App builder | Only your description of the app. | Apps are built by hand. Existing apps keep working. |
| Briefings | Figures and facts gathered from screens you can already open. | A briefing shows the facts without the written summary. |
| Meeting summaries | The transcript, once every attendee has agreed. | No summary is written. |
| Email summaries and drafts \* | The one conversation you have open. | The buttons disappear from mail. |
| Replies to requests \* | The form's answers and public replies. Never internal notes. | The draft button disappears. |
| People finder \* | Names, job titles, teams, skills and bios from the directory, and names of projects you can open. | The directory's normal search is used. |
| Agents and ready-made skills | Whatever each agent's or skill's tools allow. | Runs are refused, and scheduled runs are recorded as stopped with the reason. |

\* Off on the server until you settle decision d-06 on Anthropic's data terms. An admin's switch can't turn these on by itself.

#### What each screen would show

Two new pages: one for the switches, and one for managers.

- **Roles and permissions:** the AI group gains the new abilities. Opening a built-in role lets you change its AI abilities only.
- **Team AI usage (new, for managers):** the read-only table for their own people.
- **AI usage:** under the budget, a default limit per person, then a table of people and agents with limit, used and left. Choosing a row sets an exception.
- **AI features (new, in Administration):** the list above with a switch for each, and the guest switch at the top.
- **For each person:** what they've used and have left this month, shown in the assistant when a limit applies to them.
- **Mail setup:** an optional username field in “Connect a mailbox”, with the hint “Leave empty if it's your email address”.

#### What the server checks, in order

All AI calls already pass through one gateway, so the new checks go there and no feature can skip them. Each refusal is recorded with its reason, so admins can see it under AI usage.

1. **Paused:** has the platform team paused AI?
2. **Ability (new):** does the person's role allow this kind of AI use? For a guest, is the guest switch on?
3. **Feature (new):** is this feature switched on?
4. **Provider and model:** is one allowed and set up?
5. **Workspace money:** is the plan's allowance or the hard-stop budget used up?
6. **Personal and agent money (new):** is the person's or agent's limit used up?

#### Order of work, and how we'd know it's done

Each step can be released by itself.

| Step | Done when |
|---|---|
| 1. Mailbox username | A mailbox whose sign-in name isn't its address can be connected from the form. |
| 2. AI abilities by role | Existing people keep the same access after the update. Taking “Use AI” from Member hides the assistant and the server refuses a direct call. Owner can't be changed. |
| 3. Feature switches | Switching off email drafts removes the button and refuses the call, while the assistant still works. Switching guests off stops every guest and no member. |
| 4. Spending limits | A person over their limit is stopped while a colleague carries on. Exceptions replace the default. An agent over its limit stops for everyone. One warning a month is sent. A manager sees their own team's figures and is refused anyone else's. One workspace never sees another's limits. |

#### Your answers on 29 December 2026

| Question | Decided |
|---|---|
| Should guests be able to use AI? | One setting for all guests, starting with what they can do today. |
| Should personal limits always stop, or only warn? | Stop. |
| Should managers see their team's spending? | Yes. |

## Add later

Large, or blocked by something else. In suggested order.

### 1. Custom dashboards

- **What it is:** People build their own dashboard by dragging cards for tasks, money, goals or sales, then share it or have it emailed.
- **Today:** Dashboards have fixed tabs with filters. Saved and scheduled reports exist separately.
- **What it takes:** A card library, a layout editor, saved layouts with sharing, and templates by role.
- **Why it waits:** First of the later group, because the figures already exist. Each viewer must see only the data they may open.

### 2. Public API keys and our own MCP server

- **What it is:** Customers connect their own scripts and AI tools to Company Brain.
- **Today:** Our web app uses a large documented API, but customers can't create keys for it. We can call MCP servers but don't offer one.
- **What it takes:** Keys with limited rights and expiry dates, rate limits, usage logs, and a small set of stable endpoints we promise to keep.
- **Why it waits:** Once published, an API is hard to change. It should follow the role permissions work.

### 3. Search across Drive, Gmail, Slack and SharePoint

- **What it is:** One search, and one AI answer, that also covers files and messages kept in other tools.
- **Today:** Search and AI answers cover our own content. Most connections only sign in and check health.
- **What it takes:** Reading and indexing each source, keeping it up to date, and copying each file's sharing rules.
- **Why it waits:** It waits for connections tested against the real services. A mistake with permissions could show private files to the wrong person.

### 4. Mobile and desktop apps

- **What it is:** Phone apps for notifications, chat, approvals and tasks, and a desktop app with quick capture.
- **Today:** The web app works on phones. There are no installed apps.
- **What it takes:** A choice of technology, phone push notifications, secure sign-in on the device, and app store releases.
- **Why it waits:** Waiting on decision d-13, which sets the priorities.

### 5. AI notetaker that joins calls

- **What it is:** A bot joins Zoom, Meet or Teams calls, records them, and produces notes with speaker names. ClickUp also lets people set its name, join message, languages, calendars for auto-join, and what the notes include.
- **Today:** People upload a recording. We transcribe and summarise it only when every attendee has agreed.
- **What it takes:** Meeting bots for each service, or a paid provider of them, plus storage, speaker recognition and those settings.
- **Why it waits:** Costly to run, and recording laws differ by country. Our consent rule must still hold when a bot records guests.

### 6. Web research in AI, then AI-made web pages and slides

- **What it is:** The assistant looks things up online with links to its sources, and turns results into a page or slide deck.
- **Today:** The assistant answers from company sources only. Studio writes outlines and text, not finished slides.
- **What it takes:** A search provider, clear separation of web and company sources, then page and slide output.
- **Why it waits:** Search queries can reveal company information, so admins need a switch for it first.

### 7. Whiteboards

- **What it is:** A shared canvas for sticky notes, drawings and diagrams, where notes become tasks.
- **Today:** Nothing like it. Wiki pages can hold Mermaid diagrams.
- **What it takes:** A canvas editor with live cooperation, export, and links to tasks and pages.
- **Why it waits:** A large product of its own, and good tools already exist. Embedding one is cheaper.

### 8. Voice and video calls, then screen recordings

- **What it is:** Start a call from a channel or message, and record a short clip instead of writing a long explanation.
- **Today:** None. Events can carry a Zoom or Meet link.
- **What it takes:** Call servers, bandwidth, recording storage and support for many devices.
- **Why it waits:** High running cost, and customers already pay for a call tool.

### 9. Full spreadsheets and offline use

- **What it is:** Spreadsheets with formulas inside the product, and the ability to keep working without a connection.
- **Today:** We have trackers, calculators and wiki tables. An offline plan is written, but the work hasn't started.
- **What it takes:** A spreadsheet engine; and separately, local storage with a way to settle conflicting edits.
- **Why it waits:** Both are large and serve fewer people than the items above.

## Skip

- **Image, audio and video generation, and “money saved” figures.** The first is far from our purpose. The second is an estimate that looks like a fact.
- **GIFs, custom emoji, a Labs programme, upgrade banners and AI credit locks.** They add little for our users.
- **Agents that act without approval.** This would break our rule that every change waits for a person.

## The menu

**Steps 1 to 5 were built on 29 December 2026.** Administration also moved to the foot of the rail so it is always in reach, and the second notification bell was removed. The table compares ClickUp with the menu as it was before.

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
6. Afterwards, let people show, hide and reorder items. This is now “Customise the navigation” in Batch 3.

### What not to copy

- **The crowded rail.** Theirs has 14 items, “Whiteboards” is cut off, and Labs, Install and Upgrade take up space. Ours has 12, all real work areas.
- **Their look.** Keep our warm light theme, sharp icons and own colours, so the product is clearly ours.

## Interface changes

Built on 29 December 2026. All of these are in the app, on the branch site/landing. Not pushed or released.

| Where | Before | After | Why |
|---|---|---|---|
| New task form: the choices | Project, person, date, priority, type, status and labels were grey words with a faint dotted line under them. | Each one is a bordered chip with a fill, brighter text and a small arrow. | People couldn't tell which words they were meant to choose. |
| New task form: the project | “choose a project” looked like every other empty choice. | It is blue until a project is chosen, then looks like the other chips. | A task can't be created without a project, so it is the choice to make first. |
| New task form: the status | Before a project was chosen, status looked like something you could click. | It is faded until a project is chosen. | Statuses belong to a project, so there is nothing to choose before then. |
| New task form: the wording | Commas and a full stop sat between the choices. | The small words “In”, “for” and “due” stay, and the punctuation is gone. | The chips already separate the choices. |
| Rail names | 11px | 10px, in the same colours, on a slightly narrower rail. | Closer to ClickUp's and less crowded. |
| Rail icons | Knowledge had a book, and several areas shared one icon. | Knowledge has a document icon. Operations, Workflows, Meetings and Studio have their own. | Each area can be recognised by its icon. |
| Menu layers | Rail, panel and page were one flat surface. | The panel and page are rounded surfaces on a frame. | It is clearer where each part begins. |
| Selected menu item | The icon turned solid and the text got heavier. | A soft background; the icon stays in outline and the text keeps its weight. | Rows no longer seem to jump. |
| Overview panel | Home, Inbox and My tasks only. | Also your projects, channels, direct messages and AI chats, in sections that fold and have an “add” row. | The menu shows your own work, not only a list of areas. |
| Rail footer and bell | Administration could sit out of sight, and there were two notification bells. | Administration is fixed at the foot of the rail, and the only bell is in the top bar. | Both are always in the same place. |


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
