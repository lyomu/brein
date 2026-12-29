# ADR 0054: One proposal model for AI actions, with the two-step approval

Status: accepted by the owner on 2026-12-29. Part 1 (AA-2) built the same day, not yet tested. Covers AA-2, and the rules AA-1 and AA-3 build on. Extends ADR 0029 (agents and approvals) and its 2026-12-29 update. Decision d-06 is still open, so everything here is built and tried with demo data and the stand-in AI provider only.

## Context

Today only agents can propose changes. A proposal is a row in `agent_approvals`, which needs an agent and a run. One person decides it: the person the run acted for, the agent's owner, or anyone who manages agents. Approving marks the row approved, then runs the tool as the approver, then writes the result. Proposals can't be edited, and are shown as a one-line summary of about 380 characters.

On 2026-12-29 the owner decided who approves: the person who asked, then the owner of the record it touches (client, project, page or budget) if that's someone else. Approvals an area already has, such as finance for purchase orders, still apply. The assistant must be able to propose too, and people must be able to edit a proposal before approving it.

## Decision

### 1. One proposal model for the assistant and agents

A new table, `ai_proposals`, replaces `agent_approvals` for new work. Each proposal has:

- **Where it came from:** the assistant (with the conversation and message) or an agent (with the agent and run). Agent and run are no longer required.
- **The person who asked:** the person the assistant spoke to, or the person an agent run acted for. A scheduled or workflow run acts for the agent's owner, so the owner is the person who asked.
- **One or more steps, in order:** each is a single action, using a CHANGE tool and its input. A request with several steps keeps them together, and each step can be left out before approval.
- **Versions:** each edit makes a new version, with a fingerprint of its exact input. Every approval names the version it approved.
- **Approvals:** an ordered list. Each says who must approve, why ("asked for it", "owns project Launch", "finance approver"), and their decision, with the version and time.

`ai_proposals` and its child tables get the same tenant isolation as every other table, and a place in `TenantIsolationIT`.

**Proposals already waiting.** The migration copies every `agent_approvals` row into the new tables, decided ones included, so one list shows the whole history. Waiting ones keep their expiry date. Their approver list is rebuilt under the new rule: the person the run acted for first, then the record's owner if that's someone else. A waiting proposal decided under the old rule has none, because each can be decided once. `agent_approvals` stays as it is, unused, and is dropped in a later release.

### 2. Who approves, and whose permissions run the change

- **The person who asked always approves first.** Nobody approves for them, including the workspace owner, the agent's owner and people who manage agents.
- **Then the record's owner, if that's someone else.** Each tool names how to find the owner: a project's owners for a task, a page's owner, a client's owner, a budget's owner. If the owner is the person who asked, or nobody owns the record, one approval is enough.
- **Approvals an area already has come after these.** For example, finance still approves a purchase order through its own screen. The AI's approval only creates the request, never decides it.

**The change runs as the person who asked.** It's their request, and the record shows them as its author. Just before it runs, the server checks:

- that the person who asked can still do it, by running it as them through the normal checks;
- that each other approver still owns the record or can still open it;
- that nothing changed since the version they all approved.

If any check fails, nothing runs and the proposal shows "failed" with the reason. The audit log records both people: "proposed by AI for Kofi, approved by Kofi and by Amara (owner of Launch)". This replaces today's rule that the change runs as the approver. That rule was for one approver, and a second approver could otherwise make the change reach their own access instead of the asker's.

**Messages go out only in the name of the person who approves them,** and that is always the person whose name is on the message (AA-1). Sending outside the company is always its own approval, on a card that shows every recipient by name and address and the full text.

### 3. Editing

- **Only the person whose turn it is can edit.** Others can read the card, but can't change it.
- **An edit makes a new version and clears earlier approvals.** If the record's owner edits it, it goes back to the person who asked, who approves the new version again. This is your suggestion, and it keeps "the approved version is exactly the one that runs" true for both people.
- **The AI's text is never trusted as an edit.** The card shows the full fields, and the server checks an edited input against the tool's schema and the same rules as when it was proposed.

