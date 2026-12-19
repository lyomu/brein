# ADR 0035: Release readiness (Phase 6)

Status: proposed, for the owner's review. Covers p6-01 to p6-16.

## What I decided and why

1. **Gates are tests, not documents.** Each release gate has an automated check that fails the build if it breaks (`ReleaseGatesIT`, `AuditCoverageIT`, `AiToolGatesIT`, `JourneysIT`, `ObservabilityIT`), so the gates stay true as the product grows. `docs/release-gates.md` lists each gate with its evidence and what is still open.
2. **Sweep the whole API contract rather than hand-pick endpoints.** The test reads the published OpenAPI document and tries all 432 operations as a stranger, a guest and an owner. A new endpoint is covered the day it exists. The cost is that it finds crashes and open doors, not "this role should not have this permission"; that needs a human-written table.
3. **Audit was incomplete where it matters most.** Money (budgets, expense decisions, payments), people (leave decisions, offboarding), asset handouts and service-desk decisions wrote no audit rows. They do now. This changes behaviour (more audit rows) but no API.
4. **Backup is proven by restoring.** A dump that has never been restored is a hope. `backup-restore-check.sh` restores into a scratch database and compares against the original.
5. **Load test has no dependency.** A 90-line Node script instead of k6 or JMeter: enough for the 500 ms check on reads, and it runs in the pipeline. A dedicated tool is worth adding for realistic mixes.
6. **Observability without a new library.** Request ids, a slow-request log and JSON metrics for platform operators. Prometheus-format metrics need `micrometer-registry-prometheus`; I did not add a dependency unasked.
7. **Security headers in the web app, HSTS at the proxy.** The CSP I added blocks framing and form hijacking; a script-blocking CSP needs nonces and is listed as remaining. HSTS is a build-time setting in Next.js, so it belongs on the HTTPS proxy.
8. **Pipeline as a Jenkinsfile.** You asked for Jenkins in your working agreements. Each stage is a plain command, so another CI can reuse it. Deploys wait for a person.

## Consequences

- The full API suite is longer (new sweeps add about a minute).
- The sweeps skip a few destructive paths (erasure, deletion, deactivation) in the write sweep, since they would end the walk; those have their own tests.
- Several gates cannot be closed by me: browser end-to-end tests (Playwright), a penetration test, a manual accessibility audit, a real CI run, a staging environment, real providers, and decisions d-06, d-13, d-14.

## Decisions for the owner

- Playwright for end-to-end tests (a development dependency).
- Prometheus metrics library and a monitoring service.
- Real SLO numbers (my proposals are in docs/operations.md).
- Who does the penetration test and the accessibility audit.
