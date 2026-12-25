package com.companybrain.files;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.storage.AttachmentScanner;
import com.companybrain.storage.ObjectStore;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Files on records. With a virus scanner set up, a file is checked before it is kept and an infected or
 * unchecked one is refused; without one it is kept and shown as not scanned. Files are always
 * downloaded, never opened inside the app.
 */
@Service
public class RecordFiles {
  private static final Logger log = LoggerFactory.getLogger(RecordFiles.class);
  static final int MAX_BYTES = 10 * 1024 * 1024;
  static final int MAX_PER_RECORD = 50;

  public record RecordFile(UUID id, String name, String contentType, int size, @Schema(allowableValues = {"clean", "unscanned"}) String scanStatus,
      String uploadedBy, Instant createdAt) {}

  public record Download(String name, byte[] bytes) {}

  private final JdbcClient jdbc;
  private final ObjectStore store;
  private final AttachmentScanner scanner;
  private final AuditLog audit;
  private final TransactionTemplate tx;
  private final com.companybrain.tenancy.Entitlements entitlements;
  private final Map<String, FileSubjects> subjects = new HashMap<>();

  RecordFiles(JdbcClient jdbc, ObjectStore store, AttachmentScanner scanner, AuditLog audit, PlatformTransactionManager txManager, List<FileSubjects> modules,
      com.companybrain.tenancy.Entitlements entitlements) {
    this.entitlements = entitlements;
    this.jdbc = jdbc;
    this.store = store;
    this.scanner = scanner;
    this.audit = audit;
    this.tx = new TransactionTemplate(txManager);
    for (var m : modules) for (String t : m.types()) if (subjects.put(t, m) != null) throw new IllegalStateException("Two modules own files on " + t);
  }

  private FileSubjects subject(String type) {
    var s = subjects.get(type);
    if (s == null) throw ApiException.notFound("There are no files of that kind.");
    return s;
  }

  public List<RecordFile> list(String type, UUID id) {
    return tx.execute(s -> {
      subject(type).requireView(type, id);
      return rows(type, id);
    });
  }

