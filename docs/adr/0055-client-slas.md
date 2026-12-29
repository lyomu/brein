# ADR 0055: Client SLAs: a company template, response targets per client, and the AI action that drafts one

Status: proposed on 2026-12-29, waiting for the owner. Nothing here is built. Covers the last item of AA-1 part 3, "Create an SLA for a client", and the two new parts it needs. Builds on ADR 0054 (AI proposals and approvals).

## Context

The worked example in `docs/clickup-comparison.md` ("Create an SLA for Acme") needs two parts we don't have:

- **A company SLA template.** The AI must never invent terms, so the document has to come from the company's own wording.
- **Response targets for each client.** Today response targets exist only on request forms (ADR 0023, V64), and those requests come only from people inside the workspace: `requests.requester_id` is a membership. Clients never raise a service desk request. They write to a shared inbox, and those conversations (`mail_threads`) have a status (open, waiting, closed) and an assignee, but no deadline.

What exists to build on:

- Contracts on a client (`crm_contracts`): title, value, start and end dates, status draft → active → expired or terminated, with files.
- Shared inboxes, their conversations, and the matching of a conversation to a client by its contacts' addresses (`CustomerConversations`).
- The service desk's clock: a first-response deadline, a warning before it, and waiting for the requester pausing it.

## Proposed decision

### 1. One SLA template per company

- Kept in Settings › Clients. Editing it needs the ability to manage client records (`crm.manage`), and every change goes to the audit log with the old and new text.
- Markdown, with these fields filled in for each client:
  - `{{client}}`;
  - `{{first_response}}` and `{{resolution}}`;
  - `{{support_hours}}`;
  - `{{starts_on}}` and `{{ends_on}}`;
  - `{{company}}`.
- Anything else in the text is the company's own wording and is copied as written.
- **With no template, there's no AI SLA.** The AI says the template must be added first, and nothing is drafted.
- Table `sla_templates`: one row per tenant, with the body, version, `updated_by` and `updated_at`. It has row-level security and a place in `TenantIsolationIT`.

### 2. Response targets for each client

- Table `crm_response_targets`, with these columns:
  - the customer;
  - the contract it belongs to;
  - `first_response_minutes`;
  - `resolution_minutes`, which is optional;
  - support hours: a time zone, the weekdays, and a start and end time, or round the clock;
  - `starts_on` and `ends_on`;
  - a status: draft, active or ended.
- It has row-level security and a place in `TenantIsolationIT`.
- **A client has at most one active set of targets.** The database enforces this with a partial unique index.
- **Targets become active only when their contract is marked active.** That is the existing contract step a person takes once it's signed. The AI never activates them. Ending or terminating the contract ends the targets.
- First version: one pair of targets per client. Priority levels, such as urgent within 1 hour and normal within 4, come later if you want them.

### 3. Where the targets apply: client email conversations

- **The clock starts with the client's message.** When a new conversation arrives in a shared inbox from an address of a client's contact, the conversation gets that client's first-response deadline. The time counts only within the support hours.
- **The first reply stops it.** That is the first reply sent from the inbox, by Brain or by the mail host. The status "waiting" pauses it, as it does on the service desk.
- **It's shown and warned like the service desk.** The inbox shows "due in 2 h" or "overdue" on the conversation. Before the deadline, the assignee is warned, or the inbox's members when nobody is assigned.
- **New columns on `mail_threads`:** `customer_id`, `first_response_due_at`, `first_responded_at`, `warned_at` and `waiting_since`. Conversations from before the change get no deadline.
- **Not in the first version:** holiday calendars, and resolution deadlines. The resolution target is stored and shown in the document, but not tracked.

### 4. The SLA document

- **It's a contract on the client,** titled "Service level agreement", with value 0 unless the person gives one, and status draft.
- **The text is the template, filled in.** Any field the person didn't give stays visibly as "to be confirmed". It's kept on the contract as Markdown, in a new `crm_contracts.body` column, and can be downloaded as a PDF through the same renderer as quotes and invoices.
- **Edits on the card change the text before it's created.** After that, it's edited on the contract like any other.

### 5. The AI action `create_sla`

- **Input:**
  - the client;
  - the first response time;
  - the resolution time, which is optional;
  - the support hours, given as weekdays, times and a time zone;
  - the start date;
  - the end date, which is optional.
- **The AI asks for anything missing and never guesses.** It needs at least the client, the first response time, the support hours and the start date.
- **The card shows the full document,** the client, and the targets in plain words, such as "First reply within 4 hours, Monday to Friday 08:00 to 17:00 Nairobi time".
- **Approvals:** the person who asked, then the client's owner if that's someone else (ADR 0054).
- **What it makes:** a draft contract with the document, and draft targets. Undo deletes both while they're still drafts.
- **Sending it to the client is a separate action with its own approval,** as for any message outside the company. It needs email with an attachment, which `send_email` doesn't offer yet. Until then, the person sends it from the contract.

## Questions for the owner

1. **Template editing.** Should people who manage client records edit the template (proposed), or only workspace administrators?
2. **Where targets apply.** Should targets apply to client email conversations in shared inboxes (proposed), given that clients don't raise service desk requests?
3. **Support hours.** Are weekly hours and a time zone, with no holiday calendar, enough for the first version?
4. **Targets per client.** Is one set of targets per client enough for now, or do you need priority levels from the start?

## Consequences

- One additive migration: two new tables, and new columns on `mail_threads` and `crm_contracts`.
- The mail sync gains one step: matching a new conversation to a client, and setting its deadline. The service desk's clock code is reused rather than copied.
- Nothing changes for workspaces without a template, or for clients without active targets.
