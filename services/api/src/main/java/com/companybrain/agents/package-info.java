/**
 * AI agents (ADR 0029): a named identity with a human owner, a set of tools, limits and triggers, and
 * the approval checkpoints that stand between an agent and any change. An agent always acts for a
 * person (whoever ran it, or its owner for scheduled and workflow runs) and can reach only what they
 * can; every change it wants waits for a person to approve it.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Agents")
package com.companybrain.agents;
