package com.companybrain.mail;

import jakarta.validation.Valid;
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
  private final MailUploads uploads;
  private final MailAssist assist;

  MailController(MailDomains domains, Mailboxes mailboxes, MailInbox inbox, MailSync sync, MailOutbox outbox, MailThreads threads, MailAttachments attachments,
      MailHealth health, MailImageProxy imageProxy, MailReplyDrafts replyDrafts, MailUploads uploads, MailAssist assist) {
    this.uploads = uploads;
    this.assist = assist;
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

  record ThreadAction(List<UUID> threadIds, @NotBlank String action) {}

  record ActionResult(int changed) {}

  record SetSignature(String signature) {}

  record DraftAsk(String instruction) {}

  record NewDraft(UUID mailboxId, List<String> to, List<String> cc, List<String> bcc, String subject, String body, String bodyHtml, UUID forwardOf,
      List<UUID> uploadIds) {}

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
      @RequestParam(required = false) String status, @RequestParam(defaultValue = "50") int limit, @RequestParam(required = false) OffsetDateTime before,
      @RequestParam(defaultValue = "false") boolean unread, @RequestParam(defaultValue = "false") boolean attachments) {
    return inbox.threads(id, folder, q, status, limit, before, unread, attachments);
  }

  /** Unread conversations per folder, starred ones, the person's drafts and messages still going out. */
  @GetMapping("/mailboxes/{id}/counts")
  java.util.Map<String, Integer> counts(@PathVariable UUID id) {
    return inbox.counts(id);
  }

  @PutMapping("/mailboxes/{id}/signature")
  Mailboxes.MailboxView signature(@PathVariable UUID id, @RequestBody SetSignature req) {
    return mailboxes.setSignature(id, req.signature());
  }

  /** Read, unread, star, unstar, archive, trash, inbox, junk or delete (from Trash, for good), on whole conversations. */
  @PostMapping("/threads/actions")
  ActionResult threadAction(@Valid @RequestBody ThreadAction req) {
    return new ActionResult(sync.threadAction(req.threadIds(), req.action()));
  }

  /** Address suggestions while writing. */
  @GetMapping("/contacts")
  List<MailInbox.Contact> contacts(@RequestParam(required = false) String q) {
    return inbox.contacts(q);
  }

  @GetMapping("/features")
  MailAssist.Features features() {
    return assist.features();
  }

  @PostMapping("/threads/{id}/ai/summary")
  MailAssist.Suggestion summary(@PathVariable UUID id) {
    return assist.summarise(id);
  }

  /** A reply drafted for the person to edit. Never sent by itself. */
  @PostMapping("/threads/{id}/ai/draft")
  MailAssist.Suggestion aiDraft(@PathVariable UUID id, @RequestBody(required = false) DraftAsk req) {
    return assist.draftReply(id, req == null ? null : req.instruction());
  }

  /** A file attached while writing. Sent with the message it is attached to. */
  @PostMapping(path = "/mailboxes/{id}/uploads", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
  @ResponseStatus(HttpStatus.CREATED)
  MailUploads.Upload upload(@PathVariable UUID id, @RequestParam("file") org.springframework.web.multipart.MultipartFile file) throws java.io.IOException {
    return uploads.upload(id, file.getOriginalFilename(), file.getContentType(), file.getBytes());
  }

  @DeleteMapping("/uploads/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeUpload(@PathVariable UUID id) {
    uploads.remove(id);
  }

  /** The person's own drafts in a mailbox: new messages and replies. */
  @GetMapping("/mailboxes/{id}/drafts")
  List<MailReplyDrafts.Draft> drafts(@PathVariable UUID id) {
    return replyDrafts.list(id);
  }

  @GetMapping("/drafts/{id}")
  MailReplyDrafts.Draft draft(@PathVariable UUID id) {
    return replyDrafts.get(id);
  }

  /** Saves a new-message draft under an id the composer chose (autosave repeats safely). */
  @PutMapping("/drafts/{id}")
  MailReplyDrafts.Draft saveNewDraft(@PathVariable UUID id, @RequestBody NewDraft req) {
    if (req.mailboxId() == null) throw com.companybrain.shared.ApiException.badRequest("no_mailbox", "Choose a mailbox.");
    return replyDrafts.saveNew(id, req.mailboxId(), new MailReplyDrafts.Content(req.to(), req.cc(), req.bcc(), req.subject(), req.body(), req.bodyHtml(), null,
        req.forwardOf(), req.uploadIds()));
  }

  @DeleteMapping("/drafts/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void discardNewDraft(@PathVariable UUID id) {
    replyDrafts.discardById(id);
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
  MailOutbox.Queued send(@PathVariable UUID id, @RequestBody MailOutbox.Compose req) {
    return outbox.queue(id, req);
  }

  @PutMapping("/threads/{id}/draft")
  MailReplyDrafts.Draft saveDraft(@PathVariable UUID id, @RequestBody MailReplyDrafts.Content req) {
    return replyDrafts.save(id, req);
  }

  @GetMapping("/threads/{id}/draft")
  MailReplyDrafts.Draft myDraft(@PathVariable UUID id) {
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
