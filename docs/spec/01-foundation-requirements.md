# Product requirements: foundation modules (p1-01)

**Status:** Draft for the owner's review · 2026-12-18 · Source: blueprint §4.1, §4.3, §5.1, §10, §11, §14 Phase 1

This says what each foundation module must do and how we know it does. Each module lists requirements (R), acceptance criteria (AC, written as "given / when / then" in plain words), and what is built and checked today. "Checked" means an automated test covers it; nothing here has been confirmed by real customers yet. Modules that don't exist yet (Phase 2 onward) are out of scope; the domain they will share is in [02-domain-model.md](02-domain-model.md) and the people who use them in [03-user-journeys.md](03-user-journeys.md).

Rules that apply to every module:
- **X1 Tenant isolation.** One workspace never sees another's data, even through a bug in a query. Every tenant table has a tenant id and a row-level security policy; links between tenant tables include the tenant id (ADR 0004).
- **X2 One permission layer.** Every read and write is decided by the permission service or a page/resource grant, never by ad-hoc checks in a screen (ADR 0008).
- **X3 Audit.** Sensitive changes (access, roles, locks, AI policy, suggestion decisions) write an audit entry saying who, what and when.
- **X4 No model call without a permission check first.** Text reaches an AI model only if the person asking could open it (ADR 0010).
- **X5 Accessible and consistent.** Screens meet WCAG 2.1 AA in the design system's checks, work by keyboard, use only the design system's type sizes (12px cap outside wiki headings, ADR 0013), and both navigation layouts keep working.
- **X6 Plain errors.** A person who can't see something is told it "doesn't exist"; one who can see but not change it is told they can't. Messages never reveal other people's data or secrets.

## 1. Tenancy and workspaces
**R1.1** A company gets its own workspace on its own subdomain; a person may belong to several and switch between them.
**R1.2** A platform administrator can create, suspend and reactivate workspaces but cannot read their content.
- AC: given two workspaces with data, when a signed-in member of A requests a record id from B, then the answer is "not found" (checked: `TenantIsolationIT`, every tenant table).
- AC: given a suspended workspace, when anyone signs in to it, then they are refused with a clear message.
- AC: given the platform admin's account without an authenticator app, when they sign in, then they must enrol one first.
**Built and checked:** yes (p1-05 to p1-07, p1-12, p1-14). **Not built:** plans, seats, billing (Phase 5).

## 2. Authentication and identity
**R2.1** Sign up (creates the workspace and its owner), sign in, sign out, with passwords of at least 12 characters.
**R2.2** Two-step verification with an authenticator app and ten single-use recovery codes.
**R2.3** Password reset by email that never reveals whether an account exists; links last one hour and work once.
**R2.4** Invitations by email for members and guests, with an expiry.
**R2.5** Sessions are server-side; changing a password ends older sessions.
- AC: given a wrong password, when asked repeatedly, then ten failures in 15 minutes lock sign-in for the rest of the window, and an unknown email takes as long as a wrong password.
- AC: given a session that passed the password but not the code, when it calls anything else, then it is refused.
- AC: given a used or expired reset link, when opened, then it fails the same way as an invalid one.
- AC: given an invitation, when accepted, then the person joins with exactly the role and kind it named, and it cannot be accepted twice.
**Built and checked:** yes (p1-08; `AuthFlowIT`, `PasswordResetIT`, `InvitationIT`). **Not built:** SSO and SCIM (Phase 5, decision d-02 settled as in-API sign-in with Keycloak as fallback).

## 3. Organisation structure and people
**R3.1** Organisations contain departments (nested), teams and office locations; people have a job title, department, manager and team memberships, and may be in many teams.
**R3.2** A directory lists people with search, live presence and an org chart; a profile page shows role and reporting line.
**R3.3** A manager can invite; an admin can change roles and deactivate people; deactivation keeps the person's history and removes access.
- AC: given a reporting cycle (A manages B manages A), when someone tries to create it, then it is refused.
- AC: given a deactivated person, when they try to sign in or use an old session, then they are refused and their past comments, pages and audit entries remain, attributed to them.
- AC: given a guest, when they open the directory, then they see nothing of the organisation (guests have no members.view).
**Built and checked:** yes (p1-09, p1-15; `MemberAdministrationIT`). **Not built:** leave, onboarding and review workflows (Phase 3), skills and employee documents.

## 4. Roles and permissions
**R4.1** Four system roles at the workspace level: **owner** (everything), **admin** (members, organisation, audit, agents), **manager** (view and invite members, manage organisation), **member** (view members). Roles carry down the hierarchy: workspace, organisation, department, child department, team.
**R4.2** Item-level sharing uses viewer, commenter, editor and owner. Guests get no roles, only grants.
**R4.3** An AI agent may only do what both it and the person invoking it may do.
- AC: given a private page, when an owner or admin who has no grant opens it, then it is "not found" (workspace owners get no automatic access to private pages).
- AC: given a role removed from someone, when they next make a request, then the old right is gone (no cached grants survive).
**Built and checked:** yes (p1-03, p1-10; `PermissionEvaluatorTest`). **Not built:** custom roles, temporary access, access requests (Phase 5).

