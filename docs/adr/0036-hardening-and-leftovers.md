# ADR 0036: Hardening, volume findings and the work leftovers

Status: Proposed, for the owner to review. Follows ADR 0035 (release readiness).

## Context

ADR 0035 listed what was left before launch that I could build without waiting for you. This records the choices made while building those, and what they cost.

## Decisions

1. **Rate limits per person, not per address.** AI calls (20 a minute), exports (6) and search (120) are counted per signed-in person in Redis (`cb.rate-limit.*`). Over the limit gives 429 with `Retry-After`. If Redis is down the limit is skipped rather than blocking work. Why per person: a whole office shares one address, and the limits exist to stop a runaway script or loop, not to share out capacity.
2. **A permission table as a test.** `PermissionMatrixIT` states, row by row, which role (owner, member, guest, stranger) may use which endpoint. The earlier sweeps only catch crashes; this one caught a real gap (guests could list custom roles, fixed).
3. **Volume findings, not a verdict.** I seeded a throwaway workspace (500 people, 400 projects, 150,000 tasks, 20,000 pages) and load-tested it. The project list got 7 times faster after I replaced a per-project subquery with one grouped join. After that, the mid-size workspace (100 people, 10,000 tasks, 2,000 pages) passes the 500 ms target (worst 340 ms). The large one does not (worst p95 about 2.5 s with 20 parallel users on one laptop). The cause is size of response: the wiki page list sends the whole tree (3.5 MB at 20,000 pages), the project list 195 KB, the member list 140 KB. **Consequence: list endpoints need paging before a company of that size.** I did not change the API shape without your say.
4. **Backups include files, and can be encrypted.** `infra/tools/backup.sh` dumps the database and tars the MinIO volume; with `BACKUP_PASSPHRASE` set it encrypts (AES-256) and it prunes after `KEEP_DAYS` (30). The restore check now also compares the uploaded-file count.
5. **A script-blocking CSP, report-only first.** Every page gets a fresh nonce; the policy allows scripts only with that nonce. It is sent as `Content-Security-Policy-Report-Only` and violations are logged (`/api/csp-report`). Setting `CSP_ENFORCE=true` enforces it. I did not enforce it because nobody has looked through the app in a browser yet, and a wrong policy would show as a blank page. Turn it on after a browsing session shows no `[csp]` log lines.
6. **Prometheus metrics: one new dependency.** `micrometer-registry-prometheus` (the standard Spring adapter; no other code). `/actuator/prometheus` is closed unless the caller sends `Authorization: Bearer <METRICS_TOKEN>`; with no token set it stays closed. Plain `/actuator/metrics` stays platform-admin only.
7. **Upgrade rehearsal.** `UpgradeRehearsalIT` builds a database at migration V15 with real rows, then applies every later migration. This is what proves a customer on an old version can upgrade without losing data.
8. **Audit log screen** at Admin > Audit: filter by action, person, and "show older". Same permission as the API (managers only).
9. **Portfolios, templates, risks and status reports (V39).**
   - A portfolio groups projects. The roll-up counts only projects the reader can open and says how many it left out, so it can't reveal a private project's existence beyond a number. Adding a project needs edit rights on it.
   - A template stores milestones and tasks (subtasks included), with due dates as day offsets from the project start. Saving needs edit rights; any member may start a project from one; the starter becomes its owner, as with any new project. Assignees are not copied.
   - Risks score likelihood times impact (1 to 3 each). A status report is on track, at risk or off track; the latter two notify the project's owner.
10. **Wiki embedding of task views** (list or board of one project, read as the viewer) and a **project picker in the Studio**, both replacing places that asked for a typed id.
11. **MinIO scoped user.** The compose file runs MinIO with its root user. For production, create a user limited to the one bucket (operator commands in docs/operations.md). I did not automate it because the `mc` image isn't available in this environment, and I would not ship an untried script.

## Update · 2026-12-26: programmes, portfolio goals, template editing, risk history
- **Programmes** (V71, `portfolios.parent_id`): a portfolio can sit inside one top-level portfolio, which then acts as a programme. Only one level: a programme can't sit inside another portfolio, a portfolio with portfolios inside can't be moved under one, and there are no loops. Putting a portfolio under another needs edit rights on that one. A programme's figures cover its own projects and its portfolios' projects, each project counted once, and as before only projects the reader can open (the rest are a number). Deleting a programme leaves its portfolios standing at the top.
- **Goals a portfolio serves** (`portfolio_goals`, up to 10, archived goals refused). The portfolio page shows them as links to the goal; the goal shows the portfolios serving it.
- **Editing templates:** `GET` and `PATCH /project-templates/{id}` change a saved template's name, description, milestones and tasks; the author or someone who manages the organisation may. Every save checks the shape: names and titles present and within the database limits, priorities 0 to 4, day offsets within ten years, and a subtask's parent listed before it (so starting a project can create parents first); at most 100 milestones and 500 tasks. Work → Projects → Templates lists them and edits them; anyone else sees them read-only.
- **Risk history:** a risk's edits record which fields changed, from what to what (likelihood, impact, status, owner by name, title; details and plan only as "changed"); an edit that changes nothing records nothing. `GET /risks/{id}/history` reads it for anyone who can open the project, and a History button on each risk shows it. Risks logged, edited and deleted also appear in the project's Activity.

- A new dependency (Prometheus adapter).
- CSP stays report-only until you enforce it.
- The large-workspace failure is documented, not fixed; the fix is paging.
- Rate-limit numbers are guesses; adjust in config after real use.

## For you to decide

- When to enforce the CSP.
- Whether to page the large lists now or when a customer needs it.
- The rate-limit numbers.
