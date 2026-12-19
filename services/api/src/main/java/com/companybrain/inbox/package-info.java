/**
 * The person's work queues (ADR 0038): Inbox (what needs you), Reviews (what waits for your
 * decision) and Drafts (your unfinished things). This module owns no tables. Each feature module
 * contributes a {@link com.companybrain.inbox.WorkQueueSource} that answers with its own
 * permission rules, so nothing here can show a person something they may not open.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Inbox")
package com.companybrain.inbox;
