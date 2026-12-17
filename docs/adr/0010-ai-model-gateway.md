# 0010. Claude first, behind a gateway that takes any API model

**Status:** Accepted · 2026-12-18

## Context
The blueprint asks for a provider-neutral model gateway (§5.6) and left the provider open (§19.3). The first assistant (p1-21) needs one provider to build against, without tying the product to it.

## Decision
- **First provider:** Anthropic's Claude, through its Messages API.
- **One way in:** every AI call in the product goes through an `ai` module in the API. Features ask for a capability (for example "chat", "summarise", "embed"), not a vendor.
- **Pluggable providers:** each provider is an adapter behind one interface: messages in, text and tool calls out, streaming, token usage. Adding a model that has an API (OpenAI, Google, Mistral, a self-hosted model on an OpenAI-compatible endpoint) means adding an adapter and configuration, not changing features.
- **Configuration, not code:** model ids, keys and routing live in settings, so models can be swapped as new ones ship. Keys come from the environment or a secret store, never the database in plain text.
- **Tenant policy:** each workspace can be limited to approved providers, which self-hosted customers need.
- **Metering from day one:** every call records tenant, member, feature, provider, model, tokens, latency and cost.
- **Permissions first:** retrieval and tool calls check permissions before anything reaches a model (ADR 0004 still applies).

## Consequences
- Embeddings need their own adapter, since not every provider offers them. The embedding model is picked when the search foundation (p1-17) is built.
- Anthropic's data-processing and retention terms still have to be checked before customer data is sent; nothing is assumed (§5.6). That stays an open decision (d-06).
