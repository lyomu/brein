# Company Brain — Product Blueprint

Dec 16, 2026 · @Gideon Lyomu

**Product vision, functional scope and technical architecture.** Working blueprint: a compilation of ideas, not a final authority.

|  |  |
| --- | --- |
| **Category** | AI-native company operating system |
| **Positioning** | The AI-native operating system for modern organisations |
| **Deployment** | Cloud SaaS (multi-tenant, all organisations on one shared address) or, on the Enterprise edition, self-hosted on the customer's servers |
| **Target market** | Small and medium-sized businesses and enterprises |
| **AI strategy** | A core platform capability, embedded throughout the product |

## 1. Executive summary

### The core goal

Company Brain combines three things in one product, on one shared data model:

1. **A wiki,** with Notion's capabilities: pages, a rich editor and team knowledge.
2. **Project and task management,** with the capabilities of Jira, Linear and Asana.
3. **A brain** that understands the whole organisation (its docs, work, people and decisions) and acts on it: answering with sources, drafting documents, turning docs into tasks and flagging risks.

The links between these three are the product: a spec that creates its own tasks, a task that knows the doc and decision it came from, and a brain that reasons across all of them.

HR, finance, CRM, service desk, assets, calendar and chat all stay in scope. They are built on the same model, so the brain understands them too.

### Overview

Company Brain brings an organisation's people, work, knowledge, communication, resources and operational processes into one connected environment.

It combines capabilities usually spread across Notion, Linear, ClickUp, Asana, Jira, Google Calendar and collaboration suites. The goal is not to reproduce them as separate modules. It is to connect the underlying organisational information and workflows, so people and AI workers can coordinate work across the organisation.

The platform has three interconnected operating layers:

1. **Company Operations:** the tools humans use to run the organisation.
2. **Company Intelligence:** the knowledge, context, memory and reasoning that help the organisation understand itself.
3. **AI Workforce:** AI agents that perform authorised work alongside human employees.

It should serve smaller organisations that need a straightforward, configurable workspace, and large enterprises that need advanced governance, security, integrations and deployment controls.

### 1.1 Vision

Create a unified operating environment where an organisation's people, knowledge, work and systems are connected, understood and continuously improved.

### 1.2 Mission

Eliminate fragmented company information, disconnected applications, repetitive administration and operational blind spots by providing one intelligent platform for organisational work.

### 1.3 Product promise

Company Brain should help an organisation:

- Know what is happening across the company.
- Find reliable information without searching disconnected applications.
- Turn goals and decisions into coordinated work.
- Understand who is responsible for what.
- Identify risks, bottlenecks and capacity issues early.
- Automate repetitive processes with appropriate oversight.
- Give employees and AI agents a shared, permission-aware operating environment.

### 1.4 Product principles

| Principle | Meaning |
| --- | --- |
| **AI-native** | AI is part of the platform's foundation, not an isolated chatbot. |
| **Connected by design** | People, projects, tasks, documents, meetings and decisions have explicit relationships. |
| **Modular** | Organisations enable the capabilities they need without fragmenting the underlying data model. |
| **Configurable** | Workflows, fields, statuses, views and permissions adapt to different departments. |
| **Permission-aware** | People and agents only access and act on information they are authorised to use. |
| **Contextual** | AI responses and actions use relevant organisational context and identify their sources. |
| **Action-oriented** | The platform helps move from information to decisions and completed work. |
| **Transparent** | AI actions, sources, approvals, usage and costs are inspectable. |
| **Scalable** | The same foundation supports SMB and enterprise needs. |
| **Open** | Integrations and provider-neutral AI infrastructure reduce lock-in. |

## 2. Market and customer scope

### 2.1 Target customers

Company Brain serves both SMBs and enterprises from one shared platform foundation, with configurable editions and governance levels.

| Segment | Indicative size | Primary needs |
| --- | --- | --- |
| Starter | 5–25 employees | Central workspace, people directory, tasks, documents, calendar and basic AI |
| Growth | 25–250 employees | Multiple teams, projects, workflows, reporting, integrations and AI agents |
| Enterprise | 250+ employees | Complex structures, advanced permissions, SSO, audit, compliance, data governance and deployment options |

These are planning segments, not final commercial thresholds or pricing commitments.

### 2.2 Core personas

| Persona | Focus |
| --- | --- |
| CEO / Founder | Company performance, priorities, decisions, risks and executive reporting |
| COO | Operational health, processes, capacity, approvals and cross-department coordination |
| Department Head | Team priorities, workload, delivery and departmental performance |
| Project Manager | Projects, milestones, dependencies, risks, resources and reporting |
| Team Lead | Task allocation, team capacity, blockers and delivery |
| HR Manager | Employee records, onboarding, leave, performance and people operations |
| Finance / Operations Manager | Budgets, expenses, procurement and approvals |
| IT / Workspace Administrator | Access, integrations, configuration, security and governance |
| Employee | Assigned work, documents, communication, calendar, requests and personal AI assistance |
| External Collaborator | Limited access to selected projects, documents or requests |
| AI Agent | A governed non-human participant with a defined identity, role, tools and permissions |

### 2.3 Product editions

The product should be commercially configurable rather than technically split into unrelated products.

- **Starter:** core organisation, knowledge, work management, calendar and basic AI assistance.
- **Growth:** advanced workflows, reporting, integrations, team management and AI workforce capabilities.
- **Enterprise:** advanced governance, SSO/SCIM, audit, retention, data residency, dedicated infrastructure and self-hosted installation.

Final packaging, limits and pricing require separate validation.

## 3. Product architecture: three operating layers