  private List<RecordFile> rows(String type, UUID id) {
    return jdbc.sql("""
            select f.id, f.name, f.content_type, f.size, f.scan_status, u.name, f.created_at
            from record_files f join memberships m on m.id = f.uploaded_by join users u on u.id = m.user_id
            where f.subject_type = ? and f.subject_id = ? order by f.created_at desc, f.id""").params(type, id)
        .query((rs, n) -> new RecordFile(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5), rs.getString(6),
            rs.getObject(7, OffsetDateTime.class).toInstant())).list();
  }

  /** The checks and the row are in short transactions; scanning and storing the bytes happen in between, outside any. */
  public RecordFile upload(String type, UUID id, String name, String contentType, byte[] bytes) {
    if (bytes == null || bytes.length == 0) throw ApiException.badRequest("empty_file", "The file is empty.");
    if (bytes.length > MAX_BYTES) throw ApiException.badRequest("file_too_large", "Files are up to 10 MB.");
    entitlements.requireStorage(bytes.length);
    tx.executeWithoutResult(s -> {
      subject(type).requireEdit(type, id);
      if (rows(type, id).size() >= MAX_PER_RECORD) throw ApiException.conflict("too_many_files", "A record holds up to " + MAX_PER_RECORD + " files.");
    });
    String fileName = cleanName(name);
    String scan = scan(type, id, fileName, bytes);
    UUID tenant = TenantContext.require();
    UUID me = CurrentUser.require().membershipId();
    UUID fileId = UUID.randomUUID();
    String kind = contentType != null && contentType.length() <= 100 && contentType.matches("[\\w.+-]+/[\\w.+-]+") ? contentType : "application/octet-stream";
    String key = store.enabled() ? tenant + "/records/" + fileId : null;
    if (key != null) store.put(key, bytes, kind);
    try {
      tx.executeWithoutResult(s -> {
        jdbc.sql("""
                insert into record_files (id, tenant_id, subject_type, subject_id, name, content_type, size, data, storage_key, scan_status, uploaded_by)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
            .params(fileId, tenant, type, id, fileName, kind, bytes.length, key == null ? bytes : null, key, scan, me).update();
        audit.record("file.added", type, id, Map.of("file", fileName));
      });
    } catch (RuntimeException e) {
      if (key != null) quietlyDelete(key);
      throw e;
    }
    return tx.execute(s -> rows(type, id)).stream().filter(f -> f.id().equals(fileId)).findFirst().orElseThrow();
  }

  private String scan(String type, UUID id, String fileName, byte[] bytes) {
    if (!scanner.configured()) return "unscanned";
    var result = scanner.scan(bytes);
    return switch (result.status()) {
      case "clean" -> "clean";
      case "infected" -> {
        tx.executeWithoutResult(s -> audit.record("file.infected", type, id, Map.of("file", fileName, "signature", result.detail())));
        throw ApiException.conflict("file_infected", "A virus was found in that file, so it was not kept.");
      }
      default -> throw ApiException.conflict("scan_failed", "The file could not be checked for viruses. Try again in a minute.");
    };
  }

  private record Row(String type, UUID subjectId, String name, byte[] data, String key) {}

  private Row row(UUID fileId) {
    return jdbc.sql("select subject_type, subject_id, name, data, storage_key from record_files where id = ?").param(fileId)
        .query((rs, n) -> new Row(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getBytes(4), rs.getString(5))).optional()
        .orElseThrow(() -> ApiException.notFound("That file doesn't exist."));
  }

  public Download download(UUID fileId) {
    Row r = tx.execute(s -> {
      Row found = row(fileId);
      subject(found.type()).requireView(found.type(), found.subjectId());
      audit.record("file.downloaded", found.type(), found.subjectId(), Map.of("file", found.name()));
      return found;
    });
    return new Download(r.name(), r.data() != null ? r.data() : store.get(r.key()));
  }

  /** A picture shown inside a page (such as one pasted into a task's description). */
  public record Picture(String contentType, byte[] bytes) {}

  /**
   * The file's bytes to show in a page, only when they really are a PNG, JPEG, GIF or WebP picture
   * (judged by their first bytes, not by the name or the type the uploader gave). Same access as a
   * download; not audited, since a page shows it every time it opens.
   */
  public Picture picture(UUID fileId) {
    Row r = tx.execute(s -> {
      Row found = row(fileId);
      subject(found.type()).requireView(found.type(), found.subjectId());
      return found;
    });
    byte[] bytes = r.data() != null ? r.data() : store.get(r.key());
    String type = com.companybrain.shared.SafeFetch.imageType(bytes);
    if (type == null) throw ApiException.notFound("That file isn't a picture.");
    return new Picture(type, bytes);
  }

  public void delete(UUID fileId) {
    Row r = tx.execute(s -> {
      Row found = row(fileId);
      subject(found.type()).requireEdit(found.type(), found.subjectId());
      jdbc.sql("delete from record_files where id = ?").param(fileId).update();
      audit.record("file.removed", found.type(), found.subjectId(), Map.of("file", found.name()));
      return found;
    });
    if (r.key() != null) quietlyDelete(r.key());
  }

  /**
   * Removes every file on a record that is being deleted, inside the caller's transaction. The caller has
   * already checked the person may delete the record. Stored bytes go once that transaction commits.
   */
  public void deleteAllFor(String type, UUID id) {
    subject(type);
    var removed = jdbc.sql("delete from record_files where subject_type = ? and subject_id = ? returning coalesce(storage_key, '')").params(type, id).query(String.class).list();
    if (removed.isEmpty()) return;
    audit.record("file.removed", type, id, Map.of("files", removed.size()));
    var keys = removed.stream().filter(k -> !k.isEmpty()).toList();
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          keys.forEach(RecordFiles.this::quietlyDelete);
        }
      });
    } else keys.forEach(this::quietlyDelete);
  }

  private void quietlyDelete(String key) {
    try {
      store.delete(key);
    } catch (RuntimeException e) {
      log.warn("A stored file could not be removed: {}", e.toString()); // its row is gone, so nobody can reach it
    }
  }

  private static String cleanName(String name) {
    String clean = name == null ? "" : name.replaceAll("[\\\\/\\p{Cntrl}\"]", "_").strip();
    if (clean.isEmpty()) return "file";
    return clean.length() > 200 ? clean.substring(clean.length() - 200) : clean;
  }
}
