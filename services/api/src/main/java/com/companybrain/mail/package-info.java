/**
 * Email (ADR 0037): company domain mailboxes read over IMAP and answered over SMTP, shared inboxes,
 * and links from mail to the rest of the workspace. Brain does not host mail.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Mail")
package com.companybrain.mail;
