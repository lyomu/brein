# ADR 0037: Email module (foundation slice)

Status: Proposed, for the owner to review. Source: the "Brain email module: build spec" doc and its architecture whiteboard.

## What is built so far (slice 1 of 8)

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