| Company Operations | Company Intelligence | AI Workforce |
| --- | --- | --- |
| The tools employees and managers use to run the organisation | An authorised understanding of the organisation | AI agents that perform defined work |
| Organisation and people management | Company-wide and connected-app search | Agent directory and profiles |
| Projects, portfolios and tasks | Company memory | Agent creation and configuration |
| Knowledge and documents | Context assembly | Roles and responsibilities |
| Communication and meetings | Knowledge graph and relationship discovery | Skills and reusable capabilities |
| Calendar and scheduling | Research and synthesis | Knowledge-source assignment |
| Resources and assets | Decision and project intelligence | Tool and integration permissions |
| Workflows, forms and approvals | Workload and operational intelligence | Event triggers and schedules |
| Finance administration | Risk and anomaly detection | Multi-agent handoffs and delegation |
| Lightweight CRM | Source attribution and evidence | Human approval checkpoints |
| Reporting and administration | Executive and departmental insights | Agent memory |
|  |  | Activity logs and execution history |
|  |  | Performance and cost analytics |

Humans and AI agents are represented as distinct types of organisational participant. Agents must never silently inherit the permissions of a human manager.

## 4. Functional product scope

The product is organised into six functional domains. The AI capabilities in section 5 operate across all of them.

### 4.1 Organisation and people

**Organisation structure**

- Multiple organisations and business units within a tenant.
- Subsidiaries, departments, teams and locations.
- Reporting lines, organisational hierarchy and visual org charts.
- Department and team ownership.
- Organisation-wide policies and attributes.
- Configurable roles and responsibilities.
- Historical organisational changes.

**People directory**

- Employee profiles and contact details.
- Job titles, departments, teams and managers.
- Skills, competencies and areas of expertise.
- Employment type and status.
- Employee documents and relevant records.
- Employee history and role changes.
- Searchable directory, team membership and project participation.

**Employee lifecycle**

- Onboarding and offboarding workflows and checklists.
- Leave requests and balances, subject to configured policy.
- Employee self-service.
- Performance objectives, reviews and one-to-one records.
- Development and skills tracking.
- Employee history and change records.

**Identity distinction.** The platform must distinguish between:

| Concept | Meaning |
| --- | --- |
| `user` | A login identity that authenticates to the platform |
| `employee_profile` | An organisational record about an employee |
| `membership` | A user's relationship with a tenant or organisation |
| `external_collaborator` | A client, contractor, guest or partner who may not be an employee |

One person may take part in multiple teams, departments or projects, with a different role in each.

### 4.2 Work and execution

**Projects and portfolios**

- Project creation and templates.
- Owner, sponsor and participating teams.
- Portfolio and programme management.
- Objectives, expected outcomes, deliverables and milestones.
- Roadmaps, timelines, dependencies and critical paths.
- Project budgets and resource allocations.
- Risks, issues and decisions.
- Health, progress and status reports.
- Retrospectives and lessons learned.
- Project-level documents and discussions.

**Tasks and issues**

- Tasks, subtasks and nested work items.
- Assignment to people or authorised agents.
- Priorities, statuses, due dates and recurring tasks.
- Dependencies and blockers.
- Checklists and acceptance criteria.
- Estimates and time logging.
- Attachments, comments and mentions.
- Labels and custom fields.
- Templates and bulk actions.
- Task history and audit trail.
- Configurable list, board, calendar and timeline views.

**Software development workflows**

- Epics, user stories, and product and engineering backlogs.
- Sprints and iterations.
- Bugs and technical issues.
- Releases and deployment references.
- GitHub and GitLab integrations, with pull request, commit and deployment links.

Each department configures workflows that fit its work. Engineering may use sprints and backlogs, marketing campaign workflows, operations checklists and approvals.

**Goals and OKRs**

- Company, department, team and individual objectives.
- Key results and measurable targets.
- Alignment between goals, projects and tasks.
- Progress updates and check-ins.
- Goal ownership and history.
- Performance dashboards.

### 4.3 Knowledge and collaboration

**Knowledge management**

- Company wiki, knowledge base, and department and team workspaces.
- Nested pages and folders.
- Rich-text editor with collaborative editing.
- Tables and structured databases.
- Document templates, file attachments and previews.
- Version history, permissions and sharing.
- Comments, mentions and review workflows.
- Full-text and semantic search.
- AI summaries and knowledge extraction.
- Document ownership and review dates.
- Knowledge freshness and duplication checks.

**Communication**

- Direct messages and group conversations.
- Team, department and project channels.
- Threads and replies.
- File attachments, reactions and mentions.
- Announcements.
- Searchable communication history.
- Notification preferences and controls.
- Optional Slack and Microsoft Teams integration: connect, sync and index external channels alongside native chat.

**Meetings and decisions**

- Meeting scheduling, agendas and templates.
- Meeting notes, transcription and summaries.
- Action-item extraction and follow-up tasks.
- Decisions and their rationale.
- Recurring meetings.
- Meeting history linked to projects, people and decisions.

A decision register should show what was decided, by whom, when, why, and what work followed.

### 4.4 Time and resources

**Calendar and scheduling**

- Personal, team, department, project and organisation-wide calendars.
- Events, deadlines, milestones and recurring events.
- Meeting scheduling and availability.
- Leave calendars.
- Room and resource booking.
- External calendar synchronisation.
- AI-assisted time-blocking.
- Conflict detection and schedule suggestions.

**Workload and capacity**

- Employee capacity and team workload distribution.
- Project resource allocation.
- Workload and availability views.
- Over-allocation warnings and capacity planning.
- Time estimates versus actual time.
- AI-supported workload recommendations.

**Assets and licences**

- Equipment and asset register, with assignment to employees or teams.
- Asset history, condition and maintenance schedules.
- Software licences and subscriptions, with renewal and expiry reminders.
- Procurement requests.
- Resource allocation records.

**Budget and expenditure administration**

- Department and project budgets.
- Expense requests and purchase approvals.
- Budget utilisation and cost centres.
- Spending summaries and alerts.

This is operational finance administration, not necessarily a replacement for a full accounting system.

### 4.5 Business operations

**Workflow automation**

- Visual workflow builder.
- Triggers, conditions and actions, with branching and approval steps.
- Scheduled and event-based workflows.
- Notifications and assignments.
- Webhooks and integration actions.
- Execution history, retries and error handling.
- Versioning and ownership.
- Permissions for workflow creation and execution.

**Forms and service desk**

- Configurable forms.
- HR, IT support, leave, procurement, access and general service requests.
- Ticket assignment and statuses.
- Priority and SLA tracking.
- Escalations and notifications.
- Request history and reporting.

