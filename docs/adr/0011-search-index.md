# 0011. One permission-aware search index in Postgres

**Status:** Accepted · 2026-12-18

## Context
The blueprint asks for full-text and semantic search across the workspace (§4.3, §5.1), using PostgreSQL full-text search and pgvector at first (§19.1). Search and the AI assistant (p1-21) must only ever surface what the person, or the agent and the person it acts for, may open. Wiki pages, tasks and messages will be added to search as those modules are built.

## Decision
- **One table, `search_documents`:** a row per searchable item, with a title, a line of context, body text, a link, and who may see it. Rows are under row-level security like every workspace table.
- **Access travels with the row:** either "anyone holding permission X across the workspace" (the directory: `members.view`, so guests see none of it), or "anyone with a resource grant on this item, directly or through a team" (shared items such as wiki pages). The access check is part of every query, so nothing a viewer can't open is ranked, counted or returned. Several viewers (an AI agent and its person) see only what all of them may see.
- **Kept current in the same transaction:** the module that owns an item calls `SearchIndex` when it changes, and the index rebuilds that item's row from its tables. A failed change leaves no stale row. The search module reads other modules' tables for this; it never writes them.
- **Rebuild by version:** each workspace records the index version it was built with. When what a row holds changes, the version goes up and every workspace is rebuilt once on start-up.
- **Full-text:** a weighted `tsvector` (title, then context, then body) with the `simple` configuration, so names and words in any language match without stemming. Every typed word matches as a prefix, and an exact or leading title match ranks first.
- **Meaning-based (pgvector):** vectors live in `search_embeddings`, one per row and model. The column has no fixed size, so models can change, and a background job fills in missing or stale vectors once a `TextEmbedder` exists. Results from both methods are merged with reciprocal rank fusion. With no model connected, search is full-text only.

## Consequences
- A new searchable kind (wiki page, task) needs a refresh call where it changes and a projection in `SearchIndex`, nothing else.
- Exact vector search per workspace is fine at 5–250 people. An approximate index (HNSW) per model, or a dedicated search cluster, can be added if large workspaces need it, without changing the API.
- **Open:** Claude has no embeddings model, so meaning-based search needs a second provider through the AI gateway (ADR 0010), for example Voyage AI, OpenAI, or a self-hosted model. Choosing it adds to the data-terms check in d-06.
