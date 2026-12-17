# 0006. One build that runs as SaaS or self-hosted

**Status:** Accepted · 2026-12-17

## Decision
- All configuration comes from environment variables; the same images run in our cloud or a customer's.
- `infra/compose/docker-compose.yml` runs everything on one machine: Postgres with pgvector, Redis, MinIO, Mailpit, the API, the chat gateway and the web app.
- Only open, self-hostable dependencies (no managed-only cloud services) in the core.
- Secrets have no production defaults. The API refuses to start without an encryption key of at least 32 characters, and so does the chat service without its secrets.

## Consequences
- Every new dependency must have a self-hostable option.
- Kubernetes manifests and Helm charts are Phase 5 work; compose is the reference until then.
