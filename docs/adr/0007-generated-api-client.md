# 0007. REST with an OpenAPI contract; the web client is generated

**Status:** Accepted · 2026-12-17

## Decision
The API is REST under `/api/v1`, documented by springdoc at `/v3/api-docs`. `OpenApiExportIT` writes it to `packages/api-client/openapi.json` on every integration-test run, and the TypeScript client is generated from that file with openapi-typescript and openapi-fetch.

## How it works
- Every field in the contract is required unless marked `@Nullable` in the Java record, and fixed value sets are enums, so the generated types are strict.
- `ApiTypeNamesTest` fails if two API types share a simple name. springdoc would otherwise merge them into one schema, which happened once: tenant and platform sign-in results were both called `LoginResult`.
- The web app calls the API only through `createApiClient()` from `@company-brain/api-client`.
- To regenerate after an API change: `./mvnw verify` in `services/api`, then `pnpm --filter @company-brain/api-client generate`.

## Consequences
- A change to the API that breaks the web app shows up as a TypeScript error, not a runtime surprise.
- Errors use RFC 9457 problem details, with a stable `code` and a `detail` safe to show people.
