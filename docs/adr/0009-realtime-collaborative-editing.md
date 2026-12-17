# 0009. Wiki pages are edited together in real time

**Status:** Accepted · 2026-12-18

## Context
The blueprint left the collaborative editing approach open (§19.3). The choice is between one editor at a time (page locks) and several people editing the same page at once. It decides the editor, the storage format and part of the realtime gateway's job, so it is expensive to change later.

## Decision
Several people edit a page at the same time, with live cursors, as in Google Docs.
- **Merging:** a CRDT (a data structure that merges concurrent edits without conflicts). The intended library is Yjs, with a ProseMirror-based editor (TipTap) in the browser.
- **Transport:** document updates travel over the existing Elixir gateway (ADR 0003) on a per-page channel. The gateway checks the reader's access through the API before joining and relays updates; it still stores nothing.
- **Storage:** the API owns the document. It saves the merged state and a plain-text copy for search and AI, keeps versions, and applies permissions and audit as for every other write.
- **Confirmation:** a short spike at the start of p1-19 confirms the Yjs relay in Elixir (for example a Yjs port such as y-crdt) before the editor is built on it. If the spike fails, the fallback is a small Node relay beside the gateway; the storage and permission design above stays the same.

## Consequences
- The wiki editor, project documents and meeting notes share one editing model.
- Offline edits merge when the person reconnects.
- Every page needs a stored CRDT state as well as its readable text, so the schema carries both from the first wiki migration.
