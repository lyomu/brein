# Canonical domain model (p1-02)

**Status:** Draft for the owner's review · 2026-12-18 · Source: blueprint §9, §4.1; built schema in `services/api/src/main/resources/db/migration` (V1 to V12)

One model for every module, so projects, chat, calendar and agents all point at the same people, teams and records instead of each inventing their own. Part A is what exists today. Part B is the model Phase 2 onward must extend. Part C lists the rules new tables must follow.

## Part A: what is built

```mermaid
erDiagram
  tenants ||--o{ memberships : has
  users ||--o{ memberships : "is a"
  memberships ||--o| employee_profiles : "described by"
  tenants ||--o{ organisations : has
  organisations ||--o{ departments : has
  departments ||--o{ departments : "parent of"
  departments ||--o{ teams : has
  teams ||--o{ team_members : has
  memberships ||--o{ team_members : "joins"
  employee_profiles }o--o| employee_profiles : "managed by"
  employee_profiles }o--o| departments : "in"
  employee_profiles }o--o| locations : "based at"
  memberships ||--o{ role_assignments : "holds"
  roles ||--o{ role_permissions : grants
  roles ||--o{ role_assignments : "assigned as"
  memberships ||--o{ resource_grants : "given access"
  teams ||--o{ resource_grants : "given access"
  memberships ||--o{ agents : "owns"
  wiki_pages ||--o{ wiki_pages : "parent of"
  wiki_pages ||--o{ wiki_page_updates : "edit log"
  wiki_pages ||--o{ wiki_page_versions : "history"
  wiki_pages ||--o{ wiki_comments : has
  wiki_comments ||--o{ wiki_comments : "replies"
  wiki_pages ||--o{ wiki_reactions : has
  wiki_comments ||--o{ wiki_reactions : has
  wiki_pages ||--o{ wiki_suggestions : has
  memberships ||--o{ notifications : receives
  memberships ||--o{ ai_conversations : owns
  ai_conversations ||--o{ ai_messages : has
  memberships ||--o{ ai_usage : "metered to"
  agents ||--o{ ai_usage : "metered to"
```

Platform-level tables (not tenant-owned): `tenants`, `users`, `platform_admins`, `mfa_recovery_codes`. Every other table carries `tenant_id` and row-level security.

### Identity: four different things
| Concept | Table | Meaning |
|---|---|---|
| user | `users` | A login. One per email; can belong to several workspaces. Holds the password hash and authenticator secret. Not tenant-owned. |
| membership | `memberships` | A user's relationship with one workspace: `kind` member or guest, `status` active or deactivated. **This is the person every tenant record points at** (authors, owners, assignees, recipients), never `users`. |
| employee profile | `employee_profiles` | Organisational facts about a member: job title, department, manager (a membership), location. Optional; a guest has none. |
| external collaborator | `memberships` with `kind = guest` | A client, contractor or partner. No roles, only item grants. |
| agent | `agents` | A governed AI participant with a named human owner (a membership). Its identity and limits are separate from any user. |

### Permissions
- `roles` (system: owner, admin, manager, member; custom later) hold `role_permissions` (`members.view`, `members.invite`, `members.manage`, `org.manage`, `roles.manage`, `audit.read`, `agents.manage`; each new module adds its own keys).
- `role_assignments` give a role to a principal (a membership or an agent) at a scope: tenant, organisation, department, team or project (project is allowed by the schema; nothing uses it yet). Roles carry down the hierarchy.
- `resource_grants` give a principal viewer, commenter, editor or owner on one resource (`resource_type`, `resource_id`). Today the only resource type is `page`.
- Every decision goes through `PermissionService`; item access combines the item's workspace-wide level with these grants.

### Cross-cutting
- `audit_log`: append-only record of sensitive actions (actor, action, target, details).
- `outbox_events`: committed changes waiting to be published to Redis (`cb:events`); the live wiki edit path skips it on purpose.
- `notifications`, `notification_preferences`: per person, per type.
- `search_documents`, `search_embeddings`, `search_index_state`: one denormalised, permission-tagged search row per searchable record (ADR 0011, 0014).
- `ai_policy`, `ai_usage`, `ai_conversations`, `ai_messages`: AI governance, metering and private chat history.

