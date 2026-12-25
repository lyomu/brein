package com.companybrain.mail;

import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.storage.AttachmentScanner;
import com.companybrain.storage.ObjectStore;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Scans received attachments and lets people download only the ones that came back clean (ADR 0037).
 * Scanning and file-store calls happen outside any database transaction.
 */
@Service
public class MailAttachments {
  private static final Logger log = LoggerFactory.getLogger(MailAttachments.class);
  static final int BATCH = 20;

  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final ObjectStore store;
  private final AttachmentScanner scanner;
  private final AuditLog audit;
  private final Notifications notifications;
  private final TransactionTemplate tx;

  MailAttachments(JdbcClient jdbc, Mailboxes mailboxes, ObjectStore store, AttachmentScanner scanner, AuditLog audit, Notifications notifications,
      PlatformTransactionManager txManager) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.store = store;
    this.scanner = scanner;
    this.audit = audit;
    this.notifications = notifications;
    this.tx = new TransactionTemplate(txManager);
  }

  public record Download(String fileName, byte[] bytes) {}

  private record Pending(UUID id, String key, String fileName, UUID mailboxId, String mailboxAddress, UUID createdBy) {}

  /** Worker entry for the current workspace: scans what is waiting. Returns how many it looked at. */
  public int scanPending() {
    if (!scanner.configured() || !store.enabled()) return 0;
    List<Pending> rows = tx.execute(s -> jdbc.sql("""
        select a.id, a.storage_key, a.file_name, b.id, b.address, b.created_by
        from mail_attachments a join mail_messages m on m.id = a.message_id join mailboxes b on b.id = m.mailbox_id
        where a.scan_status = 'pending' and a.storage_key is not null
        order by a.scanned_at nulls first limit\s""" + BATCH)
        .query((rs, n) -> new Pending(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5),
            rs.getObject(6, UUID.class))).list());
    for (var p : rows) {
      AttachmentScanner.Result result;
      try {
        result = scanner.scan(store.get(p.key()));
      } catch (RuntimeException e) {
        log.warn("Could not read an attachment to scan it: {}", e.toString());
        result = new AttachmentScanner.Result("error", "The file could not be read.");
      }
      final var r = result;
      tx.executeWithoutResult(s -> {
        if ("error".equals(r.status())) {
          // stays pending and is tried again; scanned_at moves it to the back of the line
          jdbc.sql("update mail_attachments set scan_detail = :d, scanned_at = now() where id = :id").param("d", r.detail()).param("id", p.id()).update();
          return;
        }
        jdbc.sql("update mail_attachments set scan_status = :s, scan_detail = :d, scanned_at = now() where id = :id")
            .param("s", r.status()).param("d", r.detail()).param("id", p.id()).update();
        if ("infected".equals(r.status())) {
          audit.record("mail.attachment_infected", "mail_attachment", p.id(), Map.of("signature", r.detail()));
          notifications.notify(p.createdBy(), NotificationType.MAIL_MAILBOX, "A virus was found in mail to " + p.mailboxAddress(),
              "The attachment \"" + p.fileName() + "\" was blocked and its file removed.", "/admin/mail", null);
        }
      });
      if ("infected".equals(r.status())) store.delete(p.key());
    }
    return rows.size();
  }

  /** A person who can open the mailbox gets the bytes of a clean attachment; anything else is refused with the reason. */
  public Download download(UUID attachmentId) {
    UUID me = CurrentUser.require().membershipId();
    var row = tx.execute(s -> {
      var r = jdbc.sql("""
          select a.file_name, a.storage_key, a.scan_status, m.mailbox_id from mail_attachments a join mail_messages m on m.id = a.message_id
          where a.id = :id""").param("id", attachmentId)
          .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class)}).optional()
          .orElseThrow(() -> ApiException.notFound("That attachment doesn't exist."));
      if (!mailboxes.canOpen((UUID) r[3], me)) throw ApiException.notFound("That attachment doesn't exist.");
      return r;
    });
    String status = (String) row[2];
    switch (status) {
      case "clean" -> { }
      case "infected" -> throw ApiException.conflict("attachment_infected", "This attachment was blocked because a virus was found in it.");
      case "skipped" -> throw ApiException.conflict("attachment_not_kept", "This attachment was too large or isn't stored, so it can't be downloaded here.");
      default -> throw ApiException.conflict("attachment_not_scanned", scanner.configured()
          ? "This attachment is still being scanned for viruses. Try again in a minute."
          : "Virus scanning isn't set up, so attachment downloads are off.");
    }
    byte[] bytes = store.get((String) row[1]);
    tx.executeWithoutResult(s -> audit.record("mail.attachment_downloaded", "mail_attachment", attachmentId, Map.of("file", row[0])));
    return new Download((String) row[0], bytes);
  }

  /** Count and total size of a message's attachments that may be forwarded: clean and stored. Runs in the caller's transaction. */
  long[] forwardableSize(UUID messageId) {
    return jdbc.sql("select count(*), coalesce(sum(size_bytes), 0) from mail_attachments where message_id = :m and scan_status = 'clean' and storage_key is not null")
        .param("m", messageId).query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
  }

  /** The clean, stored attachments of a message, for the sender when it forwards it. Anything not scanned clean is left out. */
  java.util.List<MailUploads.FileBytes> forwardableFiles(UUID messageId) {
    var rows = tx.execute(s -> jdbc.sql("""
        select file_name, content_type, storage_key, content_id from mail_attachments where message_id = :m and scan_status = 'clean' and storage_key is not null order by file_name""")
        .param("m", messageId).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4)}).list());
    var out = new java.util.ArrayList<MailUploads.FileBytes>();
    for (var r : rows) out.add(new MailUploads.FileBytes(r[0], r[1], store.get(r[2]), r[3]));
    return out;
  }
}
