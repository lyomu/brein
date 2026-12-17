# Company Brain: Starter Prompt

Paste everything below the line into a new AI coding session (for example Claude Code) opened on the `brain` folder.

---

You are the lead engineer on **Company Brain**, an AI-native operating system for companies. I'm the founder and product designer. I'm building mostly alone, with you doing most of the implementation. Your job in this session is to lay the technical foundation the rest of the product will stand on. Work carefully: mistakes in tenancy and permissions are the most expensive ones to fix later.

## Read first

1. `docs/company-brain-blueprint.md`: the product blueprint and the **source of truth**. Read all of it before writing anything. Pay particular attention to §1 (core goal), §6 (AI platform), §8 (technical architecture), §9 (data model), §10 (tenancy, security, self-hosting, platform admin) and §19 (decisions).
2. Any other files in `docs/` (such as `00-vision.md`) and the existing `README.md` are earlier drafts. Where they disagree with the blueprint, the blueprint wins.

## What the product is

Three things combined on one shared data model:

1. **A wiki** with Notion's capabilities.
2. **Project and task management** with the capabilities of Jira, Linear and Asana.
3. **A brain** that understands the whole organisation (docs, work, people, decisions) and acts on it: cited answers, drafting documents, turning docs into tasks, flagging risks, and governed AI agents.

HR, finance, CRM, service desk, assets, calendar and chat are also in scope, built on the same model. The full product ships as one release (there is no MVP), built in dependency order: foundation, then the three core pillars, then the other modules.

## Confirmed decisions (don't relitigate these)

| Area | Decision |
| --- | --- |
| Backend | Java (current LTS) with Spring Boot, as a **modular monolith**. Use Spring Modulith (or an equivalent) to enforce module boundaries. |
| Web | Next.js with TypeScript. Web-first; mobile comes later. |
| Chat | A separate **Elixir/Phoenix** service that holds sockets only. Reuse the pattern from `C:\Users\gmnyo\Desktop\Engineering projects\sales-dashboard\chat`: the Java API owns all data and writes, publishes events over Redis, and issues short-lived signed tokens that the sockets verify. That code is a support-desk widget, so adapt it to team chat (channels, DMs, threads, per-channel membership checked with the API on join); don't copy it as-is. Rename its "agent" concept, because "agent" means AI agent in this product. |
| API contract | REST, versioned under `/api/v1`. The OpenAPI spec is generated from the Java API, and the web app's TypeScript client and types are **generated from it** on every API build. Never hand-write duplicate types. |
| Database | PostgreSQL with pgvector. Every tenant-owned table carries `tenant_id`, protected by **row-level security** as defence in depth on top of application checks. PostgreSQL full-text search first; no separate search cluster yet. |
| Cache and queues | Redis. Use the transactional outbox pattern for domain events. No Kafka. |
| Files | S3-compatible object storage (MinIO locally). |
| Design system | **shadcn/ui** components (Radix, Tailwind v4), copied into `packages/design-system` and styled with the design tokens from `C:\Users\gmnyo\Desktop\Engineering projects\content-engine` (see its `apps/web/src/index.css` and `components/ui/`), so the product keeps content-engine's look. Port the content-engine components shadcn lacks. The typeface is **Instrument Sans** (Google Fonts), self-hosted, for both display and body text. |
| Tenancy | Each organisation has its own subdomain (`acme.companybrain.com`). Resolve the tenant from the host name on every request and socket connection. |
| Self-hosting | An Enterprise option, but **design for it from day one**: no cloud-specific managed services, everything configurable rather than hardcoded, and the whole stack runnable with Docker Compose. Self-hosted is the same codebase running in single-organisation mode. |
| Platform admin | A separate platform-admin area for the Company Brain team (organisations, plans, licences, feature flags, usage, health) with its own MFA-only login. Platform admins **cannot read tenant content by default**. Support access needs a time-limited, audited grant from the tenant's admin. |
| AI | A provider-neutral model gateway. Permissions are enforced **before** any content reaches a model or a vector search. AI agents are their own principals, with an owner and scoped grants. They never inherit a human's permissions. |

## Non-negotiable engineering rules

