package com.companybrain.business;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Mail conversations with a customer. The mail module answers, and only for mailboxes the person can open. */
public interface CustomerMail {
  record Conversation(UUID threadId, UUID mailboxId, String subject, String snippet, int messages, Instant lastMessageAt) {}

  List<Conversation> with(List<String> addresses, UUID membershipId, int limit);
}
