# 0012. Live wiki editing: the API numbers edits, the gateway relays them

**Status:** Accepted · 2026-12-18. Settles the trial in ADR 0009.

## Context
ADR 0009 chose real-time co-editing with Yjs and asked for a short trial: could the Elixir gateway relay Yjs, or would a Node relay be needed? Working it through showed the gateway never has to understand Yjs if the API owns the order of edits.

## Decision
- **Edits go to the API, not the gateway.** The browser sends each batch of local edits (a Yjs update, opaque bytes) to `POST /wiki/pages/{id}/updates`. The API checks edit access, gives the edit the page's next number (`seq`), stores it, and after commit publishes it to Redis. The gateway relays it on the page's channel. Nothing that hasn't passed the API's permission check reaches other people.
- **The gateway relays bytes only.** `page:<id>` channels need a one-minute page token from the API (`POST /wiki/pages/{id}/realtime`), bound to the page, workspace and person. They carry the numbered edits, cursors and selections (Yjs awareness, which the gateway passes along without storing), and who has the page open. Edits never go on the workspace channel, because they carry content.
- **Browsers apply edits in number order.** A gap (a lost message) is filled from `GET …/updates?after=n`. Applying an edit twice is harmless in Yjs, so a person's own edits coming back are simply ignored.
- **Snapshots compact the log.** A few seconds after someone stops typing, their browser sends the merged state, covering every edit up to `seq` n, with the page as JSON and plain text. The API replaces those edits with it, and refuses a snapshot older than the stored one, so no edit is lost. Opening a page loads the snapshot plus later edits. A reader who fell behind a snapshot merges the whole page again, which Yjs makes safe.
- **Readable copies come from the browser.** The API stores the JSON and text from each snapshot for search, versions and AI, and never has to parse Yjs. A version is kept automatically at most every ten minutes, or saved by hand. Restoring one is an ordinary edit, so it can be undone.
- **Low latency:** edits skip the outbox's one-second polling and go to Redis straight after commit. A missed message costs nothing, because readers catch up by number.

## Consequences
- No Node relay and no Yjs port in Elixir or Java.
- Every keystroke batch is an authenticated API call. Batching (about 40 ms) keeps this to a few requests a second per active editor, which is fine for 5–250-person companies. A direct gateway path for edits can be added later behind the same API check if needed.
- The readable copy is only as fresh as the last snapshot (seconds behind the live page). Search and AI see that copy.