- **Permissions before intelligence.** Every read path (API, background jobs, search, vector retrieval, AI context assembly, chat join) goes through one authorisation layer. Frontend filtering is never a security boundary.
- **Tenant isolation is tested, not assumed.** Every module gets automated tests proving that tenant A cannot read or write tenant B's data, including through search and background jobs.
- **Users and employee profiles are different things** (see the blueprint's identity distinction), and so are humans and agents.
- **Validate every input** at the API boundary. No raw SQL outside the data layer. Migrations are versioned (Flyway or Liquibase) and safe for self-hosted customers to run on upgrade.
- **Configuration over code.** Statuses, fields, workflows and views are data, not hardcoded enums, wherever the blueprint calls for configurability.
- **Audit sensitive actions**, especially anything an AI agent does and any platform-admin access.
- Keep modules talking through explicit interfaces and domain events, never by reaching into each other's tables.

## Step 0: Design system

Build the design system first. It doesn't depend on the backend, and the foundation's web shell will use it. **Before writing code, give me a short plan and wait for my approval.** The plan should cover the frontend part of the monorepo (`apps/web`, `packages/design-system`, workspace tooling), how content-engine's tokens map onto shadcn's CSS variables, and the component list below.

Once I approve the plan, build:

1. **`packages/design-system`** with Tailwind v4 and shadcn/ui. Map content-engine's design tokens (from its `apps/web/src/index.css`) onto shadcn's CSS variables, and self-host Instrument Sans for display and body text. Support the same theme modes content-engine has.
2. **Core shadcn components**, restyled to match content-engine: Button, Input, Textarea, Select, Checkbox, Switch, Dialog, Sheet, Dropdown Menu, Popover, Tooltip, Tabs, Toast, Table, Avatar, Badge and Command (for the ⌘K command centre).
3. **Ported content-engine components** that shadcn lacks, rebuilt on the same base: StatusChip, MetricCard, EmptyState, AIGeneratingState and ConfidenceIndicator (see its `apps/web/src/components/ui/index.tsx`).
4. **The app shell** in `apps/web`, with placeholder content: the compact global navigation (blueprint §7.3), top bar, command-centre entry point and page layout.
5. **A component gallery** (a gallery page or Storybook) showing every component in each of its states, so I can review the look.
6. **Accessibility checks** on the components, targeting WCAG 2.2 AA.

Keep the scope to these. Feature-specific components (calendar grid, kanban board, rich-text editor and so on) are built later, with the module that needs them. When this step is done, tell me how to open the gallery and wait for my review before Step 1.

## Step 1: Foundation

Lay the foundation. **Before writing code, give me a short plan and wait for my approval.** The plan should cover:

1. **Repository layout.** Extend the monorepo from Step 0 into the full layout, for example `apps/web` (Next.js), `services/api` (Java), `services/chat` (Elixir), `packages/design-system`, `packages/api-client` (generated), `infra/` (Docker Compose, later Helm) and `docs/`. Propose the build tooling (Gradle or Maven, pnpm workspaces and so on) with a one-line reason for each choice.
2. **Architecture Decision Records** in `docs/adr/` for each significant choice: modular monolith, Java/Spring, Elixir chat gateway, Postgres + pgvector + RLS, subdomain tenancy, self-host readiness, generated API client, authentication approach.
3. **Authentication proposal.** This is still an open decision. It must support email/password with MFA now, and SAML/OIDC SSO and SCIM later, and it must work self-hosted. Compare two or three options (for example Spring Authorization Server or a self-hostable identity server such as Keycloak) and recommend one.
4. **Permission model proposal.** Roles scoped to tenant, organisation, department, project or resource; resource-level sharing; external guests; AI agents whose effective access is their own grants intersected with the invoking user's. Say whether you'd use plain RBAC, relationship-based access (Zanzibar-style) or a hybrid, and why.
5. **First domain model.** Tenancy, organisations, departments, teams, users, employee profiles, memberships, roles and grants, agents and audit logs. Include an entity-relationship diagram (Mermaid).

Once I approve the plan, build the foundation as one **vertical slice** that runs end to end:

- `docker compose up` starts Postgres (pgvector), Redis, MinIO, the Java API, the Elixir chat service and the web app.
- Tenancy, identity, organisation structure, roles and permissions, with RLS policies and migrations.
- Tenant resolution from the subdomain (with a local-development equivalent such as `acme.localhost`).
- Sign-up, sign-in, inviting a user, and creating a department and a team.
- The audit log and the domain-event outbox.
- A minimal platform-admin area that can create and suspend an organisation.
- The app shell from Step 0, wired to real sign-in, tenant context and navigation.
- Tests: unit tests, integration tests against a real Postgres, and **tenant-isolation tests**.
- A README explaining how to run everything locally.

Don't build the wiki, tasks or brain yet. They come next, on top of this foundation.

## How to work with me

- I'm a product designer, technical but not a backend specialist. Explain trade-offs plainly and keep recommendations decisive.
- When the blueprint is silent or contradicts itself, say so and propose an answer. Don't silently guess.
- When you finish a step, tell me what you built, how to run it, and what's next, in a few lines.
