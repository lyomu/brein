# 0007. REST with an OpenAPI contract; the web client is generated

**Status:** Accepted · 2026-12-17

## Decision
The API is REST under `/api/v1`, documented by springdoc at `/v3/api-docs`. `OpenApiExportIT` writes it to `packages/api-client/openapi.json` on every integration-test run, and the TypeScript client is generated from that file with openapi-typescript and openapi-fetch.

## Status in Step 1
The contract can only be exported once the integration tests have run (they need Docker). Until then the web app uses a small hand-typed client, `apps/web/src/lib/api.ts`. Switching it to the generated client is the first follow-up after the first test run.

## Consequences
- A change to the API that breaks the web app shows up as a TypeScript error, not a runtime surprise.
- Errors use RFC 9457 problem details, with a stable `code` and a `detail` safe to show people.