**Lightweight CRM and stakeholder management**

- Customer and organisation records.
- Contacts and stakeholders.
- Leads and opportunities.
- Ownership and assignment.
- Communication history.
- Contracts and related documents.
- Customer onboarding.
- Follow-up tasks and reminders.

**Finance administration**

- Vendor and supplier records.
- Purchase orders.
- Expense and invoice tracking.
- Approval workflows.
- Cost centres and department expenditure.
- Budget summaries and exports.

The product should integrate with accounting and payment systems rather than replace them in the initial scope.

### 4.6 Intelligence and insights

**Reporting**

- Executive, department, project and portfolio dashboards.
- Workload and capacity reports.
- Budget and expenditure reports.
- Goal and OKR reporting.
- Custom and scheduled reports.
- Data exports.

**Organisational intelligence**

- Project delivery and delay indicators.
- Workload imbalance and bottleneck detection.
- Overdue decisions and approvals.
- Conflicting priorities and missed deadlines.
- Unusual spending patterns.
- Knowledge gaps and stale documentation.
- Cross-team dependency analysis.
- Operational trends and recommendations.

The platform combines deterministic business rules with AI-assisted pattern detection. Predictive machine learning can come later, once enough reliable data exists.

## 5. AI capabilities

AI is a first-class platform capability, available through a central assistant and in context inside the modules where work happens.

### 5.1 AI knowledge manager and search

**Workspace search**

- Natural-language questions across tasks, projects, documents, wikis, comments, messages and meetings.
- Answers grounded in authorised company information.
- Source citations and links to original records.
- Filters by team, project, date, owner and source.
- Search across historical activity where permitted.

**Connected-app search.** Potential integrations: Google Drive and Google Workspace, Microsoft 365 and OneDrive, GitHub and GitLab, Figma, Slack and Microsoft Teams, HubSpot and Salesforce, Dropbox and other document stores, and MCP-compatible services and tools. Connected search must respect each connected service's permissions and access scopes. Indexing, caching and retention rules must be explicit.

**Web and deep research**

- Live web research and multi-step research tasks.
- Research summaries and reports, with source lists and citations.
- Findings linked to projects, documents and decisions.

**Persistent company memory**

| Memory type | Holds |
| --- | --- |
| Explicit | Policies, documents, decisions and facts deliberately recorded |
| Operational | Projects, tasks, events, changes and work history |
| Conversational | Relevant information from authorised conversations |
| Procedural | Recurring processes and how work is performed |
| Historical | Previous states, decisions, outcomes and lessons learned |

Memory must support permissions, source attribution, retention, correction and deletion. It must not become indiscriminate storage of all company conversations.

**Knowledge maintenance**

- Identify duplicate documents.
- Detect outdated policies and pages, and flag documents that need review.
- Suggest updates based on changed tasks, processes or decisions.
- Identify undocumented recurring processes.
- Recommend links between related knowledge.

### 5.2 AI project manager and automation

- Generate project plans from briefs and goals; break goals into tasks and subtasks.
- Suggest owners, timelines and task priorities.
- Summarise projects and task discussions.
- Generate daily and weekly standups, and draft status reports.
- Identify blockers, dependencies, overdue work and delivery risks.
- Recommend assignments based on skills, role and workload.
- Suggest calendar time blocks and find mutually available meeting times.
- Populate AI-assisted custom fields.
- Generate dashboard cards from authorised workspace data.

Recommendations explain the information they used and stay reviewable. Automatic reassignment, deadline changes and other consequential changes follow configured approval rules.

### 5.3 AI writer and creation studio

**Writing and editing**

- Draft SOPs, policies, project briefs and plans.
- Draft emails, announcements, and campaign and marketing content.
- Rewrite for tone and audience; summarise and improve documents.
- Grammar and clarity assistance.
- Translation and localisation.
- Generate meeting agendas and reports.

**AI-generated artifacts.** From a prompt and authorised workspace data, generate presentations and slide decks, dashboards, trackers, calculators, interactive reports, mini-applications, forms and templates, spreadsheets with formulas, and data analysis and visualisations. Artifacts are shareable, versioned and governed by the same permissions as the underlying information.

**Media generation.** Potentially image generation in documents and workspaces, video generation from approved storyboards, and other media through connected providers. Introduce these according to user demand, provider capability, cost and licensing requirements.

### 5.4 Autonomous agents and AI workforce

**Agent types**

| Type | What it does |
| --- | --- |
| Specialist | Performs a defined role or recurring set of tasks |
| Autopilot | Monitors specified events, lists or channels and executes constrained rules |
| Ambient-answer | Answers recurring questions using verified organisational knowledge |
| Orchestrator | Coordinates work across multiple specialist agents, subject to permissions |

**Agent triggers:** user @mention, task assignment, workflow event, project or task status change, scheduled execution, incoming form or service request, approved external webhook, or a threshold or condition being met.

**Agent configuration.** Each agent has:

- Name, identity, role and purpose.
- Responsibilities and boundaries.
- A human owner or manager.
- Knowledge sources, skills and tools.
- Access permissions.
- Trigger configuration.
- Execution limits and approval requirements.
- Memory configuration.
- Performance and cost limits.
- Audit and activity history.

**Multi-agent coordination.** Agents can:

- Delegate work to another authorised agent.
- Request information from another agent.
- Pass structured outputs and context.
- Report progress to a human owner.
- Escalate uncertainty or blocked work.
- Stop when permissions or approval requirements prevent progress.

Agent-to-agent communication must be traceable and bounded. Agents must not grant themselves new permissions.

**Example AI roles** (illustrative, not preconfigured agents that already exist)

| Agent | Responsibilities |
| --- | --- |
| Project Coordinator | Monitor milestones, identify delays and follow up with owners |
| HR Assistant | Support onboarding, leave workflows and employee documentation |
| Business Analyst | Analyse performance and prepare management reports |
| Customer Support Agent | Classify requests, draft responses and escalate complex issues |
| Knowledge Manager | Identify stale documentation and suggest knowledge improvements |
| Operations Coordinator | Monitor approvals, recurring processes and operational exceptions |
| Engineering Assistant | Summarise development activity and coordinate authorised engineering workflows |

