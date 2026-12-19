# ADR 0026: AI usage and budgets, and company memory

Status: proposed, for the owner to review. Covers p4-09 (the AI cost and usage part) and p4-01 (company memory). Built and tested with a stand-in model; nothing has been tried by eye in a browser. Other Phase 4 items were not started because they depend on your decisions (see the questions at the end of the final report).

## What was decided

**Usage is read from the log we already keep.** Every model call already writes a row (who, which feature, which model, tokens, cost, ok or error). The new usage page only adds up those rows: by feature, model, person, agent and day. A model with no price in the settings counts as a call but not as money, and the screen says so rather than guessing a price.

**One monthly budget per workspace.** Set in US dollars with a warning percentage (default 80%) and an optional hard stop. Managers (people with "manage agents") get one notification when the warning level is reached and one at 100%, once each per month. Changing the budget resets the alerts. **The hard stop is off by default**: you choose between "warn only" and "pause AI". When on, a call is refused with `ai_budget_reached` (403) before anything is sent to a model; the refusal is recorded in the usage log as "blocked". The call that crosses the limit still goes through, so a workspace can overshoot by one call.

**Memory is a separate, deliberately written store.** Five kinds: explicit, operational, conversational, procedural, historical. Each entry has a scope: the whole workspace (only managers may write these), one team (only members of that team), or private. The same visibility rule is used for listing, searching and "recall", which is what the AI will use later, so what you cannot read cannot be recalled for you. Guests are refused.

**Conversations are never copied in.** A "conversational" memory is written by a person, must point at a chat message that person can read, and can never be workspace-wide.

**Corrections keep history; deletion is real.** Changing a memory needs a note saying why, and the old text is kept as a revision (visible to people who can edit it). Deleting removes the entry and its history for good, and the audit log records that it happened, not what it said. Entries can expire; expired ones disappear from every view.

## Consequences

- The AI does not read memory yet. `Memory.recall` exists and is permission-filtered, ready for the context engine (p4-02), which needs your decision on what the AI may see.
- Spend is only as accurate as the prices in the settings. Prices change; keep them up to date.
- Budgets are per workspace. Per-agent and per-person limits are not built.
- Memory is not in global search yet.
- Not verified: how it looks and feels in a browser; behaviour with a real model.
