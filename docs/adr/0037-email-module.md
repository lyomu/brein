# ADR 0037: Email module (foundation slice)

Status: Proposed, for the owner to review. Source: the "Brain email module: build spec" doc and its architecture whiteboard.

## What is built so far (slices 1 to 3 of 8; see the updates at the end)

Layers 1 and 2 of the spec's build order, and the connection part of layer 3:

- **Data model (V40):** domains, mailboxes, shared-inbox members, folders, threads, messages (with a full-text column), attachments, the outbound queue, suppressions, thread notes and entity links. All have `tenant_id` and row-level security; all are in the tenant-isolation test.
- **Credential vault:** mailbox passwords are sealed with a key worked out per workspace from the master key and the workspace id. They are never returned by the API or logged. Disconnecting a mailbox wipes its stored credential.
- **Domain setup:** add a domain, get the DNS records to publish (verify token, SPF, three DKIM CNAMEs, bounce MX, optional DMARC and inbound MX), check them against DNS, and mark the domain verified when every required record passes. An existing SPF record is never duplicated: the screen shows the merged value to use. The main MX record is never touched. A daily watcher (switch `cb.mail.worker-enabled=true`) re-checks verified domains and notifies the person who set the domain up if a record breaks.
- **Mailbox connection:** server settings are found from the address (a few known hosts, then the domain's SRV records, then `imap.<domain>`). The settings are tried against the real host before anything is saved. Personal mailboxes are visible only to their owner (not even workspace managers); shared inboxes are connected by managers and visible to their members and to managers. Guests get no mail.

## Decisions

1. **Java, inside the existing API, not a separate service yet.** The spec asks for separate sync and send workers. They will be scheduled workers in this module, switched on by configuration, so a deployment can run them in their own instances of the same image. This avoids a second codebase before there is load to justify it. Jakarta Mail is already in the project through the mail starter, so no new dependency yet.
2. **Open questions from the spec, answered with defaults you can change:**
   - Brain's mail domain: `mail.brain.example` (placeholder; set `cb.mail.brain-domain`). **You must supply the real one.**
   - Backfill: 90 days by default per mailbox, adjustable up to 10 years.
   - After disconnecting: synced mail is kept 30 days, then removed (the clean-up job comes with the sync slice).
   - Registrar guides: not built; first candidates Cloudflare, GoDaddy, Namecheap.
3. **Per-tenant key by derivation, not a key service.** The spec says envelope encryption with a KMS or Vault. For now each workspace's key is derived from `SECRETS_KEY`; moving the master key into a KMS later changes one class (`MailVault`).
4. **No network call inside a database transaction.** Connecting a mailbox checks first, tries the host outside any transaction, then saves.

## Not built yet (in the spec's order)

3. IMAP sync: backfill, IDLE with polling fallback, incremental sync, write-back of read/move/delete, a lease so only one worker owns a mailbox. Needs a test mail server (GreenMail, a test-only dependency).
4. Outbound queue with SES, Postmark and own-SMTP routes, retries, bounce webhooks, DKIM alignment, undo-send. Provider adapters would be tested against stand-in servers; real SES and Postmark accounts are yours to supply.
5. Inbox screens: thread list, reader (sanitised HTML in a sandboxed iframe, remote images blocked), composer, search.
6. Shared inboxes: assignment, status, notes, collision warning through the Elixir gateway, service-desk tickets.
7. Brain layer: auto-linking to CRM contacts, embeddings, AI drafts (never sent without a person), email to task. Mail is **not** among the sources you approved for AI context (d-06), so this waits for your decision.
8. Monitoring: per-mailbox sync lag, queue depth, an admin health view. Domain and mailbox screens in the admin console (the API for them is done).

## Consequences

- No mail can be read or sent yet; this slice only sets up and proves the connection.
- Until the real Brain mail domain is set, the DNS records shown are placeholders.

## Update: slices 2 and 3 (sync and sending)

**Sync (layer 3).** A worker (`cb.mail.worker-enabled=true`) syncs each mailbox about every minute. One worker owns a mailbox at a time through a lease in the database. New mail is fetched by UID in batches of 100 per folder; the first sync honours the mailbox's backfill days and skips older mail. Threads join by Message-ID, In-Reply-To and References, and by subject plus shared people (30 days) only when those headers are missing. Flags and removals are mirrored for the newest 200 messages per folder. A changed UIDVALIDITY wipes and refetches that folder. Reading, starring and deleting in Brain are written back to the mail host. Reading to sync never marks mail read (IMAP peek). Raw messages and attachments go to object storage when it is configured. A mailbox that fails goes to "needs attention", its creator is notified once, and Brain retries hourly. Tested against a real IMAP server (GreenMail, test-only dependency).

**Not as the spec says:** live updates use **polling every minute, not IMAP IDLE**, so new mail can take up to a minute, not 10 seconds. IDLE needs a long-lived connection per mailbox and is a separate piece of work. QRESYNC/CONDSTORE is not used (UID comparison only). Older mail beyond the backfill window is not loaded in the background.

**Sending (layer 4).** Send puts the message in a queue, held 8 seconds (undo send). A sender checks every 5 seconds and tries Amazon SES, then Postmark, then the company's own SMTP server. A refused or unreachable route moves on to the next; a refusal of the message itself (4xx other than 401, 403, 429) stops and shows the reason; if every route is down the message waits and retries with backoff (up to 6 tries, then fails). Brain's routes are used only for a verified domain; a mailbox can be set to use its own SMTP only. A copy is saved to the Sent folder for Brain routes. Bounce and complaint notices arrive at a per-workspace address (shown to managers) and put the address on a suppression list; later sends drop those addresses. Tested with stand-in SES and Postmark servers and a real SMTP/IMAP server. `Sigv4` in the storage module is now public so SES requests can be signed.

**Known gaps in sending:** if the process dies between the provider accepting a message and Brain recording it, the message is re-sent after 10 minutes, so a duplicate is possible. DKIM signing is done by SES or Postmark through the CNAME records, not by Brain. SNS subscription confirmations for SES must be confirmed by hand. Real SES and Postmark accounts have not been used.

## Update: slice 4 and web screens

- Shared inboxes: assignment, status, internal notes, links to tasks, pages and CRM leads (auto-linked by sender address), and a collision warning. The warning uses Redis keys with a 30 second life, not the Elixir gateway.
- Managers can see that a shared inbox exists, but can read its mail only if they are members.
- Web: the inbox is at `/mail` (under Communication) and the setup screen at `/admin/mail`. Messages show as plain text only; formatted mail is not rendered yet.
- Still not built: IDLE, sanitised HTML, attachment scanning and download, AI features (mail is not an approved AI source), monitoring.

## Update: IDLE and formatted mail

- **IDLE.** `MailIdleWatcher` holds an IMAP IDLE connection to the inbox of every healthy mailbox, so the host tells Brain when mail arrives and the sync runs at once. One shared thread watches all connections (the Angus `IdleManager`). Connections are renewed every 20 minutes, since many hosts drop a silent IDLE after 30. The one-minute poll stays as the safety net, so a dropped connection only costs seconds. Only the inbox is watched; other folders arrive on the poll. The Angus mail library was already on the runtime path through the mail starter; it is now named at compile scope so this class can use it. New switch: `cb.mail.idle-reconcile-millis` (default 30000).
- **Formatted mail.** The server keeps the HTML as received (up to 500 KB, V42). The browser cleans it with DOMPurify (a new web dependency, chosen by the spec: it is the standard, maintained cleaner), then shows it in a frame with `sandbox` (no scripts, no same-origin), a content rule that allows no scripts, frames or outside requests, and `no-referrer`. Pictures from other servers are held back until the reader presses "Show pictures", because loading them tells the sender the mail was opened. Links open in a new tab with `noopener`. A reader can switch to plain text.
- **Not done:** inline (cid) pictures, an image proxy that hides the reader's address when pictures are shown, IDLE on folders other than the inbox.

## Update: attachments, health, and the owner's answers

**Owner's answers (recorded).**
- Mail may be used as AI context, but only mail the asker can open (their own personal inbox and shared inboxes they belong to). Not built yet. Permission is checked before anything reaches a model, and until d-06 (Anthropic's data terms) is settled only demo data may be used.
- Postmark is the first sending provider, SES the backup, then the mailbox's own SMTP. The order is the setting `cb.mail.route-order` (default `postmark,ses`).
- ClamAV is the virus scanner, running as a compose service.
- Brain's own mail domain is not decided. The placeholder `mail.brain.example` stays, and the health view warns while it is in use.
- Defaults confirmed: 90-day backfill, 30 days' retention after a mailbox is disconnected.

**Attachments.** Each received attachment is stored (when a file store is set up), then scanned by the worker through the ClamAV protocol. States: pending, clean, infected, skipped (too large or not stored). Only a clean attachment downloads, and only for someone who can open the mailbox; anyone else gets "not found". An infected file's bytes are deleted, the manager is notified and the audit log records it. If the scanner is not configured, attachments stay pending and downloads say so; nothing is handed out unscanned. Downloads always arrive as a file (`attachment`, `nosniff`, no caching), never displayed in the page, and each download is audited. The scanner service needs about 1 GB of memory and a few minutes to load its signatures after a start.
- Known gap: the stored raw copy of a message (`.eml`) still contains the attachment inside it. Nothing can download it today; if a "view source" feature is added it must apply the same scan result.

**Mail health.** Managers see, per mailbox: state, time since the last sync (shown as behind after 10 minutes), whether a live connection is held, sent, waiting and failed in the last day, attachments waiting for a scan or blocked. Workspace-wide: addresses blocked after bounces, the oldest message waiting to send, broken sending domains, and warnings when the scanner, file store or live updates are off or the placeholder domain is in use. It is a view, not an alert; a mailbox that stops syncing still notifies as before.

## Update: inline pictures and the picture proxy

**The problem.** A formatted message can show pictures two ways: pictures that arrived inside it (inline, linked by `cid:`) and pictures it links to on the sender's server. The second kind is how senders learn that a message was opened, and fetching them from the reader's browser also reveals the reader's address and browser details. The frame that shows a message is locked down (no scripts, sandboxed), and it has no sign-in, so it cannot ask our server for anything itself.

**What I built.**
- **Inline pictures** are shown always, once the virus scan has marked the attachment clean (png, jpeg, gif, webp, up to 2 MB). The page fetches each one with the reader's own sign-in and hands it to the frame as data. The API now lists each attachment's `contentId` so the page can match `cid:` links.
- **Linked pictures** stay held back until the reader presses "Show pictures". Then the page asks `GET /api/v1/mail/messages/{id}/image?url=...`, and our server fetches the picture, so the sender sees our server's address, no cookies and a generic browser name. This does **not** stop the sender learning the message was opened, which is why it stays behind the button.
- The frame's content rule is now `img-src data:` always. It never allows an outside address, so even a bug in the cleaning step cannot make the frame contact a sender.

**Why the proxy is built so carefully.** A proxy that fetches addresses on request is a classic way into a company's internal network (a hidden link to a database or to a cloud metadata address). The defences, all tested:
1. It only fetches links that appear in the message the reader can open. It is not an open proxy.
2. Only `https` and the usual ports, no user name in the link. Every address the host resolves to must be public: loopback, private ranges, link-local (including 169.254.169.254), shared 100.64/10, multicast, unique-local IPv6 and IPv4-mapped IPv6 are refused.
3. It connects to the address it vetted, not to the name again, so a host cannot answer "public" for the check and "private" for the connection. Secure connections still verify the certificate against the host name.
4. At most 3 redirects, each vetted again.
5. Only real png, jpeg, gif and webp files (judged by their first bytes, not the server's claim), up to 5 MB, no compressed answers, 8 s timeouts. Vector pictures are refused because they can carry scripts.
6. 300 pictures a minute per person, a browser cache of an hour, `nosniff` and a sandbox rule on the answer.

**Settings.** `cb.mail.image-proxy.max-bytes` (5 MB), `timeout-millis` (8000), and two switches that exist only so tests can use a stand-in on the loopback address: `allow-private-hosts` and `allow-plain-http`, both off. Leave them off in any real deployment.

**Not done / honest limits.** The secure-connection path (certificate check, SNI) was not exercised against a real https server, only the plain path was, with the stand-in. Pictures inside CSS (`background-image`) are not loaded, which can make some newsletters look plainer. Linked pictures are fetched one request each with no server-side cache, so a long newsletter means many requests while it is opened.
