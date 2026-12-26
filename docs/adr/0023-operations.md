# 0023. Operations: workflows, service desk, people operations, assets and finance (bundle D)

**Status:** Accepted · 2026-12-19 (decided while the owner was away; to be reviewed together)

## Decisions
- **The workflow builder came first and the rest uses it.** A rule has a trigger (task created, task status changed, service request sent, or an outside webhook), conditions (field equals, differs, contains, greater, less), and up to ten actions run in order: notify someone, call a webhook, ask for approval, or an action another module provides (the work module adds "create a task"). Other modules fire triggers with `Automation.fire` and add actions through the `ActionHandler` interface, so the automation module depends on none of them (no cycles).
- **A rule never grants more than the person has.** Actions run with the rights of whoever caused the trigger. A "create a task" action is refused, and says so in the run history, if that person could not add a task there by hand, and when nothing signed-in caused it (an outside webhook). Rules and run history are visible only to people who manage the organisation.
- **Approvals pause a run.** The approver (picked in the rule) is notified; approving resumes the remaining actions as the approver, rejecting ends the run. Only the named approver sees or decides it, once.
- **Webhooks.** Outgoing calls happen after the database transaction commits, never inside it, and their answer is added to the run history. Addresses must be https and public (loopback, private and link-local addresses are refused) unless a developer sets `cb.automation.allow-private-webhooks` (tests do). Incoming calls (`POST /api/v1/webhooks/automation/{rule}/{token}`) use a random token shown to managers; there is no session and no CSRF token on that path. Loops are cut at depth three.
- **Forms and service desk.** A form has typed fields (text, number, date, select), an SLA in hours and an optional handler team; with no team, managers of the organisation handle it. Requests are visible to their requester and the handlers only. SLAs are enforced lazily: opening the queue escalates overdue requests once and notifies the assignee and the handler team. A real clock-driven escalation (a scheduler walking every workspace) is not built. Managers are not notified of new requests for forms without a team; the queue shows them.
- **Employee lifecycle.** Onboarding and offboarding start from a fixed four-step checklist (assigned to the person or their manager). Leave has types with yearly days, working-day counting (no public holidays yet), a balance check, and approval by the person's manager or an organisation manager, never by yourself. Reviews are created for everyone who has a manager (the manager reviews); the reviewee sees theirs only after it is submitted. One-to-ones are private to the two people.
- **Assets and finance.** Money is whole cents in one currency per workspace. Managers keep assets, licences (seat limits enforced) and budgets; people see their own assets and licences; budgets are visible to members so they can pick one. An expense is decided by the budget owner or a manager, never the requester, and a request that would overspend its budget needs a manager.

## Consequences
- Reviews, leave and one-to-ones hold personal data about people: do not use real people's data until the owner has settled retention and who may see what.
- No custom lifecycle templates, public-holiday calendars, multiple currencies, depreciation, or purchase-order flow yet.

## Update · 2026-12-25: the Operations rebuild

The owner asked for Operations in the style of known products (service desk like Jira Service Management, people ops like BambooHR, money like Ramp or Brex), with all four procurement gaps closed, a daily ECB rate feed, approval tiers by amount, and AI drafts of replies only.

- **Service desk.** Requests have a timeline (`request_events`) beside the thread. Handlers can leave internal notes that the requester never sees and that never go to the AI. A new status, "waiting for requester", pauses the deadline: when the request leaves it, the deadline moves on by the time spent waiting. A request has a first-reply deadline as well as the resolution deadline. The queue is filtered on the server by view (mine, unassigned, open, overdue, done, all), form, priority, assignee and text. Files can be attached until the request is closed. Escalation now runs on a timer (`ServiceDeskWorker`, `cb.service-desk.worker-enabled`): it warns the handlers once at 80% of the time and escalates once when overdue. Opening the queue no longer escalates.
- **AI drafts.** `POST /requests/{id}/draft-reply` drafts a public reply for handlers only. It is behind `cb.operations.ai-enabled` (off; it returns 404 when off) and stays on demo data until d-06 is settled. The request is read in a short transaction and the model is called outside it.
- **People ops.** Each area has its own page. Leave shows a month calendar of who's out: everyone sees names and dates, while the kind and reason are shown only to the person, their approver and managers. Managers and approvers see team balances. Review cycles carry their own questions (rating or text, required or not) and can add self-reviews. A review is saved as a draft at each step and checked when it is submitted. A cycle now holds one review per person per kind (V67). One-to-ones have talking points that either person can add or tick, shared notes, and a private note for each person that only its writer sees. Points not yet done carry over to the next meeting.
- **Money.** Each workspace has a home currency. Rates come from the ECB daily reference feed (`FxRateWorker`, `cb.fx.worker-enabled`; global `fx_rates` with no tenant column, sending no tenant data), and finance can override them. Expenses, orders and invoices keep their own currency, the rate used and the home amount. Budgets, spending and alerts use home amounts. Orders and invoices have a tax rate. An expense can record the tax on its receipt. With no rate, a foreign amount is refused (409) until finance adds an override.
- **Approval tiers.** Finance sets tiers per kind (order or expense): from an amount, add the owner, finance or a manager. When something is submitted, the tiers are copied into `approval_steps`. Steps are decided in order. The requester can never approve, one person can't decide two steps of the same item, and a rejection ends the chain. An over-budget expense still needs a manager. `business` uses `operations.ApprovalChain`, and operations reads procurement items through `ApprovalSubjects` (business may depend on operations, never the reverse).
- **One inbox and a landing page.** `/operations/approvals` lists every decision waiting on the person (leave, expenses, orders, invoices) with its steps. `/operations` shows what needs the person: decisions, requests with them or overdue, reviews to write, one-to-ones this week, who's out, and their own open asks.
- **Ledger export.** `GET /business/export/ledger?from&to` (finance.manage) is one CSV of invoices and paid expenses: date, reference, type, vendor or payee, cost centre, category, net, tax, gross, currency, rate, and home amount.

