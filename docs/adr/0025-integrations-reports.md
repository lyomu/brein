# ADR 0025: Integrations, calendar sync, transcripts and reports

Status: proposed, for the owner to review. Covers p3-10, p3-11, p2-09, p3-03, p3-04 and p3-12. Everything that talks to an outside service was built and tested against a stand-in server on this machine. None of it has run against the real Google, Microsoft, GitHub, Slack or Teams, because that needs OAuth apps and keys that are yours to create.

## What was decided

**One framework, small adapters.** Signing in, storing tokens, checking scopes, verifying webhooks and recording health are written once. Each provider is a short adapter (a few calls). A provider that has no client id in settings simply shows "not set up". Endpoints are settings, so tests point them at a fake server.

**Sign-in safety.** The flow uses PKCE where the provider allows it. The "state" value is random, single use, expires in ten minutes and is tied to the person who started it, so a stolen link cannot be finished by someone else. Tokens are encrypted with the key already used for MFA secrets (`SECRETS_KEY`), are never sent to the browser, and a refresh happens automatically a minute before expiry. Disconnecting deletes our copy; it does not yet revoke the grant at the provider.

**Scopes.** We record what the provider granted. A calendar sync refuses to run (409, "connect again and allow calendar access") if the grant did not include the calendar. People can connect their own Google, Microsoft and GitHub accounts. Slack and Teams belong to the workspace, so only people who manage the workspace can connect them.

**Webhooks in.** Each connection has its own secret, shown once. A call is accepted only if its signature matches that connection's secret: GitHub's HMAC, Slack's signed timestamp (rejected after five minutes), Google's channel token, Microsoft's client state. Every accepted and rejected call is logged. A connection from another workspace cannot be reached with this workspace's address.

**Health.** One failed sync marks a connection "trouble syncing", three in a row mark it "needs attention", and a success clears it. The last error text (never a response body or a token) is shown.

**Calendar sync (two-way).** The local side is the person's personal calendar. New events on either side are created on the other. A change on one side is copied. If both sides changed since the last sync, **the outside copy wins**; the summary says how many such conflicts there were. A deletion on either side is copied. Not synced yet: recurring events, all-day events and attendees. Sync runs when the person presses the button; there is no automatic schedule yet. Calls to the provider are never made inside a database transaction.

**Slack and Teams.** The workflow builder gets a "send a chat message" action. The message is sent after the change that triggered it is saved, so a rolled-back change sends nothing. Teams uses an incoming-webhook address (stored encrypted, never shown again). Inbound Slack events are verified and logged, and the URL handshake is answered. Slack slash commands and linking Slack people to members are not built.

**Transcripts and consent.** A meeting transcript can be saved only after every person invited has said yes. Anyone who says no, or later takes their yes back, deletes the transcript and its summary. Only people invited can read them. The summary goes through the AI gateway after those checks, with the transcript passed as data between tags and an instruction not to follow anything written inside it. **Audio is not transcribed:** the organiser pastes text. Choosing a speech-to-text provider is your decision, and so is how long transcripts are kept. Until d-06 (data terms with the AI provider) is settled, use demo data only.

**Reports.** One overview of counts for people who manage the workspace, plus two weeks of activity. It returns numbers only: no task titles, no messages, no names. Anything more detailed has to go through the access rules of each project or person, so it is left for later.

## Consequences

- To use any provider you must register an app with it and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (and the same for Microsoft, GitHub, Slack) in `infra/compose/.env`. I did not add them to the example file because the names are only useful once you have values.
- "Outside wins" can overwrite a local edit made in the same window. This is the simplest rule that is safe; a merge screen is a later option.
- Webhook secrets and Teams addresses are encrypted at rest with one key; rotating `SECRETS_KEY` makes them unreadable and people must reconnect.

## How it was checked

API: IntegrationsIT (sign-in single use and person-bound, sealed tokens, who may connect what, calendar sync in both directions with conflict, deletions both ways, token refresh and health states, missing scope, signed webhooks for GitHub and Slack including stale and wrong signatures and cross-workspace use, Slack and Teams messages including through a workflow rule), TranscriptsIT (consent gating, erasure on withdrawal, non-attendees refused before the model is called, injection text kept as data), InsightsIT (counts only, managers only, per workspace), TenantIsolationIT (all new tables). Web: tests with accessibility checks for the integrations screen, consent panel and dashboards. Not tried by eye in a browser.

