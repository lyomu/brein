# API client

`openapi.json` here is the API's contract. The API's integration tests write it on every run (`OpenApiExportIT`). The typed TypeScript client will be generated from it (ADR 0007). Until it is, the web app uses the hand-typed `apps/web/src/lib/api.ts`.
