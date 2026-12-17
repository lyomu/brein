# 0004. Postgres with row-level security isolates tenants; plain JDBC, not JPA

**Status:** Accepted · 2026-12-17

## Context
One tenant must never see or change another's data, even if application code has a bug. AI retrieval needs vectors next to the data.

## Decision
- **Postgres with pgvector.** Every tenant-owned table has `tenant_id` and a row-level security policy, `tenant_id = cb_current_tenant()`. That function reads `app.tenant_id`, which is set for each transaction.
- **Two database roles.** Migrations (Flyway) run as the owner. The API connects as `cb_app`, which owns nothing, so RLS always applies to it. A transaction with no tenant set sees no rows: the database fails closed.
- **The tenant is set by a transaction manager.** `TenantAwareTransactionManager` runs `set_config('app.tenant_id', …, true)` at the start of every transaction, from the tenant the request's host resolved to.
- **References carry the tenant id.** Foreign keys between tenant tables include `tenant_id`, for example `(tenant_id, department_id)`. Postgres checks foreign keys without RLS, so a plain foreign key would let one tenant reference another tenant's row by guessing its id.
- **Cross-tenant work goes through named functions.** The few jobs that need it (listing a login's workspaces, member counts for the platform, claiming outbox events) use `SECURITY DEFINER` functions.
- **The audit log is append-only.** `cb_app` may insert and read, never update or delete.
- **Data access is plain JDBC** (Spring `JdbcClient`), not JPA. The SQL that runs is the SQL you read, so it's obvious which queries RLS filters, and there's no hidden lazy loading outside a transaction (where no tenant would be set).
- **Events use a transactional outbox.** They're written in the same transaction as the change, then published to Redis with retries and back-off, and set aside as `dead` after the maximum attempts.

## Consequences
- `TenantIsolationIT` checks every one of these rules against a real database.
- Creating the `vector` extension needs a superuser or the database owner, which self-hosters must provision.
- More SQL to write than with JPA; in return, no ORM surprises around tenancy.
