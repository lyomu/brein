package com.companybrain.mail;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.storage.ObjectStore;
import com.companybrain.shared.TenantContext;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Files attached while writing a message (ADR 0037). Kept in the file store when there is one,
 * otherwise in the database. An upload belongs to its uploader and mailbox until the message is
 * queued; unsent ones are removed after a day unless a draft still holds them. File-store calls
 * happen outside any database transaction.
 */
@Service
public class MailUploads {
  static final long MAX_MESSAGE_BYTES = 25L * 1024 * 1024;
  static final int MAX_FILES = 20;

  public record Upload(UUID id, String fileName, String contentType, long sizeBytes) {}

  /** A file to send. With a Content-ID, the message's HTML shows it in place and it goes inline. */
  record FileBytes(String fileName, String contentType, byte[] bytes, @Nullable String contentId) {}

  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final ObjectStore store;
  private final TransactionTemplate tx;

  MailUploads(JdbcClient jdbc, Mailboxes mailboxes, ObjectStore store, PlatformTransactionManager txManager) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.store = store;
    this.tx = new TransactionTemplate(txManager);
  }

  private UUID me() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Mail is for workspace members.");
    return me.membershipId();
  }

  static String safeName(String name) {
    String n = name == null ? "" : name.replaceAll("[\\\\/\\r\\n\\t\\x00-\\x1f]", "_").strip();
    if (n.isEmpty()) n = "file";
    return n.length() > 255 ? n.substring(n.length() - 255) : n;
  }

  public Upload upload(UUID mailboxId, String fileName, String contentType, byte[] bytes) {
    UUID me = me();
    tx.executeWithoutResult(st -> {
      if (!mailboxes.canOpen(mailboxId, me)) throw ApiException.notFound("That mailbox doesn't exist.");
    });
    String tenant = TenantContext.require().toString();
    if (bytes.length == 0) throw ApiException.badRequest("empty_file", "That file is empty.");
    if (bytes.length > MAX_MESSAGE_BYTES) throw ApiException.badRequest("file_too_large", "Files can add up to 25 MB a message.");
    UUID id = UUID.randomUUID();
    String name = safeName(fileName);
    String type = contentType == null || contentType.isBlank() || contentType.length() > 200 ? "application/octet-stream" : contentType;
    String key = store.enabled() ? tenant + "/mail-uploads/" + id : null;
    if (key != null) store.put(key, bytes, type);
    tx.executeWithoutResult(st -> jdbc.sql("""
        insert into mail_uploads (id, tenant_id, mailbox_id, uploaded_by, file_name, content_type, size_bytes, storage_key, content)
        values (:id, cb_current_tenant(), :b, :me, :n, :t, :s, :k, :c)""")
        .param("id", id).param("b", mailboxId).param("me", me).param("n", name).param("t", type).param("s", (long) bytes.length)
        .param("k", key).param("c", key == null ? bytes : null).update());
    return new Upload(id, name, type, bytes.length);
  }

  /** Removes one of the person's own unsent uploads. */
  public void remove(UUID id) {
    UUID me = me();
    String key = tx.execute(st -> {
      var row = jdbc.sql("select storage_key from mail_uploads where id = :id and uploaded_by = :me and outbound_id is null").param("id", id).param("me", me)
          .query((rs, n) -> new String[] {rs.getString(1)}).optional().orElseThrow(() -> ApiException.notFound("That file doesn't exist."));
      jdbc.sql("delete from mail_uploads where id = :id").param("id", id).update();
      return row[0];
    });
    if (key != null) deleteQuietly(key);
  }

  /**
   * Checks the person's unsent uploads for a message being queued in this mailbox and returns their
   * total size. Called inside the queueing transaction.
   */
  long checkForQueue(UUID mailboxId, UUID me, List<UUID> ids) {
    if (ids.isEmpty()) return 0;
    if (ids.size() > MAX_FILES) throw ApiException.badRequest("too_many_files", "A message can carry up to " + MAX_FILES + " files.");
    var rows = jdbc.sql("select size_bytes from mail_uploads where id in (:ids) and mailbox_id = :b and uploaded_by = :me and outbound_id is null")
        .param("ids", ids).param("b", mailboxId).param("me", me).query(Long.class).list();
    if (rows.size() != ids.stream().distinct().count()) throw ApiException.badRequest("upload_missing", "A file you attached is no longer available. Attach it again.");
    return rows.stream().mapToLong(Long::longValue).sum();
  }

  void attachToOutbound(List<UUID> ids, UUID outboundId) {
    if (!ids.isEmpty()) jdbc.sql("update mail_uploads set outbound_id = :o where id in (:ids)").param("o", outboundId).param("ids", ids).update();
  }

  /** The files of a queued message, for the sender (no person is signed in there). */
  List<FileBytes> filesOf(UUID outboundId) {
    var rows = tx.execute(st -> jdbc.sql("select file_name, content_type, storage_key, content from mail_uploads where outbound_id = :o order by created_at")
        .param("o", outboundId).query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getBytes(4)}).list());
    var out = new ArrayList<FileBytes>();
    for (var r : rows) out.add(new FileBytes((String) r[0], (String) r[1], r[2] != null ? store.get((String) r[2]) : (byte[]) r[3], null));
    return out;
  }

  /** Removes uploads never sent and no longer held by a draft, after a day. Returns how many. */
  public int purgeUnsent() {
    var keys = tx.execute(st -> {
      var gone = jdbc.sql("""
          delete from mail_uploads u where u.outbound_id is null and u.created_at < now() - interval '1 day'
            and not exists (select 1 from mail_reply_drafts d where u.id = any(d.upload_ids))
          returning u.storage_key""").query((rs, n) -> new String[] {rs.getString(1)}).list();
      return gone;
    });
    for (var k : keys) if (k[0] != null) deleteQuietly(k[0]);
    return keys.size();
  }

  private void deleteQuietly(String key) {
    try {
      store.delete(key);
    } catch (RuntimeException e) {
      // a leftover file costs storage only; the row is already gone
    }
  }
}
