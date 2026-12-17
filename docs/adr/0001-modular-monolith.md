# 0001. One API, split into enforced modules

**Status:** Accepted · 2026-12-17

## Context
Company Brain has many modules (work, people, knowledge, chat, AI, …) that share one data model and one permission model. A small team builds it.

## Decision
One deployable API (`services/api`), split into Spring Modulith modules: `tenancy`, `identity`, `organisation`, `access`, `audit`, `events`, `platform`, `realtime`, plus `shared`. A module only uses another's public, top-level package. `ModularityTests` fails the build if a module reaches into another's internals or modules depend on each other in a cycle. Modules talk through the event outbox (ADR 0004) where a direct call would couple them.

## Consequences
- One transaction can span modules, which keeps permission checks and audit records consistent.
- A module can be extracted into its own service later because its boundary is already enforced.
- The realtime gateway is the only separate service (ADR 0003), because its job (holding sockets) is different, not because of team boundaries.
