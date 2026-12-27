# Browser walkthrough checklist (Phases 2 to 5)

Nothing built in Phases 2 to 5 has been looked at by eye. This list takes you through every screen in a sensible order. Tick a box when it works; write down anything odd under "Notes" at the end.

**Setup:** `docker compose -f infra/compose/docker-compose.yml up --build -d mailpit minio api web chat`, then open http://demo.localhost:3000. Password for everyone: `demo password 2026`. Logins: amara (owner), tomas, priya, kofi, zainab @demo.example.com. Email arrives at http://localhost:8025.

**For every screen, also check:** it loads without an error banner; empty states read sensibly; keyboard Tab reaches every control; dark mode is neutral grey; both navigation layouts work (account menu > switch layout); a narrow window doesn't break it.

Use two browser profiles (or one normal and one private window): amara in one, kofi in the other. That lets you test sharing, permissions and live updates.

---

## 1. Work (as amara)
- [ ] `/work/projects`: the table shows health, the current milestone, progress and a sparkline. Filter by status and lead, group by status, sort by target date, and reload: the address keeps the choices.
- [ ] New project: pick an icon and colour, type a name and summary, set status with the number keys, priority, lead, members, dates and an initiative, add two milestones, and create it. Start another, type a name, press Cancel: "Save to drafts?" appears; save it, find it in `/work/drafts`, resume it and create it.
- [ ] On the project's Overview: change status and priority from the chips; rename it inline; write the first update; the side panel shows progress, the burn-up and recent activity; hide the panel and reload: it stays hidden.
- [ ] Activity tab: post a comment and an update with health; the history groups by month and shows the field changes in words. Tasks tab: add tasks, a subtask, an assignee, a comment; switch to Timeline, Backlog and Gallery.
- [ ] Task detail: add a checklist, a custom field, an estimate, a manual time entry, make it recurring.
- [ ] Select several tasks: bulk change status or assignee.
- [ ] Views on the project: list, board, table, gallery, calendar (by due date).
- [ ] `/work/projects/<id>/tasks?view=timeline` (the old `/timeline` address redirects there): bars show; add a dependency; arrow appears; critical path is highlighted; a blocked task warns but isn't forbidden.
- [ ] `/work/projects/<id>/tasks?view=backlog`: epics, sprint start and finish, bugs, a release; link a GitHub or GitLab record (no real server needed).
- [ ] `/work/my-tasks` shows only your tasks.
- [ ] Tasks, Jira/Linear style: press `C` on a project; in the dialog pick a type, write a description with **bold**, an @mention and a pasted picture, set chips (priority, assignee, labels, due), tick "Create more", and press ⌘Enter. The task opens with the picture shown, the person mentioned gets a notification, and they follow the task.
- [ ] On a task's page: change status and assignee from the right-hand panel (and with `S`, `A`); attach a file; add and edit a comment; follow and stop following; `J`/`K` move to the next or previous task in the list you came from; `?` lists the shortcuts.
- [ ] On a project's task list: search, filter by assignee "Me" and a label, group by priority, then save as a shared view and reload the page; the address keeps the filters. Switch to Calendar and drag a task to another day.
- [ ] Assign a task to an AI agent (needs the agents flag): the panel shows the run; its changes wait in `/workforce/approvals`.
- [ ] In a wiki page, type `/Task list`, pick a project and "Assigned to the reader"; the block shows only your tasks, and as another user it shows theirs.
- [ ] `/work/workload`: weekly hours against calendar busy time; overload is flagged (give one person more estimated hours than a week).
- [ ] `/work/goals`: company > department > team goal tree; add a key result; link a project, a task and a milestone (Link work); progress moves; manual override works. Save a new goal: the panel shows it at once (no "Loading…").
- [ ] Goals, measures and check-ins: add a key result "With a target…" (0 → 50 customers), then Update value to 12: it reads "12 / 50 customers" and the goal moves. As kofi, create a "Just me (personal)" goal (the owner is fixed to kofi). As amara, Check in "At risk" with a note on kofi's goal: kofi gets a notification; Activity lists the check-in and the earlier changes. A link to a private project shows as "Private work" for kofi.
- [ ] Goals page figures and filters: the counts match the tree; filter by level, owner and "Running now"; "Show archived", then Restore an archived goal. Open `/work/goals?goal=<id>`. A project's initiative goal lists the project under "Projects serving this goal".
- [ ] `/work/portfolios`: new portfolio with an owner, projects and goals; put a second portfolio "Part of" the first: the list nests it, the first reads "Programme of 1" and its figures count a project in both only once. The goal chips open the goal, and the goal lists the portfolio. As kofi: read only, and a private project is only counted as "more you can't open".
- [ ] Work → Projects → Templates: rename a template, add a milestone (day 30) and a subtask under a task, save; start a new project from it: the milestone's date and the subtask are there. As kofi (not the author): read only.
- [ ] On a project's Overview, change a risk's status and likelihood, then press its History button: both changes show with from and to; the project's Activity lists them too.

