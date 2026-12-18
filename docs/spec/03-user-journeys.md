# Core user journeys (p1-04)

**Status:** Draft for the owner's review · 2026-12-18 · Source: blueprint §2.2 personas, §7.4 role dashboards, §4.1 to §4.3, §5.1

Four people, each in one working day. For each journey: who they are, what they are trying to do, the steps, what the product does at each step, and what works today. Names are made up; the demo workspace uses the same people (Amara Okafor, Tomas Herrera, Priya Raman, Kofi Mensah, Zainab Yusuf). Journeys are written so Phase 2 can be checked against them: a step marked **(later)** needs a module that isn't built yet.

Legend: **✅ built** (works and is covered by automated tests, not yet confirmed by real users), **◐ partly**, **(later)** planned in a named phase.

## 1. Executive: Amara Okafor, founder and CEO (workspace owner)
**Goal:** know where the company stands and move decisions along without chasing people.

| # | Step | What the product does | Today |
|---|---|---|---|
| 1 | Signs up and creates the workspace on `acme.<domain>` | Creates the tenant, her user and membership with the owner role, a default organisation | ✅ |
| 2 | Turns on two-step verification, saves recovery codes | Authenticator enrolment and ten single-use codes | ✅ |
| 3 | Builds the structure: departments, teams, offices | Org structure pages; org chart updates | ✅ |
| 4 | Invites her leadership team, each with a role | Email invitations; Zainab as admin, Tomas as manager | ✅ |
| 5 | Opens the command centre in the morning | Shows what needs attention: notifications today; company health, risks and decisions later | ◐ notifications and search only; **(later)** Phase 2 to 4 dashboards, briefings (p4-11) |
| 6 | Asks Company AI "What did we decide about the leave policy?" | Searches only what she may open, streams a cited answer, remembers the chat | ✅ (needs the model key; demo data only until d-06) |
| 7 | Reviews who did what | Audit log for sensitive changes | ◐ data is recorded; **(later)** an audit screen |
| 8 | Sets which AI providers the workspace may use | Provider policy, admin only, audited | ✅ API; **(later)** a settings screen |
| 9 | Watches AI cost | Every call is metered | ◐ recorded; **(later)** budgets and screens (p4-09) |

**Success looks like:** she finds an answer or a decision in under a minute without asking anyone, and trusts it because the sources are cited. **Must never happen:** she sees data from another workspace, or an agent acts with more than she could do herself.

## 2. Manager: Tomas Herrera, head of Operations
**Goal:** keep his team's work and knowledge organised and bring new people up to speed.

| # | Step | What the product does | Today |
|---|---|---|---|
| 1 | Accepts his invitation, sets a password, signs in | Invitation joins him with the manager role | ✅ |
| 2 | Completes his profile and sees his reporting line | Job title, department, manager, office; directory and org chart | ✅ |
| 3 | Creates a team and adds his people | Team management (needs org.manage, which managers have) | ✅ |
| 4 | Invites a new hire as a member | Managers may invite members | ✅ |
| 5 | Writes "Operations handbook" in the wiki and shares it with his team | Rich-text page, nested pages, sharing at viewer/commenter/editor | ✅ |
| 6 | Co-edits the handbook with Priya while on a call | Live editing with cursors; edits survive a refresh | ✅ |
| 7 | Gets a suggestion from a new hire and accepts it | Suggested edits as cards, accepted by an editor | ✅ |
| 8 | Asks AI to proofread the page, reviews the preview, accepts | Wiki AI skills with preview then apply | ✅ (untried against the live model) |
| 9 | Assigns work and tracks a project | Tasks, boards, timelines, workload | **(later)** Phase 2 (p2-01 to p2-05, p2-11) |
| 10 | Runs a weekly meeting and turns actions into tasks | Agendas, notes, action items | **(later)** p2-10 |
| 11 | Locks the handbook once approved | Page lock, enforced by the server | ✅ |

**Success looks like:** a new hire can find how things work without asking him. **Must never happen:** a private page he didn't share becomes visible to others, or an edit is lost.

## 3. Employee: Kofi Mensah, operations analyst
**Goal:** know what he's responsible for, find information fast, and get help without bothering people.

| # | Step | What the product does | Today |
|---|---|---|---|
| 1 | Signs in with his invitation, finds his team | Directory with live presence | ✅ |
| 2 | Presses Ctrl/Cmd+K and searches "expenses policy" | One box over people, teams, places and pages; only what he may open | ✅ |
| 3 | Reads the page, reacts with a 👍, comments on a paragraph | Reactions and comments with replies and resolve | ✅ |
| 4 | Selects confusing text and asks AI to explain it | Explain works for anyone who can open the page | ✅ |
| 5 | Suggests a corrected sentence | Suggested edit for an editor to accept | ✅ |
| 6 | Asks Company AI a question across the wiki | Cited answers; "I can't find that" when nothing readable matches | ✅ |
| 7 | Picks up his chat again tomorrow | Private chat history | ✅ |
| 8 | Works on a train with no signal | Unsent wiki edits are kept and sent on reconnect; pages marked available offline reopen | ◐ wiki only; the app must already be loaded; **(later)** p1-27 |
| 9 | Sees his tasks, requests leave, messages a colleague | Work, requests, chat | **(later)** Phases 2 and 3 |
| 10 | Gets told when someone replies | In-app bell, optional email, per-type preferences | ✅ |

**Success looks like:** he gets a trustworthy answer in seconds. **Must never happen:** search or AI reveals a page he can't open, even by its title.

## 4. Administrator: Zainab Yusuf, IT and workspace admin
**Goal:** keep access correct and safe, and onboard and offboard people cleanly.

| # | Step | What the product does | Today |
|---|---|---|---|
| 1 | Invites contractors as guests for one project folder | Guests have no roles; access only through shared pages | ✅ |
| 2 | Changes someone's role; checks admins can't create owners | Role changes with the owner-only rule, audited, with a notification | ✅ |
| 3 | A person leaves: deactivates them | Sessions end at once, sign-in is blocked, their history stays attributed | ✅ |
| 4 | Reviews recent sensitive changes | Audit log | ◐ recorded; **(later)** a screen |
| 5 | Limits AI to an approved provider | Workspace provider policy | ✅ API; **(later)** a screen |
| 6 | Connects integrations, SSO, SCIM | Integration framework, enterprise identity | **(later)** Phase 3 and 5 |
| 7 | Exports or deletes data on request | Retention, export, deletion | **(later)** p5-03 |
| 8 | Self-hosts for a regulated customer | Compose or Helm package, per-install AI keys | **(later)** p5-05 |

**Success looks like:** she can answer "who can see this, and who changed it?" for anything. **Must never happen:** a deactivated person keeps access, or she can read tenant content as a platform admin.

## Cross-journey checks (use for Phase 1 release and every checkpoint)
1. **Isolation walk:** two workspaces with the same people names; each person can only ever see their own workspace.
2. **Private page walk:** a page shared with nobody is invisible to search, AI, notifications and links for everyone except its owners.
3. **Leaver walk:** deactivate a member mid-session; their next request fails.
4. **AI honesty walk:** ask something the person can't read; the answer says it can't find it and the model log shows no call.
5. **Dropped-connection walk:** edit a page, cut the network, reload, reconnect; no edit is lost.

## What these journeys show is missing
The largest gaps against a working day are all in later phases: tasks and projects, calendar and meetings, chat, requests, and the dashboards that tie them together. Within Phase 1, the main gaps are screens for audit and AI settings, a quick check of real user experience (nothing here has been tried by real users yet), and the offline app (p1-27).