### 5.5 Meetings, voice and desktop interaction

**AI meeting intelligence**

- Meeting recording where legally and organisationally permitted.
- Transcription and summaries.
- Speaker identification where supported and appropriate.
- Decision and action-item extraction.
- Linked tasks created after review or by configured rules.
- Searchable meeting history.

**Voice interaction**

- Speech-to-text dictation.
- Voice commands to search company information.
- Draft tasks, messages and form entries from speech.
- Recognition of people, project names and configured vocabulary.
- Confirmation of consequential actions before execution.

**Desktop companion.** A future desktop companion could offer global AI access, voice and dictation hotkeys, contextual search, quick capture, notifications and approvals, and access to permitted connected applications. It is a later capability and should not delay the core web platform.

### 5.6 Multi-model AI

The platform supports multiple AI providers (OpenAI, Anthropic, Google and other compatible providers) through a provider-neutral model gateway, with:

- User-selected models where permitted.
- Automatic model routing by task, and fallback between providers.
- A model capability registry.
- Cost and latency monitoring.
- Tenant-level provider policies.
- Data-processing and retention controls.

No provider's zero-data-retention or privacy terms are assumed to apply automatically. Each provider's contractual terms and technical configuration must be verified.

## 6. AI platform architecture

The AI platform is a shared foundation, not logic duplicated inside individual modules.

### 6.1 Core AI subsystems

| Subsystem | Responsibility |
| --- | --- |
| **Company Memory** | Stores and retrieves authorised organisational knowledge: explicit, operational, conversational, procedural and historical memory. |
| **Context Engine** | Builds relevant context from relationships among people, departments and teams, projects and portfolios, tasks and issues, documents, meetings and decisions, calendar events, workflows and approvals, customers and stakeholders, and agents and their activity. It enforces permissions before any information reaches a model. |
| **AI Orchestrator** | Model selection and routing, provider fallback, prompt and instruction management, context assembly, tool selection, agent routing, cost and latency controls, output validation, permission checks, and safety and approval policies. |
| **Agent Runtime** | Agent identity and configuration, execution sessions, tool invocation, state and handoffs, timeouts and retry policies, execution limits, approval checkpoints and audit logs. |
| **Intelligence Engine** | Combines business rules, event data and AI-assisted analysis to find trends, risks, anomalies and opportunities. |
| **Skills Registry** | A library of reusable capabilities that agents and assistants invoke, each with documented inputs, outputs, permissions and execution boundaries. |
| **Tool Registry** | A controlled catalogue of internal and external actions available to AI. Each tool defines its permissions, input schema, side effects and approval requirements. |

### 6.2 AI action levels

| Level | Capability | Governance |
| --- | --- | --- |
| 1. Read and analyse | Search, retrieve, summarise and report | Normal access permissions enforced |
| 2. Propose and prepare | Draft tasks, schedules, messages, workflows and updates | Human review before consequential changes |
| 3. Execute authorised actions | Update statuses, assign work, schedule events and trigger approved workflows | Explicit scopes, audit logs and configured approvals |

The platform must never let an AI model bypass application permissions or call tools outside its authorised scope.

## 7. User experience and navigation

### 7.1 Design system