## 5. Audit log, events and notifications
**R5.1** Audit entries are append-only and readable by those with audit.read.
**R5.2** Changes publish events through a transactional outbox, so an event is sent if and only if its change committed.
**R5.3** Notifications appear in an in-app bell with live updates, can email, and have a per-type, per-person preference.
- AC: given a change that fails and rolls back, when the outbox is read, then it has no event for it (`OutboxIT`).
- AC: given a person who turned a type off, when that type fires, then they get nothing in that channel.
- AC: given a notification about a page, when the person has since lost access to the page, then it is not sent.
**Built and checked:** yes (p1-11, p1-16). **Not built:** digest emails, push (later).

## 6. Search
**R6.1** One search box (Ctrl/Cmd+K and /search) over people, teams, departments, places and wiki pages.
**R6.2** Results contain only what the searcher may open. Optional meaning-based search (Voyage or a self-hosted embeddings server) is added to, never replaces, full-text search.
- AC: given a private page with a unique word, when anyone without access searches that word, then it returns nothing and does not hint the page exists.
- AC: given no embeddings key, when searching, then full-text search works unchanged.
**Built and checked:** yes (p1-17, p1-26; `SearchIT`, `SemanticSearchIT`). **Open:** Voyage terms and key (d-17); search over tasks, chat and files arrives with those modules.

## 7. Wiki (knowledge base)
**R7.1** Nested pages with a rich-text editor (headings, lists, to-dos, callouts, columns, toggles, equations, code, page links), versions with restore, sharing at four levels, comments with replies and resolve, favourites, lock, duplicate, move, trash and restore, import (Markdown, HTML, Word) and export (Markdown, HTML, PDF).
**R7.2** People edit the same page at the same time and see each other's cursors; saved edits survive refresh and a dropped connection.
**R7.3** Reactions, suggested edits (accepted by an editor), and offline editing of unsent changes (p1-24).
**R7.4** AI skills on selected text and whole pages: improve, proofread, reformat, edit, explain, summarise, action items, ask (p1-23). Results are previewed and applied only on accept, through the editor.
- AC: given a locked page, when anyone tries to change it, then the change is refused (also by the server, not only by the screen).
- AC: given two people typing in one paragraph, when both finish, then both edits are present and everyone sees the same text.
- AC: given an editor accepting a suggestion whose text has since changed, when they click Accept, then nothing is applied and they are told why.
- AC: given a viewer, when they try an AI skill that changes the page, then they are refused; Explain and Summarise still work.
**Built and checked:** yes (p1-18, p1-19, p1-22, p1-23, p1-24, p1-25; `WikiIT`, `WikiAiIT`, `WikiSocialIT`, web tests). **Not checked by eye in a browser:** all of the above. **Not built:** attachments and embedded files (needs MinIO storage wiring), mentions.

## 8. AI gateway and assistant
**R8.1** Every AI call goes through one gateway; features ask for a capability, settings choose the provider and model. Workspaces can limit approved providers. Every call is metered (who, feature, model, tokens, time, cost, status), failures included.
**R8.2** Company AI answers a question using only sources the asker may open, cites them with links, says "I can't find that in what you have access to" rather than guessing, and keeps a private history per person.
- AC: given a private page, when another person asks about its contents, then the model is never shown it and its title never appears (`AssistantIT`).
- AC: given no readable sources, when asked, then the model is not called.
- AC: given a provider the workspace has not approved, when a feature runs, then the call is refused and recorded.
- AC: given a failed model call, when it ends, then a usage row with the failure is still written, and no database transaction was open during the call.
**Built and checked:** yes (p1-20, p1-21; `AiGatewayIT`, `AssistantIT`, `AnthropicProviderTest`). **Not verified:** the live Claude API has been tried by hand only for a single cited answer; wiki skills are untried live. **Open:** d-06 (Anthropic's data terms must be read before real customer data is used). **Not built:** budgets and alerts (p4-09), usage screens.

## 9. Non-functional targets for Phase 1
- **Performance:** typical page and list requests under 500 ms at the 95th percentile with demo-sized data; first token of an AI answer streams as soon as the model sends it. (Load testing is p6-11.)
- **Reliability:** an edit accepted by the server is never lost; unsent edits survive a reload.
- **Security:** secrets and API keys only from the environment, never stored or logged; AI error messages never contain keys or prompts.
- **Accessibility:** automated axe checks on every new component; keyboard operable.

## 10. Out of scope for Phase 1
Projects, tasks, calendar, chat, forms, workflows, integrations, finance, CRM, agents that act, billing, SSO/SCIM, mobile and desktop. Planned, in later phases.

## How to read the "checked" claims
They name the test classes that cover each module. When this spec was written I matched modules to test classes by name and checked the code for the rules (for example the reporting-loop and lock-out rules exist in `Profiles` and `LoginThrottle`), but I did not confirm every acceptance criterion against a specific test assertion. Turning each AC into a named test, and adding the missing ones, is part of the Phase 1 release gate (p6-07), and any AC found untested should be added then. The "not checked by eye" items need a person to try them in a browser.
