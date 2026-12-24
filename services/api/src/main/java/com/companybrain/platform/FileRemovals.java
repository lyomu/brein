package com.companybrain.platform;

import com.companybrain.storage.ObjectStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Removes the stored files of deleted workspaces, trying again (less and less often) until each one is gone. */
@Component
class FileRemovals {
  private static final Logger log = LoggerFactory.getLogger(FileRemovals.class);
  private static final int BATCH = 50;

  private final PlatformDb db;
  private final ObjectStore store;

  FileRemovals(PlatformDb db, ObjectStore store) {
    this.db = db;
    this.store = store;
  }

  @Scheduled(fixedDelayString = "${cb.platform.file-removal-poll-millis:60000}", initialDelayString = "${cb.platform.file-removal-poll-millis:60000}")
  void tick() {
    try {
      run();
    } catch (RuntimeException e) {
      log.warn("File removal will try again: {}", e.toString());
    }
  }

  /** Works through everything due. Rows are locked, so several API instances share the work. */
  void run() {
    if (!store.enabled()) return; // nowhere to delete from; the queue waits until storage is configured again
    while (batch() == BATCH) {
      // keep going while there are full batches
    }
  }

  private int batch() {
    return db.inTx(() -> {
      var keys = db.jdbc().sql("select storage_key from platform.file_removals where next_attempt_at <= now() order by next_attempt_at limit ? for update skip locked")
          .param(BATCH).query(String.class).list();
      for (String key : keys) {
        try {
          store.delete(key);
          db.jdbc().sql("delete from platform.file_removals where storage_key = ?").param(key).update();
        } catch (RuntimeException e) {
          db.jdbc().sql("""
                  update platform.file_removals set attempts = attempts + 1, last_error = ?,
                    next_attempt_at = now() + least(interval '6 hours', interval '1 minute' * power(2, least(attempts, 9))) where storage_key = ?""")
              .params(e.getClass().getSimpleName(), key).update();
        }
      }
      return keys.size();
    });
  }
}
