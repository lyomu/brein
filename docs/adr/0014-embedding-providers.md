# 0014. Meaning-based search through Voyage AI or a self-hosted model

**Status:** Accepted · 2026-12-18

## Context
ADR 0011 left one question open: Claude has no embeddings model, so meaning-based search needs another provider. The decision (d-17) is Voyage AI for hosted use, plus a self-hosted option for customers whose text can't leave their infrastructure (blueprint §19.1, the self-hosted tier).

## Decision
- **One small HTTP client, two settings:** Voyage AI, OpenAI, and self-hosted servers (Hugging Face Text Embeddings Inference, Ollama, vLLM) all accept the same `POST /embeddings` request. `RestEmbedder` speaks it; `cb.embeddings.provider` picks `voyage` or `self-hosted`. Another provider with the same request shape is a new URL and model, not new code.
- **Questions and documents embed differently:** Voyage is told whether a text is a search question or a document (`input_type`); self-hosted models can be given a prefix for each (E5-style models need `query: ` and `passage: `).
- **The vector's model id is `provider:model`:** changing provider or model re-embeds the index in the background, and until it finishes, search falls back to full-text only for those rows. Different models can have different vector sizes, because the column has none.
- **Off by default:** with no provider, there is no embedder and search is full-text only. A provider that is named but not set up (no key, no URL) stops the API at start-up with a clear message, not silently later.
- **Failures never take search down:** a failed question embedding falls back to full-text; a failed batch is retried by the next background run. Error messages carry the status and the service's own message, never the text sent or the key.
- **Defaults:** `voyage-3.5` and `BAAI/bge-m3` (multilingual). Both are plain settings; confirm the current best model on the provider's site.

## Consequences
- **Data terms (extends d-06):** with Voyage, the text of pages, profiles and so on is sent to Voyage AI to be turned into vectors. Before real customer data goes through, read their terms on retention, training and a data-processing agreement. Self-hosted sends nothing outside.
- The API key is a setting (`VOYAGE_API_KEY`), never committed. Per-workspace keys and a settings screen are later work.
- The bundled self-hosted server runs on the CPU, which is slow for large workspaces; a GPU image or a hosted open-model service can replace it with only a URL change.
