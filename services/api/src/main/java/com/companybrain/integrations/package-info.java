/**
 * Connections to outside services (ADR 0025): the OAuth sign-in, sealed tokens, scopes, signed
 * webhooks, sync health, two-way calendar sync, and Slack and Teams messages. Every provider sits
 * behind the same small adapter, so a provider is tested against a stand-in HTTP server.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Integrations")
package com.companybrain.integrations;