## Update (2026-12-25): automatic calendar sync, repeats and all-day events
- **Automatic sync.** A worker syncs every connection with calendar access every 15 minutes, acting as the person who connected it. Each run is logged as "auto-sync", and the Integrations page shows the last one and its result. The existing health rule stays (three failures in a row mark it "needs attention"; the plan said five), automatic runs then skip it, and the owner is notified once with a link to reconnect.
- **Repeating and all-day events now sync both ways.** Repeat rules map to and from Google's RRULE and Outlook's recurrence pattern for the subset we support (daily, weekly with days, monthly by day or by nth/last weekday, yearly, every N, until or count). A series with rules we can't express comes in as single events, and the summary says so. Removed and changed single dates from outside map to exclusions and overrides.
- **Known gaps.** Single-date changes made here are not pushed outside; dates removed in Outlook are read from the series only; Outlook's Windows zone names fall back to UTC; attendees are still not synced. Tested against the stand-in Google adapter, not the real services.

## Update (2026-12-26): dashboards in tabs, with charts and filters
- **Tabs.** Insights → Dashboards is now five tabs instead of one page of number cards: Work, Sprints, Goals, Requests, and People & money. Each tab has a thin row of headline numbers, each compared with the period before, then charts. The charts come from a small chart kit in the web app (line, stacked area, bars and histograms, a segmented bar). It uses the validated categorical palette in light and dark, and every chart has a hover readout, keyboard focus and a "Show as a table" view.
- **Charts.**
  - Work: created vs resolved, cumulative flow, cycle time, overdue by project, velocity for a chosen project, and completed by person (managers only).
  - Sprints: burndown with the ideal pace, tasks or estimated hours, burn-up, velocity, and scope changes.
  - Goals: health, progress over time from check-ins, goals behind their calendar, and time since the last check-in.
  - Requests: raised vs resolved, answered on time, open by age, time to resolve, and open by form.
  - People & money: joiners, leave days, spending by month against the monthly budget pace, spending by category, and claims waiting.
- **Filters.** One row above the charts: date range (presets or custom, at most a year), project, sprint, team, person, task type, priority and request category. Only the filters that apply to the open tab are shown. The tab and filters are kept in the address so a view can be shared, and the last ones used are remembered on the device.
- **History rebuilt, not snapshotted.** Cumulative flow uses the task status history (`task_events`). The burndown uses a new record of tasks joining and leaving sprints (`sprint_changes`, V75). V75 backfills that record from the sprint names in the task history, and from the tasks in each sprint now. Every path that moves a task between sprints now writes to it, including the backlog, bulk edits, and completing a sprint, which returns unfinished work. There are no story points, so burndowns count tasks, or hours from today's estimates.
- **Who sees what.** The old overview was for managers only. The dashboards are now open to every member, scoped:
  - Managers count every project.
  - Everyone else counts only the projects they can see, and only the requests they raised or whose form their team handles.
  - People numbers are for people with people-records rights; money numbers are for finance managers. Both are refused (403) to others, and the tab is hidden.
  - Responses are counts and sums, plus names the viewer could already open (projects, sprints, forms, goals, and people for managers). Never task titles.
  - The overview endpoint stays for the briefings that use it.
- **Tests.** InsightsIT covers a burndown rebuilt with work planned before the start, added mid-sprint and finished on day two, in tasks and hours; velocity; a member not counting a private project; filters; bad ranges; 403 on people and money; and workspace isolation. Web tests cover tabs, filters sent and kept in the address, the burndown with hours, a member without People & money, and money in the home currency. Not tried by eye in a browser.

## Update (2026-12-27): set up in the app
See ADR 0048. Each workspace can now enter its own client ID and secret for a service in the service's settings dialog. The environment variables above are optional: they give an app every workspace can use. Disconnecting now also withdraws the grant at the provider where it allows that.