## 1a. People (amara and kofi)
- [ ] `/people/directory`: cards and Table, filters by department, team, location and skill (Employment as amara only), Group by, search a skill. Reload: the choices are still there.
- [ ] `/people/<kofi>` as kofi: change your photo, edit phone, pronouns, working hours, time zone and bio; add skills and change a level. Message, Email and Call (with a phone) work.
- [ ] Same profile as amara: Job shows Employment; Change job with an earlier "Effective from" and a note; it appears in History. A date before the latest change is refused. Documents: add a contract (kofi sees it, priya doesn't).
- [ ] As priya on kofi's profile: no Documents tab, no Employment, and History hides employment changes and notes.
- [ ] Approve leave for kofi covering today: kofi's profile shows "Out today · back …".
- [ ] `/people/org-chart`: expand and collapse (arrow keys too), Find someone, Arrange by department, "As of" a past date, the side card's View profile, the List layout.
- [ ] `/people/teams` (Teams & departments): new organisation, edit a department (move it, set a head), edit a team (set a lead), delete an empty one. A department page and a team page list people, sub-units and projects you can see. An old `/people/teams#team-…` link opens the team's page.

## 2. Calendar and meetings
- [ ] `/calendar`: week view opens on a time grid with a now line. Switch Day / Week / Month / Agenda (also `d` `w` `m` `a`); `t` today, `j`/`k` next and previous; the mini-month jumps to a date.
- [ ] `/calendar`, its own look: "New event" in the header; days read "Mon 14" with a load bar ("2h of 8h"); the now line is the brand colour with the time beside it; the sidebar's Today panel shows Up next (Join for a call), free time left and tasks due; the agenda lists free stretches between events; the month has week numbers that open the week. Every shortcut (d, w, m, a, t, j, k, c, ?) and dragging still work.
- [ ] Drag on empty time: a quick-create popover appears at the slot; save it. Drag the event to another day, drag its bottom edge to resize. In month view, drag an event to another day.
- [ ] Click an event: the peek shows time, repeat in words, Join for a video link, attendees; answer Going / Maybe / Not going.
- [ ] Create an event in the full editor (`c` or Create): invite kofi, add an outside guest email, a custom repeat (every Mon and Wed, ends after 5), a reminder, a video link. kofi sees it and can answer; the guest email (Mailpit) has an .ics and a link whose page shows no attendees.
- [ ] Change one occurrence of the repeating event: choose "This event", then "This and following events"; delete one with "This event".
- [ ] Settings: week start, working hours, a second time zone, your time zone. Approved leave shows as Out of office. Plan focus time proposes blocks; nothing is added until you accept.
- [ ] `/calendar/me` shows only your calendar and invitations; `/calendar/teams` shows team calendars and overlays a colleague's busy times (no titles). `/calendar/rooms`: book a room twice (second must refuse); find-a-time in the editor.
- [ ] Make an event a meeting: agenda, notes (a real wiki page opens), a decision, an action item that becomes a task.
- [ ] Transcript: paste text, summary appears. Consent rules: a person who hasn't consented is not included.

## 3. Knowledge
- [ ] `/knowledge/wiki`: page tree, drag to reorder, edit with two people at once (live cursors).
- [ ] On a scratch page, hover a line: "+" and ⋮⋮ appear on its left. "+" opens the insert menu below (Alt-click: above), with sections, shortcut hints, a preview card beside the highlighted item and "Close menu · esc". An empty line says "Press “/” to insert blocks".
- [ ] Click ⋮⋮: Turn into, Colour, Duplicate, Copy link to block (open the link in a new tab: the block flashes), Copy and sync, Move to page…, Comment, Delete. Drag ⋮⋮ to move a block. Ctrl/Cmd+/ opens the same menu.
- [ ] Insert a table (Tab moves between cells; the bar above it adds and removes rows and columns), an image upload (resize it from the right edge, add a caption), a file, a bookmark, and a YouTube embed. A link from a site not on the list becomes a bookmark.
- [ ] Type `@` and pick kofi: as kofi, a "mentioned you" notification links to the block. Mention someone the page isn't shared with: a toast offers Share.
- [ ] Insert a date, tick "Remind me" a minute ahead: the reminder notification arrives within about a minute.
- [ ] Table of contents, breadcrumb, button, Mermaid diagram, 2 to 5 columns, a projects table, a goals list, and a chart pointing at the table. Make a synced block, choose "Paste synced copy" on another page: the copy updates when the original changes.
- [ ] Page menu → Export as PDF and Export as Word (.docx): the files download with no print dialog, show the title, author and date, and have a "Title · page n of m" footer and no web address. Print opens the same PDF in a new tab.
- [ ] Import a CSV (becomes a table) and a Notion export zip (becomes pages).
- [ ] `/knowledge/decisions`: add a decision linked to a meeting and a task.
- [ ] `/knowledge/memory`: add a workspace memory (amara only; kofi should not be able to).
- [ ] `/knowledge/maintenance`: stale and duplicate pages listed.
- [ ] `/search` and Ctrl/Cmd+K: kofi must not find pages amara hasn't shared.

## 4. Chat (needs the `chat` container)
- [ ] `/communication/dms`, `/channels`, `/threads`, `/announcements`: send, reply in a thread, react, attach a file (it goes to MinIO at http://localhost:9001), message appears live in the other window; typing and presence dots show.
- [ ] Search finds a message in a channel you're in, not one you aren't in.
- [ ] The sidebar shows channels and direct messages together: unread conversations are bold, direct messages have a count and a presence dot. Browse channels lists ones you haven't joined.
- [ ] Messages from one person within five minutes group under one name; days have a label; a red New line marks where you stopped reading.
- [ ] Hover a message: react, reply in a thread, copy its link (opening it in another tab jumps to the message and highlights it), save, and from the menu pin, edit and delete.
- [ ] In the composer: the formatting buttons, `@` suggestions (the mention shows as a name and notifies the person), emoji, several files by drag and drop or paste, Enter to send, Shift+Enter for a new line, arrow up to edit your last message. A draft survives a reload.
- [ ] A posted public https link gets a preview card within a few seconds. Pins and Files and links tabs list what was pinned and shared; Saved lists only your own saves.

## 5. Operations
- [ ] `/operations`: the landing page shows decisions waiting on you, requests with you or overdue, reviews to write, one-to-ones this week, and who's out.
- [ ] `/operations/requests`: submit an HR or IT request as kofi. As amara, the queue views (Mine, Not picked up, Past deadline…) show counts. Take it, reply, add an internal note (kofi must not see it), set it to waiting, and attach a file. The SLA chips and timers show.
- [ ] `/operations/workflows` and `/admin/workflows`: build a workflow with a trigger, condition and approval; run it; run history lists.
- [ ] `/operations/people/leave`: the who's-out month, balance cards and team balances. Ask for leave in the side panel, then approve it in the row as the manager.
- [ ] `/operations/people/reviews`: start a cycle with your own questions and self-reviews, then write a review a question at a time (the draft saves between steps).
- [ ] `/operations/people/one-on-ones`: plan one, add and tick talking points, write shared notes, and a private note the other person can't see. Plan the next one; unfinished points carry over.
- [ ] `/operations/people/onboarding`: onboarding checklist.
- [ ] `/operations/approvals`: one list across leave, expenses, orders and invoices, with each item's approval steps. Approve, or decline with a note.
- [ ] `/operations/finance`: claim an expense in another currency with tax. Budget cards show meters; a budget page has the monthly chart (with "Show as a table"); an expense page has its receipts and steps.
- [ ] `/operations/finance`, New expense (a dialog): two lines with categories and tax, a merchant and a receipt. Decline it as a budget owner, then as the claimant change it and send it again; finance marks it paid with a reference (ADR 0047).
- [ ] `/operations/assets`: asset, licence, maintenance; filters by status, category, condition, location and maintenance.
- [ ] New asset: the form is in sections and the tag is suggested. Add one with a photo, give it to a team, then open it: the photo, make and model, warranty days left and cost to own show. Change condition with a note and see it in the history.
- [ ] Import: download the template, import a file with one bad line (nothing is added and the line is named), fix it, Check, then Import.
- [ ] A licence (open it from the Licences tab): billed monthly per seat, the cost a year is worked out. Give and take back a seat and see the history. Delete it.
- [ ] A person's profile, Job tab: their equipment. Start a leaving checklist for them and use Take everything back: the assets go to stock, the seats are freed and "Return devices and badges" is ticked.
- [ ] A received purchase order: Add as assets (2 of them); they link back to PO-n.
- [ ] `/operations/procurement`: vendor, cost centre, a purchase order in EUR with tax (totals as you type), invoice. Settings (finance only): home currency, rates with overrides, approval tiers. Ledger export downloads a CSV.
- [ ] `/operations/crm`: lead > convert to customer, opportunity, contract, onboarding items.
- [ ] `/operations/customers` lands on `/operations/crm`; the nav says CRM (ADR 0047).
- [ ] A purchase order with two lines: approve it, receive one line then the other, add the vendor invoice from the order (an over-quantity line is refused), mark it paid with a method and reference, download the PO's PDF.
- [ ] An accepted quote: Download PDF (no browser date or address; footer "Q-… · page 1 of 1"), Print, Create invoice, issue it, record a payment. The customer shows invoiced, paid and outstanding.
- [ ] A contract page: renewal terms, files, Renew (makes the next draft), Download PDF. A lead page shows its mail; an opportunity page its quotes and invoices.

## 6. AI and workforce
- [ ] `/ai`: ask a question; answer cites sources and only ones you may read. (Demo data only until you settle d-06.)
- [ ] `/ai/studio`: draft a document; `/ai/apps`: build a tracker and a calculator, share one, add rows.
- [ ] `/workforce/agents`: create an agent with an owner and limits; `/workforce/approvals`: anything it drafts waits for you.
- [ ] `/insights/briefings`, `/insights/risks`, `/insights/dashboards`: load with real numbers.
- [ ] `/insights/dashboards`: each tab shows charts. Change the date range, project, team and type, and every chart and headline number changes. "Show as a table" lists the same numbers. Clicking a bar in "Overdue by project" opens that project. Reloading keeps the tab and filters.
- [ ] Sprints tab: pick a running sprint. The burndown runs below or above the dashed ideal pace, "Hours" switches to estimated hours when tasks have estimates, and work added mid-sprint shows under Scope changes.
- [ ] As a member (kofi): no People & money tab, no "Completed by person", and a private project's work isn't counted.
- [ ] `/insights/briefings`: write a weekly briefing about a project. The headline and the three sections show as cards, each F-number links to its page, and "Compared with the period before" shows the figures.
- [ ] Share a briefing with kofi and post it to a channel. Kofi gets a notification and sees it under "Shared with me"; the channel shows the text without F-numbers.
- [ ] Schedule a weekly briefing with kofi as a recipient, then edit it, pause it and delete it.
- [ ] `/insights/reports`: build a report, export CSV, add a schedule.
- [ ] `/admin/ai-usage`, `/admin/ai-skills`, `/admin/ai-evaluation`: usage and budget, skills list, evaluation run.

## 7. Administration (as amara)
- [ ] `/admin`: status tiles link to their screens; recent changes listed. The menu shows groups.
- [ ] `/admin/settings`: rename the workspace, upload and remove a logo, change the week start and working hours (the calendar follows), set the default role for new people.
- [ ] `/admin/security`: require two-step verification with a grace date, then sign in as kofi (no two-step) after it: sent to set it up. Change session length; "Sign out everyone" keeps amara signed in and signs kofi out. An allow list without your address is refused; "Add my address" fixes it. Reset everything afterwards.
- [ ] `/admin/audit`: rows read as sentences with links; filter by date, person, area and record; Load older; Export CSV opens a file with the same rows.
- [ ] `/admin/ai-providers`, `/admin/ai-usage` (budget bar, daily chart), `/admin/ai-evaluation` (cases listed before the first run).
- [ ] `/admin/locations`: edit a name and time zone. `/admin/members`: search, role and status filters, Team, Location and Last active.
- [ ] `/admin/members`, `/admin/roles` (make a custom role, give temporary access, request access as kofi), `/admin/locations`.
- [ ] `/admin/sso`: shows the settings form (no real identity provider to test).
- [ ] `/admin/data`: retention rules, export, erasure request.
- [ ] `/admin/integrations`: a card per service (Connected, Ready to connect, Needs setup); a card opens its settings dialog. As an admin, Setup shows the redirect address and scopes to copy, and saving a client ID and secret moves the service to Ready to connect; Connect signs in and reopens the dialog; Disconnect says whether the service withdrew access; Webhook shows the address and a secret once; History lists syncs. MCP panel adds a server.
- [ ] `/admin/billing`: shows the plan and "no provider configured".
- [ ] On `admin.<domain>` (staff login only): `/` overview, `/workspaces` and each workspace's tabs (`/workspaces/<id>/usage`, `/timeline`, `/notes`, `/danger`…), `/users`, `/staff`, `/approvals`, `/audit`, `/account`; `/join`, `/forgot-password` and `/reset-password` from their emails.
- [ ] On the main site: `/workspace-export` from an owner’s export email.

## 8. Mail (as amara; needs `infra/tools/seed-mail.mjs`, see its first lines)
- [ ] `/mail`: three panes; folders show unread counts; Starred, Archive, Junk and Drafts have the seeded content.
- [ ] Open a conversation: older messages are folded; files show with their size; a blocked file can't be downloaded; "Show pictures" loads linked pictures.
- [ ] Reply, Reply all (others in Cc, never yourself) and Forward (the files come along). Bold, a list and a link survive in Mailpit or GreenMail.
- [ ] Compose: Bcc'd address gets the mail but is not in the headers; attach and remove a file; close, then find it under Drafts and reopen it.
- [ ] Send, then Undo in the toast: the message is back in Drafts with its files.
- [ ] Select several conversations: archive, mark unread, delete; Trash → delete for good.
- [ ] Move a message into Junk from another mail app (or GreenMail): it shows under Junk only; "Not junk" brings it back to the Inbox.
- [ ] Forward a formatted message with a picture in it: the copy that arrives looks like the original, picture in place, under your note.
- [ ] Shortcuts: `?` lists them; `c`, `r`, `e`, `j`/`k` work, and do nothing while typing.
- [ ] Shared inbox (support): Details panel assigns, sets status, adds a note; kofi sees the "is replying" warning.
- [ ] `/search` finds a mail subject for amara, not for kofi (who isn't a member of her mailbox).
- [ ] Phone width: list and conversation take turns; the floating Compose button shows.

## 8a. The 2026-12-27 round (as amara unless said)
- [ ] Sign up a new workspace at `/start`: you land on Administration → Setup; the banner over every page says how many steps are done, and the count goes up when you finish one somewhere else (set the currency, invite someone). "Not now" hides it for a week; kofi (a member) never sees it.
- [ ] Inbox: clicking an item opens it on the right without leaving the list; `J`/`K` and the arrow keys move; the address keeps `?item=`; reload reopens it; Esc closes. Reviews and Drafts behave the same. At phone width the item takes the screen with a back button.
- [ ] Task page: plain title (no type icon), description as page text, properties in a quiet column; every shortcut (`E`, `S`, `A`, `P`, `L`, `M`, `?`) still works.
- [ ] New task (`C`): title, description, then the sentence "In …, for …, due …, … priority"; typing a title like an existing task offers "Likely project" (Tab takes it) and similar keys; the assignee shows "you", with initials AO; Labels lists the project's labels, or says to type one; Status shows the first status.
- [ ] Account → Preferences → Appearance: switch to Classic sidebar. Each area opens to its pages, the one you are in stays open, Inbox shows its count; collapsed, hovering an icon shows the area's pages.
- [ ] People picked anywhere (event invitees, briefings, a goal's owner, a request's assignee) look the same: photo, name, tick box or dropdown with search.
- [ ] Settings → Currency: UGX and KES are offered by name; after choosing one, money on budgets and dashboards shows in it; the rates table marks currencies that need a rate.
- [ ] Settings → Document numbering: set invoices to `INV-{YYYY}-{SEQ:4}`, create an invoice to a customer and a supplier invoice; both get numbers, the bill keeps the supplier's reference beside ours.
- [ ] Time zones (settings, a location, your profile, an event): a searchable list with offsets, never a text box.
- [ ] Roles: New role opens a dialog; a custom role can be edited, copied and deleted (asking where its people go); built-in roles open read-only with "Copy to customise".
- [ ] Single sign-on: pick Keycloak (the local one, ADR 0008) for OpenID Connect, then SAML from its metadata URL; "On" stays off until Test sign-in passes and shows the claims; add a domain and see the TXT record to publish.
- [ ] Workload: the grid shows each person's weeks against their own working hours, leave in its own colour.
- [ ] Billing (needs `PAYSTACK_SECRET_KEY` or `STRIPE_SECRET_KEY` with test keys, and the provider's webhook pointed at `/api/v1/webhooks/billing/<provider>`): choose a plan, pay on the provider's test page, come back to the plan shown as active; add seats; cancel and see the paid period kept.

## 8b. On a phone (browser device mode at 390px and 412px, or a real phone)

1. Sign in: the card fits, nothing zooms when typing.
2. The bottom bar shows Home, Inbox (with a count), Chat, Search and More. More opens the whole menu; Search opens the command centre.
3. Inbox: tap an item. It fills the screen without the bottom bar; Back returns to the list.
4. New task (the + menu): the dialog takes the whole screen; pick a project from the searchable list, which slides up from the bottom.
5. A task: properties are folded under Details; open them and change the status.
6. A project's board: swipe from column to column.
7. Chat: open a conversation (the bottom bar gives way to the composer), tap a message to see its actions.
8. Calendar: it opens on the agenda; the Calendars button shows the sidebar.
9. Directory, Procurement and the platform's lists show cards, not wide tables.
10. Any dialog (Roles → New role): it slides up from the bottom with its buttons full width.
11. In Chrome, "Install app" (or Safari's Add to Home Screen) adds Company Brain; opened from the home screen it has no browser bar.

## 9. Accessibility spot check
- [ ] On three busy screens (task detail, timeline, reports) use only the keyboard.
- [ ] Zoom to 200%; nothing overlaps.
- [ ] A screen reader reads buttons that only have icons.

---

## Notes
Write what you find here: screen, what you did, what you expected, what happened.