## Part B: the model Phase 2 onward must extend

Entities in this part are planned, not built. Names and links are fixed here so modules don't drift; columns are decided when each module is specified.

```mermaid
erDiagram
  organisations ||--o{ portfolios : groups
  portfolios ||--o{ projects : holds
  departments ||--o{ projects : "owns"
  projects ||--o{ milestones : has
  projects ||--o{ tasks : contains
  tasks ||--o{ tasks : "subtask of"
  tasks ||--o{ task_dependencies : "blocked by"
  tasks ||--o{ checklist_items : has
  tasks ||--o{ time_entries : logs
  projects ||--o{ goals_links : "supports"
  goals ||--o{ goals_links : "aligned to"
  calendar_events ||--o{ event_attendees : has
  meetings ||--|| calendar_events : "scheduled as"
  meetings ||--o{ decisions : records
  meetings ||--o{ action_items : yields
  action_items ||--o| tasks : "becomes"
  channels ||--o{ messages : has
  messages ||--o{ message_reactions : has
  workflows ||--o{ workflow_runs : "executes as"
  workflow_runs ||--o{ approvals : "waits on"
  agents ||--o{ agent_runs : performs
  agent_runs ||--o{ tool_runs : calls
  memory_records }o--|| agents : "written by"
```

### Rules for who things point at
- **People:** tasks, comments, messages, events and approvals reference `memberships`. An assignee is "a membership or an agent", modelled as `assignee_type` + `assignee_id`, the way `role_assignments` already does with `principal_type` (membership or agent).
- **Containers:** a project belongs to one organisation and optionally one department and portfolio. A task belongs to exactly one project (or to a personal list, owned by a membership).
- **Records are shared, not copied.** A wiki page, a task and a chat message are all searchable, linkable, commentable and shareable through the same mechanisms: `resource_grants` with a new `resource_type`, `search_documents` with a new `source_type`, and a comment/reaction pair keyed by the record. A new module reuses these instead of adding its own.
- **Links between records** are explicit rows (dependencies, action item to task, decision to the tasks it spawned), never only text.
- **Meetings:** `meetings` extends a calendar event; its notes are a wiki page; action items become tasks; decisions are first-class and link to what followed.
- **AI-made records** carry provenance: the creating agent or model, the run that produced it, and links to the source records used (`created_by_agent_id`, `agent_run_id`, `sources`). An AI draft is marked as such until a person accepts it.
- **History:** anything people may need to audit or restore (page versions today; task field changes, status changes next) is kept as rows, not overwritten.

## Part C: rules every new table follows
1. `tenant_id uuid not null references tenants(id)`, and `unique (tenant_id, id)` so others can reference it.
2. Foreign keys to other tenant tables are composite `(tenant_id, other_id)`, so a row can never point into another workspace.
3. Row-level security enabled with the `tenant_isolation` policy, `grant ... to ${app_role}` listing only the verbs needed (append-only tables get no update or delete).
4. Added to `TenantIsolationIT.TENANT_TABLES`; the test fails if a table is missing.
5. Points at people through `membership_id`, not `user_id`.
6. A resource others can be given access to is a `resource_type` in `resource_grants`; one that people search is a `source_type` in `search_documents`.
7. Changes that matter write an `audit_log` entry and publish an outbox event after commit.
8. Text columns have length limits; enum-like columns have `check` constraints; money is stored in minor units or micro-units, never floating point (`ai_usage.cost_micros`).
9. No outside call (model, email, HTTP) inside a database transaction.

## Open modelling questions (to settle when each module is specified)
- **Business units** between tenant and organisation (blueprint §4.1) are not modelled; add only when a customer needs subsidiaries beyond organisations.
- **Custom fields** on tasks and projects: typed columns on a side table, or JSON with a registry? Decide in p2-02.
- **Task and project permissions:** project-level roles and grants reuse `role_assignments` (scope `project`) and `resource_grants`; confirm in p2-01.
- **Soft delete vs trash:** the wiki uses an archive timestamp. Decide whether tasks follow the same pattern or hard-delete with audit.
- **Employee history:** role and manager changes are audited today; a queryable history table may be needed for p3-08.
