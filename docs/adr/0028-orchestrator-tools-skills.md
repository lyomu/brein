# ADR 0028: AI orchestrator, tool registry and skills registry

Status: proposed, for the owner to review. Covers p4-03 and p4-04. Tested with a scripted stand-in model; no real model was run and nothing was tried by eye in a browser. Until d-06 (Anthropic data terms) is settled, use demo data only.

## What was decided

**Skills are reviewed, named jobs.** A skill is a few lines of code: a name, instructions, which tools it may use, a step limit and a check on the final answer. People cannot write their own yet; adding a skill is a code change, so it is reviewed. Two exist: "research" (find things you may read and answer with where they came from) and "my-week" (plan your week from your open tasks, answered as JSON).

**Tools run as the person asking.** A tool is a small piece of code that calls the same services the screens use, so the same permission checks apply. The four built-in tools are all read-only: search what you may read, list your open tasks, read one task, recall company memory. The model only sees the tools its skill names; if it asks for another, the request is refused and the model is told.

**Your rule (d-11) is enforced in code.** Each tool is marked "reads", "drafts" or "changes data". The registry refuses to start if a skill uses a tool that changes data, and the orchestrator refuses to run one even if it were registered. Approvals (p4-08) are what will let those through later.

**The orchestrator runs the loop.** It asks the model, runs the tools the model picks, gives the results back, and repeats until the model answers or the step limit is reached (3 or 4 steps depending on the skill). Which model answers, and falling back to another when one fails, was already the AI gateway's job and is unchanged. Tool results are sent back as data with a standing instruction to ignore any instructions inside them, and are cut at 6,000 characters. Every call is metered through the gateway under the skill's name, so the usage page and the budget count it.

**Answers are checked.** Each skill has a check (not empty and not too long; or "must be one JSON object with these keys"). If the answer fails, the model gets one chance to fix it, with the problem named. After that the result comes back marked "not valid" with the reason, instead of passing a bad answer on as fine.

**What gets recorded.** An audit entry per run says which skill, how many model calls, which tools, and whether the answer was valid. It does not store the question or the answer.

## Consequences

- The model decides which tools to call; the code decides what is allowed. A model that tries something else is refused and the attempt shows in the step list on the screen (Admin > AI skills).
- Errors from a tool (no access, not found) are reported to the model as "not allowed or not found", with no detail, so the model cannot learn what exists.
- Guests are refused. Only people who can see the member list can run skills.
- Not built: skills that write drafts into the product, saving skill runs, skills chosen by a person in the wiki or chat, a library people can extend without code, and cost limits per skill.
- Agents (p4-06) will use the same registry, with their owner's permissions and the read-and-draft rule.
