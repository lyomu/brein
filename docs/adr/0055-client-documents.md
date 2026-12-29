# ADR 0055: Client documents from company templates, response targets per client, and the AI action that drafts them

Status: accepted by the owner on 2026-12-29, with these changes:
- **"SLA" was only an example.** Each company keeps its own templates for many kinds of client document.
- **Answers to the questions:**
  - targets apply to client email conversations;
  - weekly hours and a time zone are enough;
  - one set of targets per client is enough.
- **Who edits templates:** the owner didn't answer, so the proposal stands: people who manage client records.

Built the same day, not yet tested. Covers the last item of AA-1 part 3. Builds on ADR 0054 (AI proposals and approvals).

## Context

The worked example in `docs/clickup-comparison.md` ("Create an SLA for Acme") needs parts we don't have:
- **Company wording to draft from.** The AI must never invent terms.
- **A way for an agreement's response times to apply to that client.**

Every organisation writes different documents for its clients, such as SLAs, statements of work, NDAs, proposals and onboarding letters. So the template is general, and an SLA is one template among many.

What exists to build on:
- **Contracts on a client:** status draft → active → expired or terminated.
- **Matching a client by its contacts' email addresses:** shared inboxes, their conversations, and the automatic link from a conversation to a client.
- **The service desk's clock.** Service desk requests come only from workspace members, so clients never raise one. Clients write to shared inboxes.

## Decision

### 1. Document templates, as many as a company needs

- **Who manages them.** People who manage client records create, edit and archive templates.
- **What a template holds:**
  - a name and a description;
  - the text, in Markdown;
  - "makes a contract", so the document is also saved as a draft contract on the client;
  - "sets response targets", for service agreements, which needs "makes a contract".
- **Fields in the text are written `{{name}}`.**
  - These fill themselves in: `{{client}}`, `{{company}}`, `{{contact}}` (the client's main contact) and `{{today}}`.
  - A template that sets targets also has `{{first_response}}`, `{{resolution}}`, `{{support_hours}}`, `{{starts_on}}` and `{{ends_on}}`.
  - Every other field is the template's own, such as `{{scope}}` or `{{fee}}`. Its value comes from the person.
  - A field without a value stays visible as "[to be confirmed: name]".
- **History.** Each change bumps the template's version, and the audit log records it.
- **Archiving.** An archived template stays readable on the documents already made from it.
- **Storage:** table `document_templates`.

### 2. Client documents

- **Where they live.** A document is made from a template for one client and kept on that client: table `client_documents`.
- **What it holds.** The title, the filled text, the template it came from, and its contract if the template makes one.
- **A contract template** also creates a draft contract with value 0, its start and end dates, and the document's title.
- **Deleting.** A document can be deleted while its contract is still a draft. That also deletes the contract and its targets. This is the AI action's Undo.

### 3. Response targets for each client

- **What a set holds** (table `crm_response_targets`):
  - a first-response time and an optional resolution time;
  - support hours, as weekdays with a start and end time, or round the clock, in one time zone;
  - a start date and an optional end date;
  - a status of draft, active or ended.
- **They follow their contract.** They become active only when a person marks that contract active (signed), and the AI never does. Activating a new set ends the client's previous one. A client has at most one active set, and a partial unique index enforces it.
- **When they apply.** They apply only while the contract is active and today falls within their dates, so an expired or terminated contract stops them without a separate step.

### 4. The clock on client email conversations

- **When it starts.** A message from a client arrives in a shared inbox. A client counts when the conversation is linked to a customer by its contacts' addresses, which already happens automatically, and that customer has active targets. The conversation then gets a first-response deadline, counted in support hours only.
- **When it stops.** The first reply from the inbox: sent from Brain, or seen in the mailbox's sent mail.
- **Waiting pauses it.** Setting the conversation to "waiting" pauses the clock until it's opened again.
- **Display and warnings.** The inbox shows "Reply due" or "Reply overdue" on the conversation. When four fifths of the time has gone, the assignee is warned once. With no assignee, the inbox's members are warned.
- **Older conversations.** Conversations from before the targets were set get no deadline.
- **Not in this version:** holiday calendars, priority levels, and tracking the resolution time. The resolution time is stored and appears in the document.

### 5. The AI action `create_client_document`

- **Input:**
  - the client and the template;
  - an optional title;
  - the template's own fields;
  - for a template that sets targets: the first response, the resolution, the support hours and time zone, and the start and end dates.
- **The AI asks instead of guessing.** It finds the template with `find_document_templates`, asks for what's missing, and never invents terms. A template that sets targets needs at least the first response, the support hours and the start date.
- **The card shows the full document** as it will be saved, and the targets in plain words. Editing the fields on the card changes the document.
- **Approvals:** the person who asked, then the client's owner if that's someone else (ADR 0054).
- **What it makes:** the document, a draft contract if the template makes one, and draft targets. It has Undo.
- **Sending it to the client is a separate approval** for a message outside the company. AI sends can't carry attachments yet, so for now the person sends it from the client.
- **Without a template, there's no document.** If the company has no template that fits, the AI says so.

## Consequences

- **Migration V92 (additive):** three tables with row-level security and a place in `TenantIsolationIT`, and new columns on `mail_threads`.
- **Mail gets a clock** like the service desk's, and a warning in the minute-by-minute mail worker.
- **Nothing changes** for workspaces without templates, or for clients without active targets.