Company Brain's components are built on **shadcn/ui** (Radix primitives, Tailwind v4), styled with the design tokens of the **content-engine** project (colours, radii, spacing and component styling), so the product keeps content-engine's look. The typeface is [Instrument Sans](https://fonts.google.com/specimen/Instrument+Sans) for both display and body text, replacing content-engine's Cal Sans. Text is capped at 12px: the scale is 10, 11 and 12px, and hierarchy comes from weight and colour rather than size. The one exception is the wiki's page title (40px) and in-page headings (24, 20, 16 and 14px), recorded in ADR 0013. The default text weight is medium (500). Icons are Material Symbols Sharp at a light weight, sized to their optical size. The sidebar sits on the same surface as the page, and the dark theme uses neutral greys.

- shadcn components are copied into `packages/design-system` and owned there, not installed as a dependency.
- content-engine's tokens are mapped onto shadcn's CSS variables; components are adjusted to match content-engine's styling.
- content-engine components that shadcn lacks (such as StatusChip, MetricCard, AIGeneratingState and ConfidenceIndicator) are ported onto the same base.
- Fonts are self-hosted, as content-engine does, so the CSP can keep `font-src 'self'` and self-hosted installs need no external CDN.

### 7.2 Navigation principles

- Keep the global navigation compact; avoid a long, crowded sidebar.
- Use contextual sub-navigation inside modules.
- Layout: an icon rail holds the 11 global areas, with a Create button above and invite, help and the account menu below. Beside it, a panel shows the current area's own navigation, with personal items first and team groups that collapse. A workspace menu at the top of the panel holds organisation settings, invitations, upgrades and switching between accounts and organisations.
- Use reusable components and consistent interaction patterns.
- Allow role-specific dashboards.
- Make the universal AI command centre reachable everywhere in the application.
- Avoid hardcoded module sections, statuses and custom fields where configuration is needed.

### 7.3 Proposed global navigation

1. Overview
2. Work
3. People
4. Knowledge
5. Calendar
6. Communication
7. Operations
8. Insights
9. Company AI
10. AI Workforce
11. Administration

Company AI and AI Workforce are prominent platform areas. Contextual AI actions also appear inside every other module.

### 7.4 Role-specific dashboards

| Dashboard | Shows |
| --- | --- |
| Executive | Company objectives and performance, portfolio health, department performance, major risks and blockers, pending executive decisions, budget overview, AI-generated executive briefing |
| Manager | Department goals, team workload and capacity, project progress, overdue tasks, approvals and requests, team updates and risks |
| Project manager | Milestones, tasks and dependencies, project risks, team capacity, decisions and blockers, status reporting |
| Employee | My tasks and priorities, calendar and focus time, team updates, assigned projects, requests and approvals, relevant knowledge, personal AI assistant |
| HR | Employee lifecycle activity, onboarding and offboarding, leave requests, open HR requests, employee documentation, people metrics and alerts |

### 7.5 Universal command centre

A persistent entry point lets users:

- Ask questions and search company knowledge.
- Create tasks and documents.
- Summarise a project or meeting.
- Generate a report.
- Invoke an authorised agent.
- Prepare or execute an approved action.
- Use voice input where supported.

The interface always makes clear whether the AI is answering, drafting, waiting for approval or executing.

## 8. Technical architecture

### 8.1 Recommended technology stack

| Layer | Recommended technology | Purpose |
| --- | --- | --- |
| Web application | Next.js | Main browser experience |
| Mobile application | Flutter | Cross-platform mobile, after the web app (web-first; technology confirmed then) |
| Backend | Java with Spring Boot | API and business logic |
| Realtime | Elixir / Phoenix | Sockets for chat, presence and live updates (pattern from the sales-dashboard chat service) |
| Primary database | PostgreSQL | Transactional and relational data |
| Vector search | pgvector | Semantic retrieval, initially |
| Cache and queues | Redis | Cache, ephemeral state and queue support |
| File storage | S3-compatible object storage | Documents and attachments |
| Search | PostgreSQL full-text, initially | Search before adding a dedicated search cluster |
| Containers | Docker | Consistent deployment |
| AI integration | Provider-neutral adapters | Model gateway and orchestration |
| AI observability | Langfuse or equivalent | Tracing, evaluation and usage monitoring |

These choices should be validated against team capability, cost and deployment constraints.

**Backend language.** Java with Spring Boot runs the API and business logic. Spring Security enforces authentication and authorisation on every request, and Spring Modulith keeps the modular monolith's domain boundaries explicit and testable. The web app's TypeScript client and types are generated from the API's OpenAPI specification, so the two sides stay in sync without hand-written duplicates. Security still rests on tenancy, authorisation and validation design, not on the language choice.

**Realtime chat.** An Elixir (Phoenix) service handles chat sockets only. The Java API owns all data and writes, sends events to Elixir over Redis, and issues short-lived tokens that sockets verify. Access changes take effect when a token expires and the client reconnects.

### 8.2 Architecture style

Start with a **modular monolith**, not microservices. It should provide:

- Clear domain boundaries and module-owned business logic.
- Explicit API and service contracts.
- Controlled database access.
- Domain events between modules.
- Independent testing of module boundaries.
- A path to extract services later if scaling or deployment needs justify it.

Avoid premature distributed-system complexity.

### 8.3 Frontend repository structure

```text
company-brain/
├── apps/
│   ├── web/
│   └── mobile/
├── packages/
│   ├── design-system/
│   ├── shared-types/
│   ├── api-client/
│   ├── permissions/
│   ├── editor/
│   └── utilities/
├── modules/
│   ├── organisation/  people/  projects/  tasks/
│   ├── knowledge/  calendar/  communication/  meetings/
│   ├── workflows/  finance/  resources/  crm/
│   └── analytics/  ai/
└── infrastructure/
```

Monorepo tooling and module packaging are chosen during implementation planning.

### 8.4 Backend repository structure

```text
company-brain-api/                 (Java, Spring Boot, Spring Modulith)
├── src/main/java/com/companybrain/
│   ├── core/
│   │   ├── authentication/  authorization/  tenancy/
│   │   ├── audit/  events/  notifications/
│   │   └── integrations/
│   ├── modules/
│   │   ├── organisation/  people/  projects/  tasks/
│   │   ├── knowledge/  calendar/  communication/  meetings/
│   │   ├── workflows/  finance/  resources/  crm/
│   │   └── analytics/  ai/
│   ├── shared/
│   ├── jobs/
│   └── CompanyBrainApplication.java
├── src/main/resources/db/migration/
└── src/test/java/

company-brain-chat/                (Elixir, Phoenix: chat sockets only)
```

### 8.5 API approach

An API-first REST architecture with versioned endpoints, and consistent pagination, filtering, validation, error formats and documentation. Example endpoint groups:

```text
/api/v1/organisations   /api/v1/people      /api/v1/departments
/api/v1/projects        /api/v1/tasks       /api/v1/knowledge
/api/v1/calendar        /api/v1/meetings    /api/v1/workflows
/api/v1/ai              /api/v1/agents      /api/v1/analytics
/api/v1/integrations
```

## 9. Data model and domain boundaries

The data model is relational and explicit. A logical knowledge graph can be built over PostgreSQL at first; a separate graph database is not needed at the start.

### 9.1 Entity groups

| Domain | Example entities |
| --- | --- |
| Tenancy | tenants, subscriptions, plans |
| Organisation | organisations, business\_units, departments, teams, locations |
| Identity | users, employee\_profiles, memberships |
| Security | roles, permissions, role\_assignments, access\_requests |
| Projects | projects, portfolios, milestones, deliverables |
| Tasks | tasks, issues, dependencies, checklists, time\_entries |
| Knowledge | documents, pages, folders, versions |
| Communication | channels, messages, comments, reactions |
| Calendar | events, attendees, availability, resource\_bookings |
| Meetings | meetings, transcripts, decisions, action\_items |
| Workflows | workflows, triggers, executions, approvals |
| Finance | budgets, expenses, vendors, purchase\_orders |
| Resources | assets, allocations, licences, subscriptions |
| CRM | customers, contacts, opportunities, contracts |
| AI | agents, skills, conversations, memory\_records, tool\_runs |
| Analytics | events, metrics, snapshots, reports |
| Platform | audit\_logs, notifications, integrations, webhooks |

### 9.2 Modelling requirements

- Tenant-owned records carry a tenant relationship.
- User accounts are distinct from employee profiles.
- A user may belong to multiple teams and hold multiple roles.
- Roles may be scoped to a tenant, organisation, department, project or resource.
- Important relationships are explicit, not only embedded in unstructured text.
- Historical changes are retained where business and retention policies require.
- Agent identities and permissions are modelled separately from human users.
- AI-generated records keep provenance, the authoring agent or model where appropriate, and links to source context.

## 10. Multi-tenancy, security and enterprise governance

### 10.1 SaaS tenancy model

- Shared application infrastructure.
- Shared PostgreSQL cluster for standard tenants.
- Tenant-scoped records and queries.
- PostgreSQL row-level security as defence in depth.
- Tenant-scoped background jobs, search and vector retrieval.
- Dedicated database or infrastructure as an option for qualifying enterprise customers.

Frontend filtering is never a security boundary.

**Shared address.** Every organisation uses one address, with its name in the path, such as `app.companybrain.com/w/acme`. The server checks that the person is a member of that organisation on every request and socket connection. There are no subdomains per organisation and no custom domains (ADR 0052; until p6-19 is built, the code still uses a subdomain for each organisation).

**Self-hosted installation.** Enterprise customers can run Company Brain on their own servers. It is sold only on the Enterprise edition, but the platform is designed for it from day one: no cloud-specific services, and everything configured rather than hardcoded. Self-hosted and SaaS use one codebase; a self-hosted install is the same application running in single-organisation mode. That requires:

- Packaging as containers (Docker Compose for small installs, Helm for Kubernetes), covering the Java API, the Elixir chat service, PostgreSQL with pgvector, Redis and S3-compatible storage.
- No dependence on any one cloud provider's managed services.
- Database migrations that customers can run safely on upgrade, with a documented upgrade path between versions.
- Licence keys that set the edition, seat count and expiry.
- AI configured per install: the customer's own model-provider keys, or a self-hosted model.
- Integrations (Google, Microsoft, Zoom) registered per install, since OAuth apps are tied to a domain.
- Optional, opt-in telemetry; platform admins have no access to a self-hosted customer's data.

### 10.2 Identity and access

- Secure authentication and multi-factor authentication.
- Role-based access control and resource-level permissions.
- Custom roles and temporary access.
- Access requests and approvals.
- Invitation and deactivation workflows.
- Session and security management.
- SAML/OIDC single sign-on and SCIM provisioning for enterprise.

### 10.3 Data protection and governance

- Encryption in transit and at rest.
- Secure secret and credential storage.
- Audit trails for sensitive activity.
- Data retention policies, and export and deletion workflows.
- Backup and restoration procedures.
- Data residency options where required.
- Integration permission and scope management.
- AI data access and retention controls.
- Monitoring and incident response.

### 10.4 AI-specific security

- Enforce permissions before retrieval and tool execution.
- Never expose one tenant's data to another tenant.
- Prevent agents from escalating their own access.
- Require approval for sensitive or consequential actions.
- Keep immutable or tamper-evident records of important agent activity.
- Track the data sources used to produce answers.
- Apply retention and deletion rules to embeddings, caches and AI memory.
- Treat connected-app permissions as separate scopes that must be verified.
- Give administrators control over models, tools and agent capabilities.

### 10.5 Initial non-functional targets

Proposed targets, to be validated during engineering design:

| Area | Target |
| --- | --- |
| Availability | 99.9% for the mature SaaS service |
| Interactive API latency | p95 below 500 ms for appropriately scoped requests, excluding long-running AI operations |
| Accessibility | WCAG 2.2 AA |
| Backups | Reliable backup and tested restoration |
| Background jobs | Idempotent, with safe retry behaviour |
| Observability | Application, integrations and AI execution |
| Recovery | Defined recovery objectives for enterprise tiers |

### 10.6 Platform administration

A platform admin console, separate from each organisation's own admin settings, lets the Company Brain team run the service. It covers:

- Organisations: create, suspend, delete; names used in links.
- Plans, editions, seat counts, billing status and licence keys for self-hosted installs.
- Feature flags per organisation.
- Usage and AI cost per organisation, model and agent.
- Service health: integrations, background jobs, queues and errors.
- Release and migration status across organisations.

Platform admins sign in through a separate, MFA-only login. They cannot read an organisation's content by default. Support access to an organisation's data requires a time-limited grant from that organisation's admin, and every action is audited and visible to the organisation.

## 11. Events, jobs and automation infrastructure

Domain events connect modules without tightly coupling their implementation. Example events:

```text
task.created              task.assigned             task.completed
project.created           project.milestone_delayed
employee.joined           employee.leave_requested
meeting.completed         decision.recorded         document.updated
approval.pending
agent.execution_started   agent.execution_completed
```

Recommended event processing:

- Transactional outbox pattern.
- A durable queue, or a Redis-backed queue at first, chosen by the delivery guarantees needed.
- Dedicated background workers and scheduled jobs.
- Retry policies with backoff, and dead-letter handling.
- Idempotency keys.
- Execution tracing and audit records.

Avoid Kafka at the start unless measured throughput or architectural needs justify it.

## 12. Integrations and external ecosystem

The platform is integration-first and API-friendly.

| Category | Examples |
| --- | --- |
| Productivity | Google Workspace (Gmail, Calendar, Drive, Meet), Microsoft 365 (Outlook, Calendar, OneDrive, Teams) |
| Communication | Slack, Microsoft Teams |
| Development | GitHub, GitLab |
| Design | Figma |
| Meetings | Zoom, Google Meet, Microsoft Teams |
| Storage | Google Drive, OneDrive, Dropbox |
| CRM | HubSpot, Salesforce |
| Finance | Accounting and expense platforms |
| Messaging | Email and WhatsApp providers |
| AI tools | Model providers and MCP-compatible services |

Integration requirements:

- OAuth where supported, with encrypted credentials.
- Explicit scopes and consent.
- Webhook verification.
- Sync status and health; retry and error visibility.
- Rate-limit handling.
- Disconnect and credential revocation.
- Data mapping and conflict handling.
- Tenant-level integration administration.

## 13. Commercial model and AI economics

A SaaS subscription model is recommended. Potential pricing dimensions:

- Base subscription.
- Number of human seats.
- Optional advanced capabilities.
- AI usage allowances or credits.
- Enterprise governance and deployment options.

Avoid charging separately for every basic module. Core organisational functions should feel like one coherent platform.

### 13.1 AI usage management

Track usage by tenant, user, department, agent, model provider, model, tool execution, embeddings and retrieval, and audio and image generation.

Provide:

- Usage dashboards and cost estimates.
- Budgets, limits and alerts.
- Model-routing controls.
- Per-agent cost visibility.
- Administrative usage policies.

Customers should be able to understand and control AI costs, never have them hidden.

## 14. Roadmap and delivery strategy

Company Brain launches as the full product, every feature in one release. There is no separate MVP. The phases below are the build order, set by dependencies: tenancy and permissions come before modules, and modules before agents act on them. Each phase ends at an internal checkpoint where everything built so far runs end to end.

### Phase 1: Platform foundation

- Tenant and subscription foundation.
- Authentication and identity.
- Organisation structure and people directory.
- Roles and permissions.
- Audit logging and notifications.
- Search foundation.
- Knowledge base.
- Basic AI company assistant with permission-aware retrieval.

### Phase 2: Work management

- Projects and portfolios; tasks and subtasks.
- Configurable views and workflows.
- Dependencies and milestones.
- Issues and engineering workflows.
- Project documents.
- Calendar and events.
- Meetings and action items.
- Goals and workload.

### Phase 3: Collaboration and operations

- Messaging and project discussions.
- Meeting transcription and summaries.
- Decision register.
- Forms and service desk.
- Workflow builder and approvals.
- Core integrations.
- Assets and resources.
- Initial reporting.

### Phase 4: Intelligence and AI workforce

- Persistent company memory and relationship-aware retrieval.
- Agent directory and builder.
- Agent skills and tool registry.
- Scheduled and event-driven agents.
- Human approval checkpoints.
- Proactive alerts; risk and workload intelligence.
- Executive AI briefings.
- Agent performance and cost analytics.

### Phase 5: Enterprise and ecosystem

- SSO and SCIM; advanced governance.
- Retention and data residency controls.
- Finance administration and procurement.
- CRM expansion and advanced BI.
- Dedicated infrastructure options.
- Integration ecosystem.
- Custom application and artifact capabilities.
- Expanded mobile experience.
- Desktop and voice companion.

### 14.1 Indicative planning estimates

Broad planning ranges from the original blueprint, not delivery commitments. They assume a team; a mostly solo build will take considerably longer.

| Workstream | Indicative duration |
| --- | --- |
| Product specification and architecture | 3–4 weeks |
| Core platform foundation | 6–10 weeks |
| Work management | 6–8 weeks |
| Collaboration and operations | 6–10 weeks |
| AI expansion and agents | 6–10 weeks |
| Enterprise hardening | Ongoing |

Actual delivery depends on team size, experience, scope, integrations, design readiness and release quality. Some workstreams can overlap.

## 15. Quality assurance and release governance

Testing is proportionate and targeted during development, with broader validation at integration and release checkpoints.

### 15.1 Test types

- Unit tests for domain logic.
- Integration tests for database and module interactions.
- API and contract tests.
- End-to-end tests for critical user journeys.
- Security and tenant-isolation tests.
- Permission and access-control tests.
- Performance and load tests.
- AI evaluation for groundedness, source accuracy and tool behaviour.
- Accessibility testing.
- Backup and restore validation.

### 15.2 Release gates

Before a production release, validate:

- [ ] Tenant isolation
- [ ] Authentication and authorisation
- [ ] Permission enforcement across APIs, jobs, search and AI
- [ ] Data integrity and migrations
- [ ] Audit coverage for sensitive operations
- [ ] Backup and restoration
- [ ] Critical user journeys
- [ ] Integration failure handling
- [ ] AI tool permission enforcement
- [ ] Agent approval and execution controls

## 16. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Scope becomes too broad | Build in dependency order with internal checkpoints; define acceptance criteria for every module |
| Modules become disconnected | Maintain shared entities, explicit relationships and domain contracts |
| AI produces unsupported answers | Grounded retrieval, source citations and evaluation |
| AI leaks information | Enforce permissions before context assembly and tool execution |
| Agents take unsafe actions | Scoped tools, approval gates, limits and audit trails |
| Infrastructure costs grow | Monitor usage, use queues, and scale components on evidence |
| Product becomes hard to navigate | Compact global navigation and role-aware experiences |
| Customers resist adoption | Integrate with existing systems and make onboarding practical |
| Vendor lock-in | Provider adapters and open integration contracts |
| Enterprise needs arrive too late | Establish security, tenancy and audit foundations early |
| Knowledge becomes stale | Ownership, review dates and knowledge-maintenance workflows |

## 17. Product success metrics

**North-star metric:** the percentage of organisational work successfully coordinated and completed through Company Brain. It captures the platform's value more directly than counting tasks, messages or AI prompts.

Supporting metrics:

- Weekly and monthly active users.
- Percentage of organisational work managed in Company Brain.
- Task completion and cycle time.
- Project delivery performance.
- Decision-to-action time.
- Search success and time to find information.
- AI answer quality and source accuracy.
- AI task completion and intervention rate.
- Automation adoption.
- Meeting action-item completion.
- Workload balance.
- Retention and customer expansion.
- AI cost per successful task.
- Agent success, failure and escalation rates.

## 18. Competitive positioning: ClickUp Brain²

ClickUp Brain² is the main competitive reference. It shows AI in work platforms moving beyond chat into search, project assistance, content creation, artifacts, autonomous agents, meeting intelligence, voice and multi-model access.

### 18.1 Where ClickUp is today

- Brain² launched in June 2026 as a rebuilt AI platform; Super Agents launched in February 2026 ([ClickUp changelog](https://clickup.com/learn/topic/project-management/tools/clickup/news/)).
- ClickUp describes Brain² as a human-agent collaborative operating system with one context engine and one agent workforce ([ClickUp announcement](https://clickup.com/news/brain-2-the-coming-wave)). This overlaps heavily with Company Brain's own positioning.
- Super Agents can be @mentioned, assigned tasks and scheduled on triggers, built from a library of 500+ skills ([Crypto Briefing](https://cryptobriefing.com/clickup-brain-ai-autonomous-agents/)).
- Pricing: Brain 2 AI from $9 per user per month with 1,500 AI Super Credits; Super Agents, AI Fields, Notetaker and Automations sit in Everything AI at $28 per user per month ([Lilach Bullock](https://www.lilachbullock.com/clickup-brain/)). One agent run uses 100–300 credits ([ClickUp help](https://help.clickup.com/hc/en-us/articles/37837088720151-Super-Credits-pricing-model)).

### 18.2 ClickUp feature inventory

| Area | Features |
| --- | --- |
| Knowledge and search | Workspace and enterprise search across tasks, Docs, wikis, chat and comments; connected-app search (Google Drive, GitHub, Figma, Slack, HubSpot, Salesforce); web search and deep research; persistent memory and preferences; stale-document suggestions |
| Project management and automation | Project and task summaries; automated standups; task and subtask generation; AI custom fields and dashboard cards; assignment and prioritisation; AI time-blocking and meeting-time suggestions |
| Writer and artifacts | Context-aware writing; document generation; presentations, dashboards, trackers, calculators and mini-apps; AI spreadsheets and formulas; image and video generation |
| Autonomous agents | Super Agents triggered by mentions, assignments, schedules and automations; background autopilot agents; ambient answers |
| Meetings, voice and desktop | Transcription and summaries; action-item extraction; voice dictation; multi-model selection and routing; desktop companion |

Not every feature is available to every ClickUp customer or plan.

### 18.3 Company Brain's differentiation

Company Brain should not compete by matching feature counts. Its intended differentiation is the combination of:

1. A complete company operating environment.
2. A shared organisational data and relationship model.
3. Permission-aware company memory and intelligence.
4. AI agents represented as governed organisational workers.
5. Cross-functional coordination between humans and AI.
6. Configurable workflows for different departments.
7. Enterprise-grade governance built into the platform foundation.

Since ClickUp now claims a similar direction, the gaps worth going deeper on are: agent governance (ClickUp lets members create and trigger public Super Agents by default), people and organisation as first-class data, transparent AI cost, and a calmer interface than ClickUp's.

The recommended direction is a company operating system where humans and AI workers collaborate as participants in the organisation. It should be formally confirmed before being treated as final.

## 19. Decisions confirmed and items still open

### 19.1 Confirmed product direction

- Product name: Company Brain.
- Target market: SMBs and enterprises; launch focus on global startups and SMBs of 5–250 people (Starter and Growth segments).
- AI: core to the platform and embedded throughout.
- Deployment: cloud SaaS with multi-tenancy, all organisations on one shared address; self-hosted installation on customer servers is an Enterprise option, and the platform is designed for it from day one. A platform admin console manages all organisations.
- Product ambition: bring together company operations, knowledge, people, projects and collaboration.
- Release approach: the full product, every feature, in one release; no MVP.
- Builder: mostly Gideon, working with AI.
- Platforms: web-first; mobile comes later, and its technology (Flutter or otherwise) is decided then.
- Design system: shadcn/ui components styled with the content-engine project's design tokens, with Instrument Sans as the typeface and the type scale in ADR 0039.
- Backend: Java with Spring Boot. Chat: native chat, built on Elixir (Phoenix) as a separate realtime service, reusing the pattern from the sales-dashboard chat service.
- Core goal: wiki (Notion) + project and task management (Jira, Linear, Asana) + an organisation-aware brain. HR, finance, CRM, service desk, assets, calendar and chat remain in scope on the same model.
- Calendar: a native calendar engine (the full scope in §4.4), with two-way sync to Google Calendar, Outlook and similar tools.
- Chat: native chat is the default. Slack (and similar tools) is an optional integration that customers can connect, sync and index; it never replaces native chat.
- Architecture: modular platform with a shared organisational data model; modular monolith.
- AI infrastructure: provider-neutral model gateway.
- Retrieval: PostgreSQL full-text search and pgvector initially.

### 19.2 Recommended, not yet formally confirmed

- Elixir as a realtime gateway for the whole product (presence, live updates, AI streaming, agent activity), not chat only.
- Treat humans and AI agents as participants in one organisational operating environment.
- Establish AI Workforce as a first-class product area.
- Use the three operating layers: Company Operations, Company Intelligence and AI Workforce.

### 19.3 Decisions still required

- Launch criteria for the full release.
- Design-partner profile: the first companies to use it.
- Final brand identity and visual direction (beyond the design system and typeface).
- Repository and monorepo tooling.
- Authentication provider and enterprise identity strategy.
- Detailed permission model, including agent permissions.
- Exact integration priorities.
- AI provider contracts and data-processing requirements. *Provider decided 2026-12-18: Claude first, behind a gateway that takes any API model (ADR 0010); Anthropic's data terms still to verify.*
- AI usage and pricing model.
- Data retention and residency policies.
- Agent governance and approval matrix.
- ~~Collaborative document editing approach.~~ *Decided 2026-12-18: real-time co-editing with a CRDT (ADR 0009).*
- Mobile and desktop release priorities.
- Product analytics and operational service-level objectives.

## 20. Immediate next steps

1. Confirm the strategic direction: humans and AI workers operating together in one company system, and where Company Brain goes deeper than ClickUp.
2. Convert this blueprint into a detailed product requirements document, with acceptance criteria for every module.
3. Create the canonical domain model and entity relationship diagram.
4. Define tenancy, identity, roles and permission rules before building business modules.
5. Map the core user journeys for executives, managers, employees and administrators.
6. Set up the design system (shadcn/ui with content-engine tokens and Instrument Sans), and set the navigation architecture.
7. Design the primary application experience and AI command centre.
8. Define the AI platform contracts, model gateway, context engine and agent runtime.
9. Adapt the sales-dashboard chat service into the Company Brain realtime layer.
10. Build the foundation in vertical slices, validating tenant isolation and permissions from the start.

## Appendix A: Guiding product statement

> **Company Brain is an AI-native operating system for organisations. It connects people, projects, knowledge, communication and business operations through a shared intelligence layer, while enabling governed AI agents to work alongside employees.**

Its purpose is not to add another disconnected application to a company's technology stack. It is to become the connected environment through which the organisation understands, coordinates and completes its work.
