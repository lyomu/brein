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
  private final MailThreads threads;
  private final MailAttachments attachments;
  private final MailHealth health;
  private final MailImageProxy imageProxy;
  private final MailReplyDrafts replyDrafts;

  MailController(MailDomains domains, Mailboxes mailboxes, MailInbox inbox, MailSync sync, MailOutbox outbox, MailThreads threads, MailAttachments attachments,
      MailHealth health, MailImageProxy imageProxy, MailReplyDrafts replyDrafts) {
    this.replyDrafts = replyDrafts;
    this.imageProxy = imageProxy;
    this.attachments = attachments;
    this.health = health;
    this.threads = threads;
    this.outbox = outbox;
    this.domains = domains;
    this.mailboxes = mailboxes;
    this.inbox = inbox;
    this.sync = sync;
  }

  record Assign(UUID assigneeId) {}

  record SetStatus(@NotBlank String status) {}

  record AddNote(@NotBlank String body, List<UUID> mentions) {}

  record AddLink(@NotBlank String type, UUID entityId) {}

  record ToTask(UUID projectId, String title) {}

  record Present(@NotBlank String mode) {}

  record SetFlag(@NotBlank String flag, boolean on) {}

  record SendMail(List<String> to, List<String> cc, @NotBlank String subject, @NotBlank String body, UUID replyToMessageId, String idempotencyKey) {}

  record SaveDraft(List<String> to, String subject, String body, UUID replyToMessageId) {}

  record AddDomain(@NotBlank String domain) {}

  record Discover(@NotBlank String address) {}

  record Members(List<UUID> members) {}

  /** The bytes of a clean attachment. Always sent as a download, never shown in the page. */
  @GetMapping("/attachments/{id}")
  org.springframework.http.ResponseEntity<byte[]> attachment(@PathVariable UUID id) {
    var d = attachments.download(id);
    return org.springframework.http.ResponseEntity.ok()
        .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION, org.springframework.http.ContentDisposition.attachment().filename(d.fileName(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
        .header("X-Content-Type-Options", "nosniff")
        .header(org.springframework.http.HttpHeaders.CACHE_CONTROL, "private, no-store")
        .contentType(org.springframework.http.MediaType.APPLICATION_OCTET_STREAM)
        .body(d.bytes());
  }

  /** A picture a message links to, fetched through the server for a reader who chose to show pictures. Never cached by shared caches. */
  @GetMapping("/messages/{id}/image")
  org.springframework.http.ResponseEntity<byte[]> image(@PathVariable UUID id, @RequestParam String url) {
    var pic = imageProxy.fetch(id, url);
    return org.springframework.http.ResponseEntity.ok()
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .header(org.springframework.http.HttpHeaders.CACHE_CONTROL, "private, max-age=3600")
        .contentType(org.springframework.http.MediaType.parseMediaType(pic.contentType()))
        .body(pic.bytes());
  }

  @GetMapping("/health")
  MailHealth.MailHealthView health() {
    return health.view();
  }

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

  @GetMapping("/mailboxes/{id}/members")
  List<Mailboxes.MailboxMember> mailboxMembers(@PathVariable UUID id) {
    return mailboxes.members(id);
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
  MailSync.MailSyncResult syncNow(@PathVariable UUID id) {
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

  @PutMapping("/threads/{id}/draft")
  MailReplyDrafts.ReplyDraft saveDraft(@PathVariable UUID id, @RequestBody SaveDraft req) {
    return replyDrafts.save(id, req.replyToMessageId(), req.to(), req.subject(), req.body());
  }

  @GetMapping("/threads/{id}/draft")
  MailReplyDrafts.ReplyDraft myDraft(@PathVariable UUID id) {
    return replyDrafts.mine(id);
  }

  @DeleteMapping("/threads/{id}/draft")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void discardDraft(@PathVariable UUID id) {
    replyDrafts.discard(id);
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

  @PutMapping("/threads/{id}/assignee")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void assign(@PathVariable UUID id, @RequestBody Assign req) {
    threads.assign(id, req.assigneeId());
  }

  @PutMapping("/threads/{id}/status")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void status(@PathVariable UUID id, @RequestBody SetStatus req) {
    threads.setStatus(id, req.status());
  }

  @GetMapping("/threads/{id}/notes")
  List<MailThreads.Note> notes(@PathVariable UUID id) {
    return threads.notes(id);
  }

  @PostMapping("/threads/{id}/notes")
  @ResponseStatus(HttpStatus.CREATED)
  MailThreads.Note addNote(@PathVariable UUID id, @RequestBody AddNote req) {
    return threads.addNote(id, req.body(), req.mentions());
  }

  @GetMapping("/threads/{id}/links")
  List<MailThreads.LinkView> links(@PathVariable UUID id) {
    return threads.links(id);
  }

  @PostMapping("/threads/{id}/links")
  @ResponseStatus(HttpStatus.CREATED)
  MailThreads.LinkView addLink(@PathVariable UUID id, @RequestBody AddLink req) {
    return threads.addLink(id, req.type(), req.entityId());
  }

  @DeleteMapping("/links/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeLink(@PathVariable UUID id) {
    threads.removeLink(id);
  }

  @PostMapping("/threads/{id}/task")
  @ResponseStatus(HttpStatus.CREATED)
  MailThreads.LinkView toTask(@PathVariable UUID id, @RequestBody ToTask req) {
    return threads.toTask(id, req.projectId(), req.title());
  }

  @PostMapping("/threads/{id}/presence")
  List<MailThreads.Presence> present(@PathVariable UUID id, @RequestBody Present req) {
    return threads.present(id, req.mode());
  }

  @GetMapping("/threads/{id}/presence")
  List<MailThreads.Presence> presence(@PathVariable UUID id) {
    return threads.others(id);
  }
}
