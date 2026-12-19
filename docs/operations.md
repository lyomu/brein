# Operating Company Brain

For whoever runs an install: what to watch, what to do when it breaks, how to ship and how to go back. The numbers marked *proposed* are mine, not yours; decision d-14 is where you set the real ones.

## What to watch

| Signal | Where | Healthy |
|---|---|---|
| Is it up | `GET /actuator/health` (API), `/api/v1/platform/operations/health` for a platform admin | `UP`; database, Redis and migrations all green |
| Service metrics | `GET /actuator/metrics` and `/actuator/metrics/<name>` as a **platform admin** (workspace owners and strangers get 403) | `http.server.requests`, `jvm.memory.used`, `hikaricp.connections.active` |
| One request's story | every response has `X-Request-Id`; the same id is in every log line it caused (`[id]` after the level) | search the logs for the id a user quotes |
| Slow requests | log line `Slow request: GET /x took N ms` for anything over one second | none in a normal hour |
| AI spend | Admin > AI usage; per-workspace budget alert | under the budget |
| Integration health | Admin > Integrations: `connected`, `degraded` (1 to 2 failures), `error` (3+) | `connected` |
| Backups | run `infra/tools/backup-restore-check.sh` | `RESTORE CHECK PASSED` |

Prometheus: `/actuator/prometheus` answers only to `Authorization: Bearer $METRICS_TOKEN` (closed when unset). The older note follows: a real metrics pipeline needed one library, `micrometer-registry-prometheus`, now added (ADR 0036); I did not add a dependency without asking. Until then the JSON metrics above and the logs are what there is.

## Service-level objectives (*proposed*, for d-14)

- **Speed:** p95 under 500 ms for reads (blueprint 10.5). Measured 238 ms worst case at 20 parallel users on demo data through the web proxy: `node infra/tools/load-test.mjs`.
- **Availability:** 99.5% a month for the API (about 3.6 hours down allowed). Raise it when you have a standby database.
- **Data safety:** a restore must work (check weekly); at most 24 hours of data lost (daily backup) until continuous archiving is set up.
- **AI answers:** the evaluation suite (Admin > AI evaluation) passes before each release.

## When something breaks

1. **Say so.** Post in the incident channel with the time and what people see. Note who leads.
2. **Look.** Health endpoint; then logs around the time (`docker compose logs api --since 15m`); then the request id from a user's screenshot.
3. **Stop the bleeding before finding the cause.**
   - One workspace affected: suspend or fix it from the platform console (feature flags can switch a module off for one workspace).
   - AI misbehaving or costing too much: set the workspace budget hard stop, or remove the provider key and restart; everything else keeps working.
   - A bad release: roll back (below).
   - A provider outage: nothing to do; integrations show `degraded` and recover by themselves.
4. **Data problems:** never fix data by hand in production without a fresh backup first (`pg_dump -Fc`).
5. **After:** write what happened, why, and what will stop it recurring; add a test.

A leaked key or a suspected data exposure is a different process: rotate the key first, then follow your breach-notification duties (GDPR gives 72 hours to the regulator). The audit log (`audit_log`) shows who did what.

## Shipping a release

1. Everything merged; the pipeline (`Jenkinsfile`) is green: types, web, design system, the whole API suite including the release gates, chat tests, dependency audit, image builds, smoke test.
2. Tag it. The tag becomes the image version (`CB_VERSION`).
3. Back up the production database. Run `infra/tools/backup-restore-check.sh` against a copy.
4. Deploy to staging, click through `docs/browser-walkthrough.md`.
5. Deploy to production (Helm chart or compose). Migrations run when the API starts; they are forward-only.
6. Watch health, slow-request lines and error rate for an hour.

## Going back

- **Code:** redeploy the previous image tag. The previous API version can run against the new database **only** if the migration was additive (new tables or columns). Migrations that drop or rename something say so in their file header and need a restore instead.
- **Data:** restore the backup taken in step 3 (`pg_restore`), accepting the loss since then.

## Backups

- **Postgres:** `pg_dump -Fc` daily, kept 30 days, copied off the machine. `infra/tools/backup-restore-check.sh` proves the dump restores: same tables, same row counts, same row-level-security policies, same migrations.
- **Files (MinIO):** `infra/tools/backup.sh` also tars the MinIO volume. Set `BACKUP_PASSPHRASE` to encrypt both files (AES-256) and `KEEP_DAYS` to change how long they are kept (default 30). Schedule it daily (cron or the Jenkins job) and copy `backups/` off the machine. The restore check covers the database and the uploaded-file count.
- **MinIO user for production:** do not run the app as the MinIO root user. With the `mc` tool: `mc admin policy create local cb-files policy.json` (allow `s3:*` on `arn:aws:s3:::<bucket>` and `/*` only), `mc admin user add local cb-app <secret>`, `mc admin policy attach local cb-files --user cb-app`, then set the app's `MINIO_*` keys to that user. Not run here.
- **Redis:** holds only throttles and short-lived state; no backup needed.
- Backups contain every workspace's data and must be encrypted and access-controlled like production. A workspace erased at a customer's request stays in older backups until they age out (30 days); say so in the privacy notice.

## Secrets

Keys live in the environment (`infra/compose/.env`, or Kubernetes secrets for Helm), never in the repository. Set `COOKIE_SECURE=true` behind HTTPS, and send `Strict-Transport-Security` from the HTTPS proxy.

## Switches added in ADR 0036

- `CSP_ENFORCE=true` (web): enforce the script-blocking policy. Default is report-only; look for `[csp]` lines in the web log first.
- `METRICS_TOKEN` (API): bearer token for `/actuator/prometheus`.
- `cb.rate-limit.ai-per-minute` (20), `export-per-minute` (6), `search-per-minute` (120): per person.
- Large workspaces: the wiki tree, project list and member list are not paged; expect slow responses past a few thousand pages or hundreds of projects (`infra/tools/load-volume.sh` reproduces this).

### Mail settings added with attachments and health

- `CB_MAIL_CLAMAV_HOST` (compose sets `clamav`) and `cb.mail.clamav.port` (default 3310): the virus scanner. Blank means attachments stay unscanned and downloads are off.
- `cb.mail.image-proxy.max-bytes` (5 MB) and `timeout-millis` (8000): the picture proxy for linked pictures in mail. `allow-private-hosts` and `allow-plain-http` exist for tests only and must stay off. Rate limit: `cb.rate-limit.mail-image-per-minute` (300).
- `cb.mail.route-order` (default `postmark,ses`): the order sending providers are tried.
- Admin > Mail setup shows a Mail health section for managers. Look there first when someone says mail is late.
