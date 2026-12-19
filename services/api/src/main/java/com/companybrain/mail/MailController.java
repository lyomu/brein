package com.companybrain.mail;

import jakarta.validation.constraints.NotBlank;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Mail domains and mailboxes (ADR 0037). */
@RestController
@RequestMapping("/api/v1/mail")
class MailController {
  private final MailDomains domains;
  private final Mailboxes mailboxes;
  private final MailInbox inbox;
  private final MailSync sync;
  private final MailOutbox outbox;

  MailController(MailDomains domains, Mailboxes mailboxes, MailInbox inbox, MailSync sync, MailOutbox outbox) {
    this.outbox = outbox;
    this.domains = domains;
    this.mailboxes = mailboxes;
    this.inbox = inbox;
    this.sync = sync;
  }

  record SetFlag(@NotBlank String flag, boolean on) {}

  record SendMail(List<String> to, List<String> cc, @NotBlank String subject, @NotBlank String body, UUID replyToMessageId, String idempotencyKey) {}

  record AddDomain(@NotBlank String domain) {}

  record Discover(@NotBlank String address) {}

  record Members(List<UUID> members) {}

  @GetMapping("/domains")
  List<MailDomains.DomainView> domains() {
    return domains.list();
  }

  @PostMapping("/domains")
  @ResponseStatus(HttpStatus.CREATED)
  MailDomains.DomainView addDomain(@RequestBody AddDomain req) {
    return domains.add(req.domain());
  }

  @PostMapping("/domains/{id}/check")
  MailDomains.DomainView check(@PathVariable UUID id) {
    return domains.recheck(id);
  }

  @DeleteMapping("/domains/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeDomain(@PathVariable UUID id) {
    domains.remove(id);
  }

  @PostMapping("/discover")
  Mailboxes.ServerSettings discover(@RequestBody Discover req) {
    return mailboxes.discover(req.address());
  }

  @GetMapping("/mailboxes")
  List<Mailboxes.MailboxView> mailboxes() {
    return mailboxes.mine();
  }

  @PostMapping("/mailboxes")
  @ResponseStatus(HttpStatus.CREATED)
  Mailboxes.MailboxView connect(@RequestBody Mailboxes.Connect req) {
    return mailboxes.connect(req);
  }

  @PutMapping("/mailboxes/{id}/members")
  Mailboxes.MailboxView members(@PathVariable UUID id, @RequestBody Members req) {
    return mailboxes.setMembers(id, req.members() == null ? List.of() : req.members());
  }

  @DeleteMapping("/mailboxes/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void disconnect(@PathVariable UUID id) {
    mailboxes.disconnect(id);
  }

  @PostMapping("/mailboxes/{id}/sync")
  MailSync.SyncResult syncNow(@PathVariable UUID id) {
    return sync.syncNow(id);
  }

  @GetMapping("/mailboxes/{id}/threads")
  List<MailInbox.ThreadRow> threads(@PathVariable UUID id, @RequestParam(required = false) String folder, @RequestParam(required = false) String q,
      @RequestParam(required = false) String status, @RequestParam(defaultValue = "50") int limit, @RequestParam(required = false) OffsetDateTime before) {
    return inbox.threads(id, folder, q, status, limit, before);
  }

  @GetMapping("/threads/{id}")
  MailInbox.ThreadDetail thread(@PathVariable UUID id) {
    return inbox.thread(id);
  }

  @PatchMapping("/messages/{id}/flag")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void flag(@PathVariable UUID id, @RequestBody SetFlag req) {
    sync.setFlag(id, req.flag(), req.on());
  }

  @DeleteMapping("/messages/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteMessage(@PathVariable UUID id) {
    sync.delete(id);
  }

  @PostMapping("/mailboxes/{id}/send")
  @ResponseStatus(HttpStatus.ACCEPTED)
  MailOutbox.Queued send(@PathVariable UUID id, @RequestBody SendMail req) {
    return outbox.queue(id, req.to(), req.cc(), req.subject(), req.body(), req.replyToMessageId(), req.idempotencyKey());
  }

  @GetMapping("/mailboxes/{id}/outbox")
  List<MailOutbox.OutboundView> outbox(@PathVariable UUID id) {
    return outbox.recent(id);
  }

  @DeleteMapping("/outbound/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void undoSend(@PathVariable UUID id) {
    outbox.cancel(id);
  }

  @GetMapping("/webhook-urls")
  java.util.Map<String, String> webhookUrls() {
    return outbox.webhookUrls();
  }
}