### Consequences of the update
- One person who is both the owner and finance can't take two steps of the same item, so someone else has to take the second. This is intended, but small workspaces may notice it.
- The ECB feed needs outbound HTTPS. Offline, foreign amounts are refused until finance adds an override.
- Nav items don't show counts yet. The landing page and the queue views do.

## Update · 2026-12-26: assets and licences completed

The asset register now covers the blueprint's "Assets and licences" (migration V73). Assets still can't be deleted, only retired, so their history is never lost.

- **An asset's whole record.** Make, model, serial number, location, supplier and condition (new, good, fair, poor, broken) sit beside the name, tag and category. Only the name and category are needed. A blank tag gets the next one: the prefix most tags use, with one more than its highest number (AST-0001 when there are none). The New asset form is in sections: what it is, where it is and who has it, purchase, and notes and a photo. The photo is the asset's first image file.
- **Teams hold assets.** An asset is held by one person or one team, never both. Members of the team can see it. Handing it over writes a "returned" line for the old holder.
- **Condition has a history.** A change of condition, with an optional note, is its own history line, whether it is made with Change condition or in the edit form.
- **Licences say how they are billed.** Billing is monthly, yearly or once. The cost is per seat or for all seats. A licence renews or expires. The cost a year is worked out on the server (per seat × seats, × 12 for monthly; a one-off cost counts once). The 30-day reminder says "expires" or "renews".
- **A page per licence.** It shows its seats and a history of adds, edits (which fields changed) and seats given or taken back. Managers can delete a licence: its seats go with it, and the audit row keeps its name. A seat holder sees the licence without costs, holders or history.
- **CSV import.** The columns are name, tag, category, make, model, serial, location, condition, supplier, purchased_on, cost, warranty_until, assigned_to (an email) and notes. Every line is checked first, against the register and against the rest of the file. If any line has a problem, nothing is added and each problem is named by line. Check runs the same checks without adding anything. Up to 1,000 lines. Lines with their own tag are added first, so a suggested tag never takes one the file asks for.
- **What a person holds.** Their assets and licence seats show on their profile's Job tab (to them and to managers) and on their leaving checklist. Take everything back puts the assets in stock and frees the seats. When nothing is left, an open leaving checklist's "Return devices" step is ticked.
- **Purchase orders become assets.** On a received or closed order, finance or a manager can add 1 to 50 assets. Each gets the next tag, the vendor as supplier, the order's day and an equal share of its net amount in the home currency. Each asset links to its order and the order lists them. The business module calls the operations module (AssetDesk), never the reverse.
- **Everything is audited.** asset.added, asset.edited, asset.condition, asset.assigned (person or team), assets.imported, assets.returned, assets.from_order, licence.added, licence.updated, licence.seat_given, licence.seat_taken and licence.deleted.

### Consequences
- The New asset form's "Fill in from an order" copies the supplier, day and cost but doesn't link the asset to the order. Only Add as assets on the order links them, so operations never reads procurement's tables.
- A person who is in a team sees that team's assets in their list, not only their own.

## Update · 2026-12-26: itemised expense claims (ADR 0047)

- A claim has a date, a merchant and lines (category, description, amount with tax included, the tax within it). The claim's category is the lines' shared one, or "Several".
- The claimant edits or withdraws a claim while it waits, and changes and sends it again after a decline. New steps are made, and the earlier decision stays in the audit log. They can also change its receipts while it is declined.
- Finance marks it paid with a date and a reference.
- New expense is a dialog that uploads the receipt with the claim.
