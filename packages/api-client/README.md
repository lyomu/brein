# API client

The typed TypeScript client for the Company Brain API (ADR 0007).

- `openapi.json` is the API's contract. The API's integration tests write it on every run (`OpenApiExportIT`).
- `src/schema.d.ts` is generated from it. Don't edit it by hand.
- `src/index.ts` exports `createApiClient()` (openapi-fetch, with the CSRF header handled) and `Schema<'Name'>` types.

To regenerate after changing the API:

```sh
cd services/api && ./mvnw verify            # exports openapi.json
pnpm --filter @company-brain/api-client generate
```
