/**
 * AI gateway: the one way the product talks to language models (ADR 0010, 0015). Features ask
 * {@link com.companybrain.ai.AiGateway} for a capability ("chat", "summarise"), not a vendor; the
 * gateway picks a provider and model from settings, applies the workspace's provider policy and
 * records every call, failures included, for usage metering. Providers are adapters behind
 * {@link com.companybrain.ai.AiProvider}.
 */
@org.springframework.modulith.ApplicationModule(displayName = "AI")
package com.companybrain.ai;
