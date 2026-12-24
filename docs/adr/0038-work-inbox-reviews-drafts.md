# ADR 0038: Work Inbox, Reviews and Drafts

Status: Proposed, for the owner to review. The meanings of Reviews and Drafts below are proposals for you to confirm.

## Context

The Work menu listed Inbox, Reviews and Drafts before any of them existed, with fixed demo counts (Inbox 4, Drafts 1). They opened "X is coming" placeholder pages. No plan item covered them. This ADR records what they now mean and how they are built.

## Decisions

### 1. Inbox shows what is waiting on you now, not a copy of your notifications

The Inbox gathers, for the signed-in person:

- **Tasks:** open tasks assigned to you (not started or in progress). Backlog tasks stay in My tasks only.
- **Approvals:** workflow approvals where you are the approver, and leave and expense requests you can decide.
- **Review requests:** open suggested edits on wiki pages you own.
- **Mentions:** unread chat mentions and direct messages, and shared-inbox assignments and notes.

Each item is read from its source when you open the Inbox. When you act on it where it lives (approve the leave, finish the task, read the mention), it leaves the Inbox. Nothing is copied, so the Inbox cannot drift from the real state.

Why not reuse the notification bell: notifications record what happened, and stay after you have dealt with the thing. The Inbox answers "what still needs me". Mentions are the exception: a mention has no state of its own, so it comes from the notification and leaves when you mark it read (in the Inbox or the bell).

Every item links to its source. Mark-read is offered for mentions. Snooze is not built.

### 2. One small module that asks each feature module

A new `inbox` module owns no tables and needs no migration. It defines one interface, `WorkQueueSource`. Each feature module that has something for the queues contributes one class that answers with its **own** access rules:

| Module | What it contributes | Rule it reuses |
| --- | --- | --- |
| work | your open tasks | My tasks (only projects you can open) |
| automation | workflow approvals | you are the named approver |
| operations | leave and expense requests | the same conditions as deciding them: never your own; leave goes to its approver or a manager; an expense to a manager, or to the budget owner while it stays within the budget |
| wiki | suggested edits | you hold an owner grant on the page and can still open it |
| notifications | mentions | your own unread notifications of the two mention types |

Why: the inbox code never decides who may see what, so it cannot show someone a thing they may not open. A module that is changed later keeps its rule in one place. Spring Modulith's dependency check still passes: feature modules depend on `inbox`, and `inbox` depends on none of them.

Two read endpoints: `GET /api/v1/inbox?view=inbox|reviews|drafts` (items, newest first, at most 100) and `GET /api/v1/inbox/counts` (three numbers).

### 3. The menu badge is a real count, kept fresh by events

The fixed counts are gone. The Inbox link in the panel shows the count from `/inbox/counts`, and only when it is above zero. It refreshes when a notification reaches you, when a task changes, and when you move to another page. There is no polling.

### 4. Reviews means work waiting for your approval or review (for you to confirm)

Proposed meaning: everything someone is waiting on **you** to decide: workflow approvals, leave and expense decisions, and review requests (suggested edits on wiki pages you own).

It is a filtered view of the Inbox (the approval and review items), not a separate store or new tables. So the same item shows in both places, and acting on it clears both.

Not included: **task reviews**. Tasks have no reviewer today; their statuses are only backlog, not started, in progress, done and cancelled. If you want "review this task" as a step, it needs a reviewer on the task (a separate decision), and it would then appear here.

The Reviews link in the panel has its own live count.

### 5. Drafts means your own unfinished things (for you to confirm)

Proposed meaning: things you started and have not finished, in one list with a type, a time and a way to resume or discard.

| Type | Where it comes from | Resume | Discard |
| --- | --- | --- | --- |
| Wiki draft | a wiki page you made as a draft and have not published | opens the page | here (moves it to the trash) |
| Mail draft | the Drafts folder of your own connected mailbox, as synced | opens Mail on that mailbox and folder | in Mail |
| Reply draft | a reply you saved with Save draft in Brain's mail composer (personal mailbox or a shared inbox you belong to) | opens that conversation with your text in the reply box | Discard here |
| Studio draft | your AI Studio drafts (private to you; latest version of each) | opens the draft in Studio | here |
| AI proposal | a change an agent drafted for you to approve, from a run you started or an agent you own (agents only read and draft; ADR 0029) | opens Workforce → Approvals | here (rejects the proposal) |

**Wiki draft state (built, migration V44).** A page has a `draft` flag. A draft is visible to its creator only, whatever it was shared with: one rule in the page access check, the page tree, search (a draft is not indexed until published, so even you will not find it by search), the workspace export, and the stale-page and duplicate checks. A subpage of a draft is a draft. Publishing (creator only) makes the page and the subpages that were drafts because of it visible as the page's sharing says; "Move back to drafts" reverses it. Existing pages stay published, and new pages are published unless made with "New draft" in the wiki panel, so nothing changes for anyone who does not use drafts. Publishing does not send a notification (nobody could have followed a draft).

**Drafts are yours, not the team's (replaces the earlier "team draft" rule).** A draft synced from a shared inbox carries only the shared address, not who wrote it, so it is listed for nobody. Instead the mail composer has Save draft: it stores one reply per person per conversation (V45 `mail_reply_drafts`, tenant isolated, author recorded). Only the author sees it, even in a shared inbox, and only while they can still open that mailbox. Sending the reply removes the draft. Nothing is written to the mail server, so a Brain draft does not appear in other mail apps; that avoids calling the network while saving.

Still not included:


Drafts is not part of the Inbox: a draft is not waiting on anyone else. A manager's Drafts shows only their own proposals, even though managers may decide anyone's.

The Drafts link in the panel has its own live count, refreshed on page changes (a draft has no realtime event). The time shown is when the draft was made or last synced, not a keystroke-level "last edited".

### 6. Empty states end in a call to action

An empty state's call to action is a plain semibold link in the primary colour, last in the message, and the message is centred across the page. Goals and Portfolios no longer add inline: "New goal" and "New portfolio" open a dialog from the header and from the empty state.

## Consequences

- The count endpoint runs a handful of small queries per call. The task count loads your open-task list rather than counting in the database; fine at today's sizes, and the first thing to change if it shows up as slow.
- People who manage the organisation see every pending leave and expense request in their Inbox, because they may decide all of them. That is the existing rule, now more visible.
- A mention's title can name a conversation you have since lost access to, exactly as the notification bell already does. Opening it is still refused by the conversation itself.
- Not included, and candidates for later: service-desk requests assigned to you, onboarding steps, access requests, snooze, and finishing a task from the Inbox.
- The classic sidebar layout shows only the main menu, so Inbox is reached there by address or from Work. This is part of the navigation decision (d-16).
- No new dependencies.
