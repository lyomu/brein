# 0003. A separate Elixir/Phoenix service holds the sockets

**Status:** Accepted · 2026-12-17

## Context
Chat, presence and live updates need many long-lived connections. The sales-dashboard support chat already uses this pattern successfully.

## Decision
`services/chat` (Phoenix) holds WebSockets and nothing else:
- **Sign-in:** the browser gets a one-minute HS256 token from the API (`POST /api/v1/realtime/token`). The claims are the membership, tenant, slug and name, with audience `cb-chat`. The gateway verifies it with a secret it shares with the API.
- **Where sockets come from:** sockets are only accepted from workspace pages (`<slug>.<base domain>`). A member can only join their own `tenant:<id>` channel.
- **Writes and events:** every write goes through the API. The API's events arrive on the Redis channel `cb:events` and are relayed to the right tenant.
- **Presence:** Phoenix Presence tracks who's online.

## Consequences
- The gateway stores no data, so losing it loses nothing; clients reload from the API after reconnecting.
- Elixir isn't needed on developer machines: the service builds and tests in Docker (`docker build --target test services/chat`).
- Full chat (channels, DMs, threads, the Slack option) arrives in Phase 3 on this base.
