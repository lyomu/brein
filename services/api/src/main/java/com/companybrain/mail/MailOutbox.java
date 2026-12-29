package com.companybrain.mail;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.mail.Folder;
import jakarta.mail.Message;
import jakarta.mail.Session;
import jakarta.mail.Store;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/**
 * Sending mail (ADR 0037). Nothing is sent from a web request: Send puts the message in a durable
 * queue (held a few seconds so it can be undone), and a sender picks it up and tries Amazon SES,
 * then Postmark, then the company's own SMTP server. Temporary trouble retries with backoff;
 * a refusal of the message itself stops and shows the reason. Bounces and complaints come back
 * through signed-by-address webhooks and put the address on the workspace's suppression list.
 */
@Service
public class MailOutbox {
  private static final Logger log = LoggerFactory.getLogger(MailOutbox.class);
  static final int MAX_ATTEMPTS = 6;

  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final MailDomains domains;
  private final MailVault vault;
  private final AuditLog audit;
  private final List<MailRoutes.Route> routes;
  private final TransactionTemplate tx;
  private final int undoSeconds;
  private final MailUploads uploads;
  private final MailAttachments attachments;

  /** Sending providers in the order they are tried; a provider not named in the setting goes last. */
  static List<MailRoutes.Route> ordered(List<MailRoutes.Route> routes, String setting) {
    var names = java.util.Arrays.stream(setting.split(",")).map(String::strip).toList();
    return routes.stream().sorted(java.util.Comparator.comparingInt(r -> names.contains(r.name()) ? names.indexOf(r.name()) : names.size())).toList();
  }

  MailOutbox(JdbcClient jdbc, Mailboxes mailboxes, MailDomains domains, MailVault vault, AuditLog audit, List<MailRoutes.Route> routes,
      PlatformTransactionManager txManager, @Value("${cb.mail.undo-seconds:8}") int undoSeconds,
      @Value("${cb.mail.route-order:postmark,ses}") String routeOrder, MailUploads uploads, MailAttachments attachments) {
    this.uploads = uploads;
    this.attachments = attachments;
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.domains = domains;
    this.vault = vault;
    this.audit = audit;
    this.routes = ordered(routes, routeOrder);
    this.tx = new TransactionTemplate(txManager);
    this.undoSeconds = undoSeconds;
  }

  public record Queued(UUID id, @Schema(allowableValues = {"queued", "sending", "sent", "failed", "cancelled"}) String status, OffsetDateTime sendAfter,
      List<String> dropped) {}

  public record OutboundView(UUID id, List<String> to, String subject, String status, @Nullable String route, int attempts, @Nullable String lastError,
      OffsetDateTime createdAt) {}

