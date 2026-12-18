# System-wide offline: plan (tracker item p1-27, not started)

Goal: the whole product keeps working without a connection: open the app, read what you have seen, make changes, and have them sync safely when the connection returns. Part 3 above is the wiki-only first step and its store and queue are designed to be reused.

## Principles
- **Offline-first reading, queued writing.** Reads come from a local cache; writes go to an outbox and are sent in order when online.
- **Permissions stay on the server.** The device only holds what the person could already read. On reconnect the server re-checks every queued change; a refused change is kept and shown, never dropped silently or forced through.
- **Per-person, per-workspace storage, wiped on sign-out.** Cache keys include host (tenant), member id and a schema version. Sign-out, deactivation or a "remote wipe" signal clears it. Data on the device is not encrypted at rest at first; encrypt later with a key held in memory (WebCrypto) if the owner needs it. Never cache AI conversations or anything marked sensitive without a decision.
- **Honest UI.** An always-visible connection state ("Offline", "Syncing 3 changes", "2 changes need attention"), and disabled or labelled actions that can't work offline (AI, search over the whole company, sharing changes, invites).

## Phases
1. **App shell (service worker).** Add a service worker (Serwist, the maintained Workbox-based option for Next.js; a new dependency, justified for caching the app's own files) that precaches the built JS, CSS, fonts and icons and serves the shell for navigations when offline. Web app manifest so it can be installed. Never cache `/api/*` responses in the worker, and never cache auth pages or the CSRF endpoint. Check it works per tenant subdomain, behind sign-in, and updates cleanly on new deploys (a "new version, reload" prompt, never a silent mid-edit swap).
2. **Read cache for data.** One IndexedDB layer under `useData` (stale-while-revalidate): show the cached copy instantly, refresh when online, keep it by key. Whitelist which resources are cached (people directory, wiki pages and tree, tasks, calendar, notifications, chat history as they are built); each module registers its keys and a size budget with least-recently-used eviction.
3. **Write outbox.** A generic queue of requests (method, path, body, an idempotency key, created time) stored in IndexedDB, replayed in order with backoff. The API needs **idempotency keys** on creating and changing endpoints (a header, stored server-side for a day) so a retried request never duplicates. Optimistic UI updates the local cache at once and reconciles when the server answers. Conflict policy per resource: Yjs merges for wiki text; "last write wins with a visible notice" for simple fields (profile, task status); explicit "keep mine / take theirs" for the rest.
4. **Realtime catch-up.** On reconnect, the socket resumes from the last event seen (the outbox to `cb:events` already numbers events) or falls back to a full refresh of cached keys; presence and live cursors simply rejoin.
5. **Module by module opt-in.** Each new module declares what it supports offline (read, write, neither) in a small registry, so the UI and tests know. Chat: read cached history and queue messages. Calendar and tasks: read and queue edits. Search and AI: online only.
6. **Safety and operations.** Storage quota handling, a "Clear offline data" button in settings, an admin setting to disable offline for a workspace (self-hosted and regulated customers), and audit entries for changes that sync late (original time and device time recorded).

## Decisions needed from the owner before building
- Which modules must work offline first (suggested: wiki, people directory, tasks, notifications).
- Whether data on the device needs encryption at rest, and whether admins need remote wipe.
- Whether a late-synced change from days ago should be accepted or require review.

## Tests and verification (when built)
Service worker and cache tests with a fake IndexedDB; outbox replay, ordering, idempotency and rejected-change handling tests (API and web); an isolation test that one person's cache is never read by another on the same browser; manual check with the browser's offline mode across sign-in, reload, install and a new deploy.
