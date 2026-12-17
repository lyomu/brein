# 00 · Vision & Positioning

**Status:** Proposed

## One line

Company Brain is the operating system a company runs on. People, work, knowledge, decisions and AI agents live in one connected model, so the company can understand itself and act.

## The problem

Startups and SMBs run on 8–15 disconnected tools: a wiki, a task tracker, a sprint tool, a calendar, chat, an HR tool, a CRM, spreadsheets for budgets. Each holds a fragment, and none knows how the fragments relate. As a result:

- Nobody can answer "what's actually going on?" without asking around.
- Decisions get lost in chat. The work that should follow a decision is disconnected from it.
- AI assistants bolted onto each tool only see that tool's slice, so their answers are shallow or wrong.
- Every new hire, and every AI agent, has to be manually wired into a dozen systems.

## The bet

The **connected data model** is the product. Each module (tasks, docs, people, calendar, finance…) is a view onto shared entities with explicit relationships. That gives two things fragmented tools can't easily copy:

1. **AI that understands the company.** Answers draw on projects, people, docs, decisions and history together, every claim is cited, and nothing the asker isn't allowed to see is used.
2. **AI agents as governed workers.** An agent is a first-class participant with an identity, an owner, a role, scoped permissions, triggers, limits and a full audit trail. It is not a chatbot with someone's login.

## Who it's for

**Primary market at launch:** global startups and SMBs (5–250 people), English-speaking, already paying for several SaaS tools and frustrated by the sprawl.

**Primary buyer:** founder, CEO or COO. They feel the fragmentation most and own the tool budget.

**Daily users:** team leads, project managers and employees. If they don't prefer it to their current tools, the buyer's intent doesn't matter.

**Enterprise:** supported by the architecture from day one (tenancy, audit, SSO-ready identity, data residency-ready storage). It is not the go-to-market focus at launch.

## Positioning

| | Notion | Linear / Jira | ClickUp | **Company Brain** |
|---|---|---|---|---|
| Center of gravity | Documents | Issues | Tasks | **The company itself** (people, work, knowledge, decisions) |
| AI scope | Workspace content | Issues | Workspace + connected apps | **Whole company model, permission-aware, cited** |
| Agents | Assistants | Limited | "Super agents" | **Governed workers: identity, owner, scoped grants, approvals, audit, cost** |
| People / org | Minimal | Minimal | Minimal | **First-class (org chart, roles, lifecycle, capacity)** |

**Main competitive reference:** ClickUp Brain² (see reference blueprint §18). Feature parity alone won't win. The differentiators are the connected model, permission-correct intelligence, and governed agents.

## Product principles

These are trimmed from the blueprint. Each one should be usable to settle a real disagreement.

1. **One model, many views.** A new feature extends the shared model or adds a view onto it. It never creates a private silo.
2. **Permissions before intelligence.** Information is filtered by what the asker (human or agent) may see *before* it reaches a model. No exceptions, no "we'll filter the answer afterwards".
3. **Cite or don't claim.** AI answers about the company link to the records they came from.
4. **Propose by default, execute by grant.** AI drafts freely. It changes things only within explicit scopes, and consequential changes go through approval rules.
5. **Configurable, not custom-coded.** Statuses, fields, workflows and views are configuration. If two customers would need a code change, the design is wrong.
6. **Integrate where incumbents are entrenched.** Be excellent at connecting to Slack, Google, Microsoft and GitHub. Native equivalents must be good enough to replace them, but we never force a switch.
7. **Costs are visible.** AI usage and agent cost are shown to customers, never hidden.
8. **Calm UI.** Compact navigation, role-aware home screens, and one command centre. Breadth of features must not turn into a crowded sidebar.

## Success

**North-star metric:** the share of a customer's organisational work coordinated and completed through Company Brain. Proxy: weekly active users ÷ seats, multiplied by the share of active projects whose tasks live in Company Brain.

Supporting signals: time-to-answer for "what's the status of X", AI answer citation accuracy, agent task success and intervention rates, number of tools the customer retires.