  private UUID me() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Mail is for workspace members.");
    return me.membershipId();
  }

  private static List<String> clean(@Nullable List<String> in) {
    if (in == null) return List.of();
    return in.stream().map(a -> a == null ? "" : a.strip().toLowerCase(Locale.ROOT)).filter(a -> !a.isEmpty()).distinct().toList();
  }

  /** A message from the composer. Only `to` and `subject` are required; the rest may be empty. */
  public record Compose(@Nullable List<String> to, @Nullable List<String> cc, @Nullable List<String> bcc, @Nullable String subject, @Nullable String body,
      @Nullable String bodyHtml, @Nullable UUID replyToMessageId, @Nullable UUID forwardOf, @Nullable List<UUID> uploadIds, @Nullable UUID draftId,
      @Nullable String idempotencyKey) {}

  private static final String ADDRESS = "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$";

  /** Plain text from the composer's formatted text, for the text part and for search. */
  static String textOf(String html) {
    String t = html.replaceAll("(?i)<br\\s*/?>", "\n").replaceAll("(?i)</(p|div|li|h[1-6]|blockquote|tr)>", "\n").replaceAll("(?i)<li[^>]*>", "- ")
        .replaceAll("<[^>]+>", "");
    t = t.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&");
    return t.replaceAll("\n{3,}", "\n\n").strip();
  }

  /**
   * Puts a message on the queue. Addresses on the suppression list are dropped and reported. Files
   * must be the sender's own uploads to this mailbox; a forward carries the original's clean
   * attachments only. Sending removes the matching draft.
   */
  public Queued queue(UUID mailboxId, Compose c) {
    return tx.execute(st -> {
      UUID me = me();
      if (!mailboxes.canOpen(mailboxId, me)) throw ApiException.notFound("That mailbox doesn't exist.");
      var to = clean(c.to());
      var cc = clean(c.cc());
      var bcc = clean(c.bcc());
      for (var list : List.of(to, cc, bcc))
        for (String a : list) if (!a.matches(ADDRESS)) throw ApiException.badRequest("invalid_recipient", a + " is not an email address.");
      if (to.isEmpty()) throw ApiException.badRequest("no_recipient", "Add at least one recipient.");
      if (to.size() + cc.size() + bcc.size() > 50) throw ApiException.badRequest("too_many_recipients", "A message can go to up to 50 people.");
      String subject = c.subject() == null ? "" : c.subject().strip();
      if (subject.isEmpty() || subject.length() > 300) throw ApiException.badRequest("invalid_subject", "Give the message a subject of up to 300 characters.");
      String html = c.bodyHtml() == null || c.bodyHtml().isBlank() ? null : c.bodyHtml();
      if (html != null && html.length() > 500_000) throw ApiException.badRequest("invalid_body", "This message is too long to send.");
      String body = c.body() == null || c.body().isBlank() ? (html == null ? "" : textOf(html)) : c.body();
      if (body.length() > 200_000) throw ApiException.badRequest("invalid_body", "Write a message of up to 200,000 characters.");
      var files = c.uploadIds() == null ? List.<UUID>of() : c.uploadIds().stream().distinct().toList();
      long bytes = uploads.checkForQueue(mailboxId, me, files);
      if (c.forwardOf() != null) {
        UUID box = jdbc.sql("select mailbox_id from mail_messages where id = :id").param("id", c.forwardOf()).query(UUID.class).optional()
            .orElseThrow(() -> ApiException.notFound("The message you are forwarding doesn't exist."));
        if (!mailboxId.equals(box)) throw ApiException.badRequest("wrong_mailbox", "That message belongs to another mailbox.");
        long[] fw = attachments.forwardableSize(c.forwardOf());
        if (files.size() + fw[0] > MailUploads.MAX_FILES) throw ApiException.badRequest("too_many_files", "A message can carry up to " + MailUploads.MAX_FILES + " files.");
        bytes += fw[1];
      }
      if (bytes > MailUploads.MAX_MESSAGE_BYTES) throw ApiException.badRequest("files_too_large", "Files can add up to 25 MB a message.");
      if (body.isBlank() && files.isEmpty() && c.forwardOf() == null) throw ApiException.badRequest("invalid_body", "Write a message, or attach a file.");
      var suppressed = new ArrayList<String>();
      var allowed = new ArrayList<String>();
      var allowedCc = new ArrayList<String>();
      var allowedBcc = new ArrayList<String>();
      var suppressedSet = new java.util.HashSet<>(jdbc.sql("select address from mail_suppressions").query(String.class).list());
      for (String a : to) (suppressedSet.contains(a) ? suppressed : allowed).add(a);
      for (String a : cc) (suppressedSet.contains(a) ? suppressed : allowedCc).add(a);
      for (String a : bcc) (suppressedSet.contains(a) ? suppressed : allowedBcc).add(a);
      if (allowed.isEmpty()) throw ApiException.conflict("all_suppressed", "Every recipient has bounced or complained before, so Brain won't send to them: " + String.join(", ", suppressed));
      String inReplyTo = null;
      UUID threadId = null;
      if (c.replyToMessageId() != null) {
        var row = jdbc.sql("select message_id, thread_id, mailbox_id from mail_messages where id = :id").param("id", c.replyToMessageId())
            .query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)}).optional()
            .orElseThrow(() -> ApiException.notFound("The message you are replying to doesn't exist."));
        if (!mailboxId.equals(row[2])) throw ApiException.badRequest("wrong_mailbox", "That message belongs to another mailbox.");
        inReplyTo = (String) row[0];
        threadId = (UUID) row[1];
      }
      String key = c.idempotencyKey() == null || c.idempotencyKey().isBlank() ? UUID.randomUUID().toString() : c.idempotencyKey().strip();
      var existing = jdbc.sql("select id, status, send_after from mail_outbound where mailbox_id = :b and idempotency_key = :k").param("b", mailboxId).param("k", key)
          .query((rs, n) -> new Queued(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, OffsetDateTime.class), List.of())).optional();
      if (existing.isPresent()) return existing.get();
      UUID id = UUID.randomUUID();
      jdbc.sql("""
          insert into mail_outbound (id, tenant_id, mailbox_id, thread_id, to_addrs, cc_addrs, bcc_addrs, subject, body_text, body_html, in_reply_to, forward_of,
                                     idempotency_key, send_after, created_by)
          values (:id, cb_current_tenant(), :b, :t, cast(:to as text[]), cast(:cc as text[]), cast(:bcc as text[]), :s, :body, :html, :irt, :fw, :k,
                  now() + make_interval(secs => :undo), :me)""")
          .param("id", id).param("b", mailboxId).param("t", threadId).param("to", allowed.toArray(new String[0])).param("cc", allowedCc.toArray(new String[0]))
          .param("bcc", allowedBcc.toArray(new String[0])).param("s", subject).param("body", body).param("html", html).param("irt", inReplyTo)
          .param("fw", c.forwardOf()).param("k", key).param("undo", undoSeconds).param("me", me).update();
      uploads.attachToOutbound(files, id);
      // A client's reply clock stops when our reply is queued (ADR 0055).
      if (threadId != null) jdbc.sql("update mail_threads set first_responded_at = coalesce(first_responded_at, now()) where id = :t and first_response_due_at is not null")
          .param("t", threadId).update();
      if (threadId != null) jdbc.sql("delete from mail_reply_drafts where thread_id = :t and author_id = :me").param("t", threadId).param("me", me).update();
      if (c.draftId() != null) jdbc.sql("delete from mail_reply_drafts where id = :d and author_id = :me").param("d", c.draftId()).param("me", me).update();
      audit.record("mail.queued", "mailbox", mailboxId, Map.of("outboundId", id.toString(), "recipients", allowed.size() + allowedCc.size() + allowedBcc.size(),
          "files", files.size()));
      return jdbc.sql("select status, send_after from mail_outbound where id = :id").param("id", id)
          .query((rs, n) -> new Queued(id, rs.getString(1), rs.getObject(2, OffsetDateTime.class), suppressed)).single();
    });
  }

  /** Undo send: possible until the sender has picked the message up. */
  public void cancel(UUID id) {
    tx.executeWithoutResult(st -> {
      UUID me = me();
      var box = jdbc.sql("select mailbox_id from mail_outbound where id = :id").param("id", id).query(UUID.class).optional()
          .orElseThrow(() -> ApiException.notFound("That message doesn't exist."));
      if (!mailboxes.canOpen(box, me)) throw ApiException.notFound("That message doesn't exist.");
      int n = jdbc.sql("update mail_outbound set status = 'cancelled' where id = :id and status = 'queued'").param("id", id).update();
      if (n == 0) throw ApiException.conflict("too_late", "It has already gone, or been cancelled.");
      // the files go back to the writer, so the message can return to Drafts with them
      jdbc.sql("update mail_uploads set outbound_id = null where outbound_id = :id").param("id", id).update();
    });
  }

  public List<OutboundView> recent(UUID mailboxId) {
    return tx.execute(st -> {
      if (!mailboxes.canOpen(mailboxId, me())) throw ApiException.notFound("That mailbox doesn't exist.");
      return jdbc.sql("select id, to_addrs, subject, status, route, attempts, last_error, created_at from mail_outbound where mailbox_id = :b order by created_at desc limit 50")
          .param("b", mailboxId).query((rs, n) -> new OutboundView(rs.getObject(1, UUID.class), List.of((String[]) rs.getArray(2).getArray()), rs.getString(3),
              rs.getString(4), rs.getString(5), rs.getInt(6), rs.getString(7), rs.getObject(8, OffsetDateTime.class))).list();
    });
  }

  // ---- The sender -----------------------------------------------------------------------------

  private record Job(UUID id, UUID mailboxId, List<String> to, List<String> cc, List<String> bcc, String subject, String body, @Nullable String html,
      @Nullable String inReplyTo, @Nullable UUID forwardOf, int attempts, String address, String displayName, String signature, String sendVia,
      @Nullable String smtpHost) {}

  /** Sends what is due in the current workspace. Returns how many it handled. */
  public int processDue() {
    tx.executeWithoutResult(st -> jdbc.sql("update mail_outbound set status = 'queued', send_after = now() where status = 'sending' and send_after < now() - interval '10 minutes'").update());
    int handled = 0;
    for (; handled < 20; handled++) {
      Job job = tx.execute(st -> jdbc.sql("""
          update mail_outbound o set status = 'sending', attempts = attempts + 1
          where o.id = (select id from mail_outbound where status = 'queued' and send_after <= now() order by send_after limit 1 for update skip locked)
          returning o.id, o.mailbox_id, o.to_addrs, o.cc_addrs, o.subject, o.body_text, o.in_reply_to, o.attempts, o.bcc_addrs, o.body_html, o.forward_of""")
          .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getArray(3).getArray(), rs.getArray(4).getArray(), rs.getString(5),
              rs.getString(6), rs.getString(7), rs.getInt(8), rs.getArray(9).getArray(), rs.getString(10), rs.getObject(11, UUID.class)}).optional()
          .map(r -> {
            var box = jdbc.sql("select address, display_name, signature, send_via, smtp_host from mailboxes where id = :id").param("id", r[1])
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5)}).single();
            return new Job((UUID) r[0], (UUID) r[1], List.of((String[]) r[2]), List.of((String[]) r[3]), List.of((String[]) r[8]), (String) r[4], (String) r[5],
                (String) r[9], (String) r[6], (UUID) r[10], (Integer) r[7], box[0], box[1], box[2], box[3], box[4]);
          }).orElse(null));
      if (job == null) break;
      deliver(job);
    }
    return handled;
  }

  private static class Fixed extends MimeMessage {
    Fixed(Session s) {
      super(s);
    }

    @Override
    protected void updateMessageID() {
      // keep the Message-ID Brain chose, so the copy that comes back from the mail host threads with it
    }
  }

  private void deliver(Job j) {
    try {
      boolean verified = Boolean.TRUE.equals(tx.execute(st -> domains.verified(j.address())));
      String domain = j.address().substring(j.address().indexOf('@') + 1);
      var m = new Fixed(MailRoutes.session());
      m.setFrom(new InternetAddress(j.address(), j.displayName().isBlank() ? null : j.displayName(), "UTF-8"));
      for (String a : j.to()) m.addRecipient(Message.RecipientType.TO, new InternetAddress(a));
      for (String a : j.cc()) m.addRecipient(Message.RecipientType.CC, new InternetAddress(a));
      m.setSubject(j.subject(), "UTF-8");
      // Bcc is never written into the message itself: each route gets it as a recipient only.
      String text = j.signature().isBlank() ? j.body() : j.body() + "\n\n-- \n" + j.signature();
      String html = j.html() == null ? null : htmlDocument(j.html(), j.signature(), "");
      var files = new ArrayList<>(uploads.filesOf(j.id()));
      if (j.forwardOf() != null) {
        // the original goes under the note, formatted; its pictures stay in place, its other clean files are attached
        var original = tx.execute(st -> original(j.forwardOf()));
        if (original != null) {
          var block = MailForward.block(original);
          text = (text.isBlank() ? "" : text + "\n\n") + block.text();
          html = htmlDocument(j.html() != null ? j.html() : MailForward.textHtml(j.body()), j.signature(), block.html());
        }
        String shown = html;
        for (var f : attachments.forwardableFiles(j.forwardOf()))
          files.add(MailForward.shows(shown, f.contentId()) ? f : new MailUploads.FileBytes(f.fileName(), f.contentType(), f.bytes(), null));
      }
      build(m, text, html, files);
      m.setSentDate(new Date());
      m.setHeader("Message-ID", "<" + j.id() + "@" + domain + ">");
      if (j.inReplyTo() != null) {
        m.setHeader("In-Reply-To", j.inReplyTo());
        m.setHeader("References", j.inReplyTo());
      }
      m.saveChanges();
      var out = new MailRoutes.Outgoing(m, MailRoutes.rawOf(m), j.address(), j.to(), j.cc(), j.bcc(), j.subject(), text, html, files, j.inReplyTo());
      var order = new ArrayList<String>();
      if ("brain".equals(j.sendVia()) && verified) for (var r : routes) if (r.configured()) order.add(r.name());
      if (j.smtpHost() != null && !j.smtpHost().isBlank()) order.add("own_smtp");
      if (order.isEmpty()) {
        finish(j, "failed", null, null, "brain".equals(j.sendVia()) && !verified
            ? "The domain isn't verified yet, and no SMTP server is set for this mailbox." : "No way to send is set up for this mailbox.");
        return;
      }
      String lastProblem = "";
      for (String name : order) {
        try {
          String providerId = "own_smtp".equals(name) ? sendOwn(j, m) : routes.stream().filter(r -> r.name().equals(name)).findFirst().orElseThrow().send(out);
          finish(j, "sent", name, providerId, null);
          if (!"own_smtp".equals(name)) appendToSent(j, out.raw());
          return;
        } catch (MailRoutes.SendException e) {
          lastProblem = e.getMessage();
          if (e.permanent) {
            finish(j, "failed", name, null, lastProblem);
            return;
          }
        }
      }
      retryOrFail(j, lastProblem);
    } catch (Exception e) {
      log.warn("Sending one message failed: {}", e.toString());
      retryOrFail(j, e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
    }
  }

  private static String escape(String s) {
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
  }

  /** The formatted part: the composer's HTML in a plain document, the signature as text, then anything forwarded. */
  static String htmlDocument(String body, String signature, String after) {
    String sig = signature.isBlank() ? "" : "<br><br>-- <br>" + escape(signature).replace("\n", "<br>");
    return "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5\">"
        + body + sig + after + "</body></html>";
  }

  /** The message being forwarded, as the forwarded part needs it. */
  @Nullable
  private MailForward.Original original(UUID messageId) {
    return jdbc.sql("select from_addr, from_name, sent_at, subject, to_addrs, cc_addrs, body_text, body_html from mail_messages where id = :id")
        .param("id", messageId)
        .query((rs, n) -> new MailForward.Original(rs.getString(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class), rs.getString(4),
            List.of((String[]) rs.getArray(5).getArray()), List.of((String[]) rs.getArray(6).getArray()), rs.getString(7), rs.getString(8)))
        .optional().orElse(null);
  }

  /**
   * Text only; or text and HTML as alternatives; pictures the HTML shows by Content-ID sit beside it
   * in a related part; other files go with both inside a mixed part.
   */
  static void build(MimeMessage m, String text, @Nullable String html, List<MailUploads.FileBytes> files) throws jakarta.mail.MessagingException {
    var inline = new ArrayList<MailUploads.FileBytes>();
    var attached = new ArrayList<MailUploads.FileBytes>();
    for (var f : files) (html != null && f.contentId() != null ? inline : attached).add(f);
    if (html == null && attached.isEmpty()) {
      m.setText(text, "UTF-8");
      return;
    }
    var textPart = new jakarta.mail.internet.MimeBodyPart();
    textPart.setText(text, "UTF-8");
    jakarta.mail.internet.MimeBodyPart body = textPart;
    if (html != null) {
      var htmlPart = new jakarta.mail.internet.MimeBodyPart();
      htmlPart.setText(html, "UTF-8", "html");
      var rich = htmlPart;
      if (!inline.isEmpty()) {
        var related = new jakarta.mail.internet.MimeMultipart("related");
        related.addBodyPart(htmlPart);
        for (var f : inline) related.addBodyPart(filePart(f, true));
        rich = new jakarta.mail.internet.MimeBodyPart();
        rich.setContent(related);
      }
      var alt = new jakarta.mail.internet.MimeMultipart("alternative", textPart, rich);
      if (attached.isEmpty()) {
        m.setContent(alt);
        return;
      }
      body = new jakarta.mail.internet.MimeBodyPart();
      body.setContent(alt);
    }
    var mixed = new jakarta.mail.internet.MimeMultipart("mixed");
    mixed.addBodyPart(body);
    for (var f : attached) mixed.addBodyPart(filePart(f, false));
    m.setContent(mixed);
  }

  private static jakarta.mail.internet.MimeBodyPart filePart(MailUploads.FileBytes f, boolean inline) throws jakarta.mail.MessagingException {
    var part = new jakarta.mail.internet.MimeBodyPart();
    part.setDataHandler(new jakarta.activation.DataHandler(new jakarta.mail.util.ByteArrayDataSource(f.bytes(), f.contentType())));
    try {
      part.setFileName(jakarta.mail.internet.MimeUtility.encodeText(f.fileName(), "UTF-8", null));
    } catch (java.io.UnsupportedEncodingException e) {
      part.setFileName(f.fileName());
    }
    part.setDisposition(inline ? jakarta.mail.Part.INLINE : jakarta.mail.Part.ATTACHMENT);
    if (inline) part.setContentID("<" + f.contentId() + ">");
    return part;
  }

  private String sendOwn(Job j, MimeMessage m) throws MailRoutes.SendException {
    var s = tx.execute(st -> mailboxes.settings(j.mailboxId()));
    try {
      var session = Session.getInstance(MailConnector.Jakarta.props("smtp", s.smtpTls()));
      var transport = session.getTransport("tls".equals(s.smtpTls()) ? "smtps" : "smtp");
      transport.connect(s.smtpHost(), s.smtpPort() == null ? 587 : s.smtpPort(), s.username(), s.password());
      try {
        var all = new ArrayList<InternetAddress>();
        for (String a : j.to()) all.add(new InternetAddress(a));
        for (String a : j.cc()) all.add(new InternetAddress(a));
        for (String a : j.bcc()) all.add(new InternetAddress(a));
        transport.sendMessage(m, all.toArray(new InternetAddress[0]));
      } finally {
        transport.close();
      }
      return "";
    } catch (jakarta.mail.SendFailedException e) {
      throw new MailRoutes.SendException(true, "The mail server refused the message: " + e.getMessage());
    } catch (Exception e) {
      throw new MailRoutes.SendException(false, "The company's mail server could not send it: " + e.getMessage());
    }
  }

  /** Brain-route mail isn't saved by the company's host, so put a copy in the Sent folder (best effort). */
  private void appendToSent(Job j, byte[] raw) {
    try {
      var s = tx.execute(st -> mailboxes.settings(j.mailboxId()));
      Session session = Session.getInstance(MailConnector.Jakarta.props("imap", s.imapTls()));
      try (Store imap = session.getStore("tls".equals(s.imapTls()) ? "imaps" : "imap")) {
        imap.connect(s.imapHost(), s.imapPort(), s.username(), s.password());
        Folder sent = null;
        for (Folder f : imap.getDefaultFolder().list("*")) if ("sent".equals(MailSync.roleOf(f))) sent = f;
        if (sent == null) {
          sent = imap.getFolder("Sent");
          if (!sent.exists()) sent.create(Folder.HOLDS_MESSAGES);
        }
        sent.appendMessages(new Message[] {new MimeMessage(MailRoutes.session(), new java.io.ByteArrayInputStream(raw))});
      }
    } catch (Exception e) {
      log.warn("Could not save a copy in the Sent folder: {}", e.toString());
    }
  }

  private void retryOrFail(Job j, String problem) {
    if (j.attempts() >= MAX_ATTEMPTS) {
      finish(j, "failed", null, null, "Gave up after " + j.attempts() + " tries. " + problem);
      return;
    }
    long minutes = Math.min(60, 1L << Math.min(j.attempts(), 6));
    tx.executeWithoutResult(st -> jdbc.sql("update mail_outbound set status = 'queued', last_error = :e, send_after = now() + make_interval(mins => :m) where id = :id")
        .param("e", problem).param("m", (int) minutes).param("id", j.id()).update());
  }

  private void finish(Job j, String status, @Nullable String route, @Nullable String providerId, @Nullable String error) {
    tx.executeWithoutResult(st -> {
      jdbc.sql("update mail_outbound set status = :s, route = :r, provider_id = :p, last_error = :e where id = :id").param("s", status).param("r", route)
          .param("p", providerId == null || providerId.isEmpty() ? null : providerId).param("e", error).param("id", j.id()).update();
      audit.record("sent".equals(status) ? "mail.sent" : "mail.failed", "mailbox", j.mailboxId(),
          Map.of("outboundId", j.id().toString(), "route", route == null ? "" : route, "from", j.address(), "recipients", j.to().size() + j.cc().size()));
    });
  }

  // ---- Bounces and complaints -----------------------------------------------------------------

  /** The address a provider should post bounces and complaints to, for managers to copy into the provider's settings. */
  public Map<String, String> webhookUrls() {
    return tx.execute(st -> {
      if (!mailboxes.manager(me())) throw ApiException.forbidden("Only people who manage the workspace can see this.");
      String t = vault.tag("mail-webhook");
      return Map.of("postmark", "/api/v1/webhooks/mail/postmark/" + t, "ses", "/api/v1/webhooks/mail/ses/" + t);
    });
  }

  /** Handles a provider's bounce or complaint notice. The token proves the workspace; wrong tokens learn nothing. */
  public void handleWebhook(String provider, String token, JsonNode body) {
    if (!java.security.MessageDigest.isEqual(token.getBytes(), tx.execute(st -> vault.tag("mail-webhook")).getBytes())) throw ApiException.notFound("Not found.");
    tx.executeWithoutResult(st -> {
      switch (provider) {
        case "postmark" -> {
          String type = body.path("RecordType").asString("");
          if ("SpamComplaint".equals(type) || ("Bounce".equals(type) && hard(body.path("Type").asString("")))) {
            suppress(body.path("Email").asString(""), "SpamComplaint".equals(type) ? "complaint" : "bounce");
            markFailed(body.path("MessageID").asString(""), "Bounced or reported as spam: " + body.path("Email").asString(""));
          }
        }
        case "ses" -> {
          JsonNode n = body.has("Message") && body.path("Message").isString() ? body.path("Message") : body;
          if (n.isString()) n = body.path("Message").asString("").isBlank() ? body : jsonOf(n.asString(""));
          String type = n.path("notificationType").asString(n.path("eventType").asString(""));
          if ("Bounce".equals(type) && "Permanent".equalsIgnoreCase(n.path("bounce").path("bounceType").asString(""))) {
            for (var r : n.path("bounce").path("bouncedRecipients")) suppress(r.path("emailAddress").asString(""), "bounce");
            markFailed(n.path("mail").path("messageId").asString(""), "Bounced");
          } else if ("Complaint".equals(type)) {
            for (var r : n.path("complaint").path("complainedRecipients")) suppress(r.path("emailAddress").asString(""), "complaint");
            markFailed(n.path("mail").path("messageId").asString(""), "Reported as spam");
          }
        }
        default -> throw ApiException.notFound("Not found.");
      }
    });
  }

  private final tools.jackson.databind.json.JsonMapper mapper = tools.jackson.databind.json.JsonMapper.builder().build();

  private JsonNode jsonOf(String text) {
    return mapper.readTree(text);
  }

  private static boolean hard(String type) {
    return type.equalsIgnoreCase("HardBounce") || type.equalsIgnoreCase("BadEmailAddress") || type.equalsIgnoreCase("Blocked");
  }

  private void suppress(String address, String reason) {
    String a = address.strip().toLowerCase(Locale.ROOT);
    if (a.isEmpty()) return;
    jdbc.sql("insert into mail_suppressions (tenant_id, address, reason) values (cb_current_tenant(), :a, :r) on conflict do nothing").param("a", a).param("r", reason).update();
  }

  private void markFailed(String providerId, String why) {
    if (providerId.isBlank()) return;
    jdbc.sql("update mail_outbound set status = 'failed', last_error = :e where provider_id = :p").param("e", why).param("p", providerId).update();
  }
}
