# Running Company Brain on your own servers

Written for the person who will install and look after it. This is the first version of the packaging (plan item p5-05). It has been checked as far as a config file can be checked (the Compose files resolve and the licence code is tested), but **it has not been installed on a clean server or a real cluster**. Expect to find rough edges the first time.

## What you need

- A machine or cluster that can run containers.
- PostgreSQL 17 **with the pgvector extension** (the `pgvector/pgvector:pg17` image has it), and three database users: an owner that runs migrations, an app user the API connects as, and a platform user for the admin console. The app and platform users must not be superusers, because row-level security is what keeps workspaces apart.
- Redis 7, an S3-compatible store (MinIO is fine) and a mail server (SMTP).
- Three DNS names and a certificate that covers them: `app.your-domain`, where every workspace lives (at `app.your-domain/w/<workspace>`, ADR 0052), `admin.your-domain` for platform admins, and `your-domain` itself for the public site and sign-up. No wildcard is needed: workspaces don't get names of their own, and there are no custom domains.

## Option 1: Docker Compose (one server)

1. Copy `infra/compose/.env.example` to `.env` and change every secret. `SECRETS_KEY`, `SECRETS_SALT`, `CHAT_TOKEN_SECRET` and `CHAT_SECRET_KEY_BASE` must each be at least 32 characters and must stay the same across upgrades (changing `SECRETS_KEY` makes stored integration secrets unreadable).
2. Set `BASE_DOMAIN`, `PUBLIC_URL_PATTERN` (for example `https://{slug}.your-domain`; `{slug}` is only ever `app` or `admin`), `COOKIE_SECURE=true`, a real SMTP host in the API settings, and a platform admin email and password. Keep `PLATFORM_REQUIRE_MFA=true`.
3. Set `CB_VERSION` (and `CB_REGISTRY` if you mirror the images) in `.env`.
4. Start it:
   `docker compose -f docker-compose.yml -f docker-compose.selfhost.yml --env-file .env up -d`
5. Put a reverse proxy with that certificate, answering for those three names, in front of port 3000 (web) and port 4000 (chat sockets, path `/socket`).

## Option 2: Kubernetes (Helm chart in `infra/helm/company-brain`)

The chart installs the API, web app and chat gateway. Postgres, Redis and storage are yours to provide (managed services are the usual choice). Create a Secret with the same secret names as `.env.example` (`SECRETS_KEY`, `SECRETS_SALT`, `CHAT_TOKEN_SECRET`, `SECRET_KEY_BASE` for chat, `DATABASE_OWNER_PASSWORD`, `DATABASE_APP_PASSWORD`, `DATABASE_PLATFORM_PASSWORD`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, and any AI keys), then:

`helm install company-brain infra/helm/company-brain --set image.tag=1.0.0 --set baseDomain=your-domain -f my-values.yaml`

The chart has **not been linted or installed** (Helm was not available where it was written).

## Known limits of this packaging

- The web app's chat address (`NEXT_PUBLIC_CHAT_URL`) is fixed when the web image is built, so a self-hoster currently has to build the web image with their own address. Making it a run-time setting is a small follow-up.
- No images are published yet; `ghcr.io/your-org` is a placeholder.
- One API instance runs the background jobs (schedules, retention); with several API replicas those jobs run on each. They are written to be safe to repeat, but a leader election would be cleaner.

## Licence keys

A vendor-issued install sets `LICENCE_REQUIRED=true`, `LICENCE_PUBLIC_KEY` (the vendor's public key) and `LICENCE_KEY` (the licence text). The licence says who it is for, how many people the **whole install** may have, and when it ends. After the end date there is a 30-day grace period. Without a valid licence the install refuses to add people or workspaces; **people already in keep signing in and keep their data.** The status is shown in the platform console (`/api/v1/platform/licence`).

The vendor makes licences with `infra/tools/LicenceTool.java` (plain Java, no build): `java LicenceTool.java keys private.key public.key` once, then `java LicenceTool.java sign private.key "Customer Ltd" 50 2027-06-30T23:59:59Z` for each customer. The private key never goes on a customer install.

The vendor records each licence in their console (Installs), which checks it against their public key and gives a **check-in token**, shown once. Check-in is **off** unless the install sets both `INSTALL_CHECK_IN_URL` and `INSTALL_CHECK_IN_TOKEN`. When on, once a day the install sends a random install id, its version (`CB_VERSION`) and how many workspaces and people it has, and nothing else; the reply says what the newest release is. The install's console shows this under This install, along with its licence. Billing and revenue pages don't appear on a self-hosted install.

## Per-install AI and sign-in settings

Each install brings its own keys; nothing is shared with the vendor (apart from the optional check-in above):

- **AI:** `ANTHROPIC_API_KEY` and the `AI_ROUTE_*` model lists. Leave the key empty to run without AI. Text sent to the assistant goes to Anthropic, so read their data terms first.
- **Search by meaning:** `EMBEDDINGS_PROVIDER` and its settings, or a self-hosted embeddings server (compose profile `embeddings`).
- **Meeting audio to text:** `TRANSCRIPTION_URL`, or the bundled Whisper (compose profile `transcription`).
- **Sign-in with Google, Microsoft, GitHub, Slack:** each workspace owner enters their own provider details under Administration; for Google Workspace, Microsoft 365 and GitHub the OAuth app client ids go in the API settings (see the integration settings in `.env.example`).
- **Single sign-on for people:** configured per workspace by its owner (Administration, Single sign-on).

## Upgrading

1. **Back up first.** Dump the database (`pg_dump`) and copy the object store. This is the only way back, because migrations only go forward.
2. Read the release notes for anything marked "needs action".
3. Set the new `CB_VERSION` (or `image.tag`) and apply it. The API runs its database migrations itself on start, as the owner user, before it accepts requests. Run one API instance first if you want to watch the migration finish.
4. Check `/actuator/health` on the API and the platform console's health panel (it shows the schema version and any failing events or integrations).
5. **Needs action once, when coming from a version before the platform console had its own login (schema V49):** create that login before starting the new version, as a database administrator, and set `DATABASE_PLATFORM_USER` and `DATABASE_PLATFORM_PASSWORD` to match:
   `create role cb_platform login password 'a long random password';`
   A new Compose install does this itself. Without the login the API stops at start-up and names what is missing.
6. **Rolling back:** restore the database dump and start the previous version. Never run an older version against a newer database.
