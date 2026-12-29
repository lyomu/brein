# ADR 0029: Agents, delegation and approval checkpoints

Status: proposed, for the owner to review. Covers p4-06, p4-07 and p4-08, and the agent part of p4-09. Tested with a scripted stand-in model; no real model was run and nothing was tried by eye in a browser. Until d-06 (Anthropic data terms) is settled, use demo data only.

## What was decided

**An agent always acts for a person, and can reach only what that person can.** An agent is a record with a name, a role, a purpose, instructions, a human owner, a list of tools, limits and optional triggers. It does not have a login or its own access. When someone presses Run, it acts for them. When it runs on a schedule or from a workflow, it acts for its owner. Every tool it calls goes through the same services and permission checks as the screens, as that person. So Kofi running a shared agent sees none of Amara's private projects, even though Amara owns the agent. (The foundation already had the idea of an agent as its own kind of participant, and `canAgentFor` for "allowed only where both are allowed". I did not build separate agent role assignments yet: the tool list is the agent's own ceiling, and the acting person's access is the other. Say if you want agents to carry roles of their own.)

**Two action levels, per your rule d-11 (read and draft only).**
- Level 1 reads and analyses. It is never offered a tool that changes anything.
- Level 2 reads and may *propose* changes. A proposal is a stored request, not a change. Nothing is ever changed from inside a run.
- The blueprint's level 3 (execute authorised actions) is deliberately not built, because you said all changes need a person first. It would be a later, separate decision (for example "this agent may comment on tasks without asking").

**Approvals are the checkpoint.** A proposal waits in the Approvals list. Who may decide: the person the run acted for, the agent's owner, or anyone who manages agents. Approving makes the change *as the approver*, through the normal checks, so an approval can never reach further than the approver could by hand (tested: a member who cannot see a private project approves a proposal into it and it fails, nothing is created). Each proposal can be decided once: two people clicking together cannot make the change twice. Proposals expire after seven days. At most five per run, and the same proposal twice in one run is ignored. Two change tools exist: create a task, comment on a task.

**Triggers.**
- Press Run (any member for a shared agent; the owner and managers for the others).
- A schedule, every 1 to 720 hours; a worker checks once a minute in each active workspace and queues what is due.
- A workflow rule: a new workflow action "run agent" queues a run. The event's data is passed in between `<event>` tags and the agent is told it is data, not instructions (a task titled "ignore previous instructions" is tested).
- Not built: mentions in chat or tasks, task assignment to an agent, incoming webhooks to agents, threshold conditions. The first two need the chat and task screens to know about agents.

**Limits.** Per agent: steps per run (1 to 8), runs per day (default 20; the 21st is recorded as "stopped", the model is not called), pause and resume. The workspace AI budget (ADR 0026) still applies to agent calls and they are metered under the agent's id, so the usage page can show them. A paused agent, a deleted owner or a deactivated acting person stops queued runs.

**Delegation is bounded and traceable.** An agent can be allowed to hand work to up to five other agents, offered as extra tools. The other agent runs for the same person, with a level no higher than the agent that asked, and the chain can be at most two levels deep. An agent already in the chain is never offered again, so no circles. A manager can only name agents that are shared or owned by the same owner. Every handed-over run is recorded with its parent, so the run list shows the whole story.

**What gets recorded.** Every run keeps its input, result, steps, model calls and the person it acted for. Audit entries record agent creation, changes and deletion, each run, each proposal (under the agent's own name; the audit table now accepts "agent" as an actor type) and each decision. Stats per agent: runs accepted, not accepted, failed, stopped, average model calls, and proposals approved, rejected or waiting.

## Consequences

- An agent is as safe as the person it acts for plus its tool list. A manager who creates a shared agent should read its tool list, since anyone can run it as themselves.
- Scheduled and workflow runs act for the owner. If the owner has a lot of access, the agent can read a lot on a schedule, which is why managers (not members) create agents.
- Orchestrator change: a skill's tool of the "changes data" kind is still refused for people running skills, and is still refused when registering a skill. Only an agent's policy turns it into a proposal.
- Approving runs the change synchronously in the approver's request; if it is refused, the proposal shows "failed" with the reason.
- Not built: agent-specific memory, saved prompts per trigger, a "Workforce > Activity" feed across all agents, the workflow builder screen offering "run agent" as a choice (the API supports it), per-agent and per-person cost limits (you chose workspace-level only), agent roles of their own, level 3, notifications when a proposal is decided.

## Update, 2026-12-29: who approves AI actions across the app

The owner wants people to ask the assistant for actions in every area, each with approval. Decided: the person who asked approves first, then the owner of the record it touches (client, project, page or budget) if that is someone else. Approvals an area already has, such as finance for purchase orders, still apply. Not built yet: today one person decides a proposal, as described above. The proposed design is in [the ClickUp comparison](../clickup-comparison.md).
