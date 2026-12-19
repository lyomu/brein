/**
 * Native chat: channels, groups, direct messages, threads, reactions, files and announcements
 * (ADR 0024). Messages live here; the Elixir gateway only carries nudges, typing and presence.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Chat")
package com.companybrain.chat;
