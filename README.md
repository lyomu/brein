# Company Brain

An AI-native operating system for companies: one connected model of people, work, knowledge and decisions, with governed AI agents working alongside humans.

**Status:** Step 0 (design system) built, awaiting design review. Step 1 (foundation) built and tested. See [STARTER_PROMPT.md](STARTER_PROMPT.md) and the [execution plan](docs/execution-plan.md).

## Run locally

### Design review only (no backend)

Requires Node 20+ and pnpm 9.

```sh
pnpm install
pnpm dev:preview  # http://localhost:3000, sample data, no sign-in
```

The component gallery is at http://localhost:3000/gallery.

### Everything (sign-up, sign-in, invitations, presence)

Requires Docker Desktop, running.

```sh
cp infra/compose/.env.example infra/compose/.env
docker compose -f infra/compose/docker-compose.yml up --build
```

| Address | What |
|---|---|
| http://localhost:3000 | Create a workspace. You're then taken to `http://<name>.localhost:3000` |
| http://admin.localhost:3000 | Platform admin: create and suspend workspaces. Uses `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` from `.env`; sets up an authenticator app at first sign-in |
| http://localhost:8025 | Mailpit: catches invitation emails |

### Developing one part

- **Web:** `pnpm dev` on http://localhost:3000. It forwards `/api` to the API at `http://localhost:8080` (or set `API_URL`).
- **API:** with Postgres and Redis running from compose, run `./mvnw spring-boot:run` in `services/api`. This needs Java 25.
- **Chat:** build and run it with compose. Elixir isn't needed locally.

### Tests

| Command | What it runs |
|---|---|
| `pnpm test`, `pnpm typecheck` | Design system and web app |
| `./mvnw test` in `services/api` | API unit tests and the module-boundary check |
| `./mvnw verify` in `services/api` | Adds the integration tests, including tenant isolation. Docker must be running |
| `docker build --target test services/chat` | Chat gateway tests |

| Path | What it is |
|---|---|
| `apps/web` | Next.js app: shell, sign-in and sign-up, people, admin, platform console, `/gallery` |
| `packages/design-system` | shadcn/ui components styled with content-engine tokens, Instrument Sans, Material Symbols Sharp |
| `services/api` | Java 25 / Spring Boot 4 modular monolith: tenancy, identity, organisation, access, audit, events, platform |
| `services/chat` | Elixir/Phoenix realtime gateway: sockets and presence |
| `infra/compose` | Docker Compose for the whole stack |
| `docs/adr` | Architecture decision records |

## Where to start

| Doc | What it settles |
|---|---|
| [Product blueprint](docs/company-brain-blueprint.md) | **Source of truth.** Vision, full functional scope, AI platform, technical architecture, data model, tenancy and security, build order, decisions and open questions |
| [00 Vision & positioning](docs/00-vision.md) | Why this exists, who it's for, what makes it different |
| [Execution plan](docs/execution-plan.md) | The whole scope in seven phases, with item and decision trackers |
| [Starter prompt](STARTER_PROMPT.md) | Confirmed technical decisions and the first build task, for an AI coding session |
| [ADRs](docs/adr/README.md) | The eight foundation decisions: modules, stack, realtime, tenant isolation, subdomains, self-hosting, API client, authentication |

Where the vision doc or this README disagree with the blueprint, the blueprint wins.

## Planned docs

Not written yet. Until they exist, the blueprint section in brackets covers each topic.

| Doc | What it will settle |
|---|---|
| 01 Product scope | Every module and feature in the release, with acceptance criteria (blueprint §4–5) |
| 02 Domain model | Core entities and relationships, shared by every module (§9) |
| 03 Permission model | Who (human or agent) can see and do what. The hardest part. (§10) |
| 04 AI architecture | Retrieval, context, action levels, agents (§6) |
| 05 Technical architecture | Stack, repo layout, conventions (§8) |
| 06 Build sequence | Dependency order, internal checkpoints, launch gates (§14–15) |
| 07 Decision log & open questions | What's decided, proposed, or still open (§19) |
| Glossary | Shared vocabulary |

## How these docs work

- Each doc has a **Status**: `Draft`, `Proposed`, or `Accepted`. Only `Accepted` decisions are binding.
- Decisions that are expensive to reverse get an ADR in `docs/adr/`. To change one, write a new ADR that supersedes it. Don't edit history.
- When building with AI assistants, point them at these docs first. Keep them short enough to be read in full.

## Changing a screen

A change to a screen updates its help guide (`apps/web/src/help/`) and pictures (`node infra/tools/help-screenshots.mjs`) in the same piece of work.