### 4. When an approver is away, has left, or lets it expire

- **The person who asked lets it expire:** after 7 days it expires, as today. Nothing runs, and they can ask again, which makes a new proposal.
- **The owner is away:** there is no stand-in in this release. The person who asked sees "Waiting for Amara (owner of Launch)" and can withdraw it. The owner gets a notification and finds it in Reviews. One day before it expires, both get a reminder.
- **The owner has left, or can no longer open the record:** that step goes to another owner of the same record if there is one. Otherwise it goes to the people who manage that area: workspace admins for projects and pages, and people who manage clients for clients. It never passes without a second approval, because the record still belongs to someone.
- **The owner lets it expire:** it expires, and the person who asked is told.

### 5. Agents follow the same rule

- **Agents use the same two steps.** For a run someone started, that person approves first. For a scheduled or workflow run, the agent's owner approves first.
- **People who manage agents** can see every agent proposal and can withdraw one. They can no longer approve one for someone else.
- **The agent's owner** no longer approves runs that others started, unless they own the record the change touches.

This changes ADR 0029's "who may decide".

### 6. Running once, and recovering safely

A proposal moves through: waiting → approved → running → done, failed or "unknown".

- **One person claims it:** the server moves it from approved to running, and only one request can make that move. Two clicks create one task.
- **Each change goes through an idempotency key**, which is the proposal step's own id. The task and comment services already support one. Every new tool must too, or it is marked as one that can't be retried.
- **Stuck at "running":** if the server stops while a change is running, the proposal stays at "running". After 5 minutes the card shows "We don't know if this happened". For a tool that supports idempotency keys, "Check and finish" runs it again with the same key. The service returns what was already made, or makes it once. For any other tool, including every send, there is no retry: the card shows the step as unknown and links to where the person can look.

### 7. Who can see a proposal

Each person sees only:

- proposals they asked for;
- proposals waiting for their approval;
- agent proposals, if they manage agents.

Nobody sees one that touches a record they can't open. Someone without access gets "not found", the same as for a proposal that doesn't exist.

### 8. Where the cards live

- **The assistant:** the card is saved with the conversation, so it survives a page refresh.
- **The second approver:** finds it in Reviews and gets an "Approvals waiting for you" notification.
- **The person who asked:** their own waiting proposals stay in Drafts, as now.
- **After it's done:** the card links to what was made, with Undo where the tool has one. Undo for a task moves it to the trash (B1-3). A sent message has no Undo, and the card says so before approval.

### 9. Who may use actions

- **Feature switch:** proposing actions is a feature with its own switch, "AI actions" (AC-3).
- **Who may use them:** people with the "Use AI" ability (AC-1). Guests may use them only when guests may use AI.
- **Spending:** spending limits (AC-2) apply to the model calls that make a proposal. Approving or running one doesn't call the model.
- **Each tool says which feature it belongs to**, so turning off "Email drafts" also stops the AI proposing an email.

### 10. Never offered

The registry refuses, at start-up, any tool that:

- deletes records;
- changes roles or security settings;
- makes a payment;
- approves or decides anything.

Text from records, emails and files reaches the model only between data tags, as today, and never as instructions.

## Consequences

- **The two existing tools need two new things:** a way to find the record's owner, and an idempotency key. Every later tool needs these, plus a card layout and the tests the handover lists.
- **Fewer people can approve agent proposals.** That is intended, and goes in the release notes for workspaces that use agents.
- **The assistant becomes able to call tools** for the first time. It may use READ tools to find the right record, and asks when none or two match. It may use CHANGE tools only to propose. It still answers questions from the passages it finds.
- **Not in this ADR:** AI that acts without approval, stand-ins for an away owner, and a models page.
