package com.companybrain.mail;

import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.storage.ObjectStore;
import jakarta.mail.Flags;
import jakarta.mail.Folder;
import jakarta.mail.Message;
import jakarta.mail.Session;
import jakarta.mail.Store;
import jakarta.mail.UIDFolder;
import jakarta.mail.internet.MimeMessage;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Pulls mail from a company's own mail host into Brain over IMAP (ADR 0037). One worker owns a
 * mailbox at a time (a lease), new mail is fetched by UID, flags and removals are mirrored for the
 * newest 200 messages of each folder, and a changed UIDVALIDITY makes Brain resync that folder.
 * Network calls never run inside a database transaction.
 */
@Service
public class MailSync {
  private static final Logger log = LoggerFactory.getLogger(MailSync.class);
  static final int BATCH = 100;
  static final int FLAG_WINDOW = 200;

  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final ObjectStore store;
  private final Outbox outbox;
  private final MailThreads threads;
  private final Notifications notifications;
  private final AuditLog audit;
  private final TransactionTemplate tx;

  MailSync(JdbcClient jdbc, Mailboxes mailboxes, ObjectStore store, Outbox outbox, MailThreads threads, Notifications notifications, AuditLog audit,
      PlatformTransactionManager txManager) {
    this.threads = threads;
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.store = store;
    this.outbox = outbox;
    this.notifications = notifications;
    this.audit = audit;
    this.tx = new TransactionTemplate(txManager);
  }

  public record MailSyncResult(int received, int removed, int flagsUpdated, @Nullable String error) {}

  private record FolderState(UUID id, @Nullable Long validity, long highest) {}

  /** "Sync now" for a person who can open the mailbox. */
  public MailSyncResult syncNow(UUID mailboxId) {
    UUID me = CurrentUser.require().membershipId();
    if (!Boolean.TRUE.equals(tx.execute(s -> mailboxes.canOpen(mailboxId, me)))) throw ApiException.notFound("That mailbox doesn't exist.");
    return sync(mailboxId);
  }

  /** Worker entry: syncs every mailbox of the current workspace that is due. Returns how many it tried. */
  public int syncDue() {
    var ids = tx.execute(s -> jdbc.sql("""
        select id from mailboxes where disconnected_at is null
          and (last_attempt is null or last_attempt < now() - interval '45 seconds')
          and (health <> 'needs_attention' or last_attempt < now() - interval '1 hour')
        order by last_attempt nulls first limit 50""").query(UUID.class).list());
    for (UUID id : ids) sync(id);
    return ids.size();
  }

  /** The mailboxes of this workspace that should hold a live IDLE connection. */
  List<UUID> idleTargets() {
    return tx.execute(s -> jdbc.sql("select id from mailboxes where disconnected_at is null and health <> 'needs_attention'").query(UUID.class).list());
  }

  @Nullable MailConnector.Settings idleSettings(UUID id) {
    return tx.execute(s -> mailboxes.settings(id));
  }

  MailSyncResult sync(UUID id) {
    boolean claimed = tx.execute(s -> jdbc.sql("""
        update mailboxes set sync_lease_until = now() + interval '5 minutes', last_attempt = now()
        where id = :id and disconnected_at is null and (sync_lease_until is null or sync_lease_until < now())""").param("id", id).update()) == 1;
    if (!claimed) return new MailSyncResult(0, 0, 0, "Another worker is syncing this mailbox.");
    try {
      var settings = tx.execute(s -> mailboxes.settings(id));
      var info = tx.execute(s -> jdbc.sql("select address, backfill_days from mailboxes where id = :id").param("id", id)
          .query((rs, n) -> new Object[] {rs.getString(1), rs.getInt(2)}).single());
      var result = run(id, (String) info[0], (Integer) info[1], settings);
      tx.executeWithoutResult(s -> jdbc.sql("update mailboxes set sync_lease_until = null, health = 'ok', health_detail = '', last_sync = now() where id = :id")
          .param("id", id).update());
      return result;
    } catch (Exception e) {
      String detail = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
      if (detail.length() > 300) detail = detail.substring(0, 300);
      final String shown = detail;
      log.warn("Mail sync failed for one mailbox: {}", e.toString());
      tx.executeWithoutResult(s -> {
        var row = jdbc.sql("select health, created_by, address from mailboxes where id = :id").param("id", id)
            .query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3)}).optional();
        jdbc.sql("update mailboxes set sync_lease_until = null, health = 'needs_attention', health_detail = :d where id = :id").param("d", shown).param("id", id).update();
        if (row.isPresent() && !"needs_attention".equals(row.get()[0])) {
          audit.record("mailbox.needs_attention", "mailbox", id, Map.of());
          notifications.notify((UUID) row.get()[1], NotificationType.MAIL_MAILBOX, row.get()[2] + " stopped syncing", shown + " Brain will try again every hour.",
              "/admin/mail", null);
        }
      });
      return new MailSyncResult(0, 0, 0, shown);
    }
  }

  private MailSyncResult run(UUID mailboxId, String address, int backfillDays, MailConnector.Settings s) throws Exception {
    Session session = Session.getInstance(MailConnector.Jakarta.props("imap", s.imapTls()));
    int received = 0, removed = 0, flagged = 0;
    try (Store imap = session.getStore("tls".equals(s.imapTls()) ? "imaps" : "imap")) {
      imap.connect(s.imapHost(), s.imapPort(), s.username(), s.password());
      for (Folder f : imap.getDefaultFolder().list("*")) {
        if ((f.getType() & Folder.HOLDS_MESSAGES) == 0) continue;
        String role = roleOf(f);
        FolderState found = tx.execute(st -> ensureFolder(mailboxId, f.getFullName(), role));
        FolderState fs = found;
        try {
          f.open(Folder.READ_ONLY);
          var uf = (UIDFolder) f;
          long validity = uf.getUIDValidity();
          if (fs.validity() != null && fs.validity() != validity) {
            tx.executeWithoutResult(st -> jdbc.sql("delete from mail_messages where folder_id = :f").param("f", found.id()).update());
            fs = new FolderState(found.id(), validity, 0);
            tx.executeWithoutResult(st -> tidyThreads(mailboxId));
          }
          final FolderState cur = fs;
          tx.executeWithoutResult(st -> jdbc.sql("update mail_folders set uid_validity = :v, role = :r, last_polled = now() where id = :id")
              .param("v", validity).param("r", role).param("id", cur.id()).update());
          Instant cutoff = Instant.now().minus(backfillDays, ChronoUnit.DAYS);
          boolean first = cur.highest() == 0;
          Message[] fresh = uf.getMessagesByUID(cur.highest() + 1, UIDFolder.LASTUID);
          int taken = 0;
          for (Message msg : fresh) {
            long uid = uf.getUID(msg);
            if (uid <= cur.highest()) continue;
            if (taken++ >= BATCH) break;
            // a message Brain moved here itself already has its row (see moveOnHost)
            if (Boolean.TRUE.equals(tx.execute(st -> jdbc.sql("select exists (select 1 from mail_messages where folder_id = :f and uid = :u)")
                .param("f", cur.id()).param("u", uid).query(Boolean.class).single()))) {
              tx.executeWithoutResult(st -> jdbc.sql("update mail_folders set highest_uid = greatest(highest_uid, :u) where id = :f").param("u", uid).param("f", cur.id()).update());
              continue;
            }
            Instant when = msg.getReceivedDate() != null ? msg.getReceivedDate().toInstant() : (msg.getSentDate() != null ? msg.getSentDate().toInstant() : Instant.now());
            if (first && (backfillDays == 0 || when.isBefore(cutoff))) {
              tx.executeWithoutResult(st -> jdbc.sql("update mail_folders set highest_uid = greatest(highest_uid, :u) where id = :f").param("u", uid).param("f", cur.id()).update());
              continue;
            }
            var parsed = MailParser.parse((MimeMessage) msg);
            var flags = flagNames(msg.getFlags());
            String rawKey = null;
            var attKeys = new ArrayList<String>();
            String tenant = TenantContext.require().toString();
            if (store.enabled()) {
              if (parsed.raw().length > 0) {
                rawKey = tenant + "/mail/" + mailboxId + "/" + cur.id() + "-" + uid + ".eml";
                store.put(rawKey, parsed.raw(), "message/rfc822");
              }
              for (var a : parsed.attachments()) {
                String key = a.bytes().length == 0 ? null : tenant + "/mail/" + mailboxId + "/att/" + UUID.randomUUID();
                if (key != null) store.put(key, a.bytes(), a.contentType());
                attKeys.add(key);
              }
            }
            final String rk = rawKey;
            tx.executeWithoutResult(st -> insertMessage(mailboxId, address, cur.id(), role, uid, parsed, flags, rk, attKeys));
            received++;
          }
          var changes = refreshFlags(uf, cur.id(), mailboxId);
          removed += changes[0];
          flagged += changes[1];
        } finally {
          if (f.isOpen()) f.close(false);
        }
      }
    }
    return new MailSyncResult(received, removed, flagged, null);
  }

  private int[] refreshFlags(UIDFolder uf, UUID folderId, UUID mailboxId) throws Exception {
    var rows = tx.execute(st -> jdbc.sql("select id, uid, flags from mail_messages where folder_id = :f and uid is not null order by uid desc limit " + FLAG_WINDOW)
        .param("f", folderId).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getLong(2), List.of((String[]) rs.getArray(3).getArray())}).list());
    if (rows.isEmpty()) return new int[] {0, 0};
    long[] uids = rows.stream().mapToLong(r -> (Long) r[1]).toArray();
    Message[] ms = uf.getMessagesByUID(uids);
    int removed = 0, changed = 0;
    for (int i = 0; i < rows.size(); i++) {
      UUID messageId = (UUID) rows.get(i)[0];
      if (ms[i] == null || ms[i].isExpunged()) {
        tx.executeWithoutResult(st -> jdbc.sql("delete from mail_messages where id = :id").param("id", messageId).update());
        removed++;
        continue;
      }
      var now = flagNames(ms[i].getFlags());
      @SuppressWarnings("unchecked") List<String> was = (List<String>) rows.get(i)[2];
      if (!new java.util.HashSet<>(now).equals(new java.util.HashSet<>(was))) {
        tx.executeWithoutResult(st -> jdbc.sql("update mail_messages set flags = cast(:f as text[]) where id = :id").param("f", now.toArray(new String[0])).param("id", messageId).update());
        changed++;
      }
    }
    if (removed > 0) tx.executeWithoutResult(st -> tidyThreads(mailboxId));
    return new int[] {removed, changed};
  }

  private static List<String> flagNames(Flags f) {
    var out = new ArrayList<String>();
    if (f.contains(Flags.Flag.SEEN)) out.add("seen");
    if (f.contains(Flags.Flag.FLAGGED)) out.add("flagged");
    if (f.contains(Flags.Flag.ANSWERED)) out.add("answered");
    if (f.contains(Flags.Flag.DRAFT)) out.add("draft");
    if (f.contains(Flags.Flag.DELETED)) out.add("deleted");
    return out;
  }

  static String roleOf(Folder f) {
    String n = f.getFullName().toLowerCase(Locale.ROOT);
    String last = n.contains(".") ? n.substring(n.lastIndexOf('.') + 1) : n.contains("/") ? n.substring(n.lastIndexOf('/') + 1) : n;
    return switch (last) {
      case "inbox" -> "inbox";
      case "sent", "sent items", "sent mail" -> "sent";
      case "drafts", "draft" -> "drafts";
      case "trash", "deleted items", "deleted" , "bin" -> "trash";
      case "archive", "all mail" -> "archive";
      case "junk", "spam", "junk email" -> "junk";
      default -> "other";
    };
  }

  private FolderState ensureFolder(UUID mailboxId, String name, String role) {
    jdbc.sql("insert into mail_folders (id, tenant_id, mailbox_id, name, role) values (:id, cb_current_tenant(), :b, :n, :r) on conflict (mailbox_id, name) do nothing")
        .param("id", UUID.randomUUID()).param("b", mailboxId).param("n", name).param("r", role).update();
    return jdbc.sql("select id, uid_validity, highest_uid from mail_folders where mailbox_id = :b and name = :n").param("b", mailboxId).param("n", name)
        .query((rs, n) -> new FolderState(rs.getObject(1, UUID.class), rs.getObject(2, Long.class), rs.getLong(3))).single();
  }

  private void insertMessage(UUID mailboxId, String mailboxAddress, UUID folderId, String folderRole, long uid, MailParser.Parsed p, List<String> flags,
      @Nullable String rawKey, List<String> attKeys) {
    String subject = MailParser.normaliseSubject(p.subject());
    var parts = new ArrayList<String>(p.to());
    parts.addAll(p.cc());
    if (!p.fromAddr().isEmpty()) parts.add(p.fromAddr());
    String[] participants = parts.stream().distinct().toArray(String[]::new);
    boolean out = mailboxAddress.equalsIgnoreCase(p.fromAddr()) || "sent".equals(folderRole);
    // Junk is kept so the Junk view and moves made in other mail apps agree, but spam never links itself
    // to customers, reopens a closed conversation or announces itself as new mail.
    boolean junk = "junk".equals(folderRole);
    UUID threadId = resolveThread(mailboxId, p, subject, participants);
    UUID id = UUID.randomUUID();
    int added = jdbc.sql("""
        insert into mail_messages (id, tenant_id, mailbox_id, thread_id, folder_id, uid, message_id, in_reply_to, refs, from_addr, from_name, to_addrs, cc_addrs,
          subject, sent_at, snippet, body_text, has_html, body_html, flags, direction, raw_key)
        values (:id, cb_current_tenant(), :b, :t, :f, :u, :mid, :irt, cast(:refs as text[]), :fa, :fn, cast(:to as text[]), cast(:cc as text[]),
          :s, :at, :sn, :body, :hasHtml, :html, cast(:flags as text[]), :dir, :raw)
        on conflict do nothing""")
        .param("id", id).param("b", mailboxId).param("t", threadId).param("f", folderId).param("u", uid).param("mid", p.messageId()).param("irt", p.inReplyTo())
        .param("refs", p.refs().toArray(new String[0])).param("fa", p.fromAddr()).param("fn", p.fromName()).param("to", p.to().toArray(new String[0]))
        .param("cc", p.cc().toArray(new String[0])).param("s", p.subject()).param("at", OffsetDateTime.ofInstant(p.sentAt(), ZoneOffset.UTC))
        .param("sn", p.snippet()).param("body", p.body()).param("hasHtml", p.hasHtml()).param("html", p.html()).param("flags", flags.toArray(new String[0]))
        .param("dir", out ? "out" : "in").param("raw", rawKey).update();
    if (added == 1) {
      for (int i = 0; i < p.attachments().size(); i++) {
        var a = p.attachments().get(i);
        jdbc.sql("insert into mail_attachments (id, tenant_id, message_id, file_name, content_type, size_bytes, storage_key, content_id, scan_status) values (:id, cb_current_tenant(), :m, :n, :t, :s, :k, :c, :ss)")
            .param("id", UUID.randomUUID()).param("m", id).param("n", a.fileName()).param("t", a.contentType()).param("s", (long) a.bytes().length)
            .param("k", i < attKeys.size() ? attKeys.get(i) : null).param("c", a.contentId())
            .param("ss", i < attKeys.size() && attKeys.get(i) != null ? "pending" : "skipped").update();
      }
      jdbc.sql("""
          update mail_threads set message_count = message_count + 1, last_message_at = greatest(last_message_at, :at),
            participants = (select coalesce(array_agg(distinct x), '{}') from unnest(participants || cast(:p as text[])) x),
            status = case when status = 'closed' and :inbound then 'open' else status end
          where id = :t""").param("at", OffsetDateTime.ofInstant(p.sentAt(), ZoneOffset.UTC)).param("p", participants).param("inbound", !out && !junk).param("t", threadId).update();
      if (!junk) threads.autoLink(threadId, mailboxAddress, List.of(participants));
      // Only recent mail starts a client's reply clock: a first sync of years of history must not raise old deadlines.
      if (!junk && (out || p.sentAt().isAfter(Instant.now().minus(1, ChronoUnit.DAYS)))) threads.clock(threadId, mailboxId, p.sentAt(), out);
      if (!out && !junk && p.sentAt().isAfter(Instant.now().minus(1, ChronoUnit.DAYS)))
        outbox.publish("mail.message_received", Map.of("mailboxId", mailboxId.toString(), "threadId", threadId.toString()));
    }
    jdbc.sql("update mail_folders set highest_uid = greatest(highest_uid, :u) where id = :f").param("u", uid).param("f", folderId).update();
  }

  /** Threads by Message-ID, In-Reply-To and References; by subject and people only when the headers are missing. */
  private UUID resolveThread(UUID mailboxId, MailParser.Parsed p, String subject, String[] participants) {
    var ids = new ArrayList<String>(p.refs());
    if (p.inReplyTo() != null) ids.add(p.inReplyTo());
    if (p.messageId() != null) ids.add(p.messageId());
    if (!ids.isEmpty()) {
      Optional<UUID> hit = jdbc.sql("select thread_id from mail_messages where mailbox_id = :b and message_id = any(cast(:ids as text[])) order by sent_at desc limit 1")
          .param("b", mailboxId).param("ids", ids.toArray(new String[0])).query(UUID.class).optional();
      if (hit.isPresent()) return hit.get();
    }
    if (p.refs().isEmpty() && p.inReplyTo() == null && !subject.isEmpty()) {
      Optional<UUID> hit = jdbc.sql("""
          select id from mail_threads where mailbox_id = :b and lower(subject) = lower(:s) and last_message_at > :since and participants && cast(:p as text[])
          order by last_message_at desc limit 1""")
          .param("b", mailboxId).param("s", subject).param("since", OffsetDateTime.ofInstant(p.sentAt().minus(30, ChronoUnit.DAYS), ZoneOffset.UTC))
          .param("p", participants).query(UUID.class).optional();
      if (hit.isPresent()) return hit.get();
    }
    UUID t = UUID.randomUUID();
    jdbc.sql("insert into mail_threads (id, tenant_id, mailbox_id, subject, participants, last_message_at) values (:id, cb_current_tenant(), :b, :s, cast(:p as text[]), :at)")
        .param("id", t).param("b", mailboxId).param("s", subject).param("p", participants).param("at", OffsetDateTime.ofInstant(p.sentAt(), ZoneOffset.UTC)).update();
    return t;
  }

  private void tidyThreads(UUID mailboxId) {
    jdbc.sql("delete from mail_threads t where t.mailbox_id = :b and not exists (select 1 from mail_messages m where m.thread_id = t.id)").param("b", mailboxId).update();
    jdbc.sql("update mail_threads t set message_count = (select count(*) from mail_messages m where m.thread_id = t.id) where t.mailbox_id = :b").param("b", mailboxId).update();
  }

  // ---- Writing back to the mail host ---------------------------------------------------------

  private record Where(UUID mailboxId, String folder, long uid, UUID threadId) {}

  private Where locate(UUID messageId) {
    UUID me = CurrentUser.require().membershipId();
    return tx.execute(st -> {
      var w = jdbc.sql("select m.mailbox_id, f.name, m.uid, m.thread_id from mail_messages m join mail_folders f on f.id = m.folder_id where m.id = :id and m.uid is not null")
          .param("id", messageId).query((rs, n) -> new Where(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getObject(4, UUID.class))).optional()
          .orElseThrow(() -> ApiException.notFound("That message doesn't exist."));
      if (!mailboxes.canOpen(w.mailboxId(), me)) throw ApiException.notFound("That message doesn't exist.");
      return w;
    });
  }

  private interface Action {
    void apply(Folder folder, Message message, Store store) throws Exception;
  }

  private void onHost(Where w, Action action) {
    var s = tx.execute(st -> mailboxes.settings(w.mailboxId()));
    Session session = Session.getInstance(MailConnector.Jakarta.props("imap", s.imapTls()));
    try (Store imap = session.getStore("tls".equals(s.imapTls()) ? "imaps" : "imap")) {
      imap.connect(s.imapHost(), s.imapPort(), s.username(), s.password());
      Folder f = imap.getFolder(w.folder());
      f.open(Folder.READ_WRITE);
      try {
        Message m = ((UIDFolder) f).getMessageByUID(w.uid());
        if (m == null) throw ApiException.notFound("That message is no longer on the mail host.");
        action.apply(f, m, imap);
      } finally {
        if (f.isOpen()) f.close(true);
      }
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw ApiException.conflict("mail_host_error", "The mail host did not accept the change: " + e.getMessage());
    }
  }

  /** Marks a message read or unread, or starred or not, on the mail host and in Brain. */
  public void setFlag(UUID messageId, String flag, boolean on) {
    Flags.Flag f = switch (flag) {
      case "seen" -> Flags.Flag.SEEN;
      case "flagged" -> Flags.Flag.FLAGGED;
      default -> throw ApiException.badRequest("invalid_flag", "A message can be marked seen or flagged.");
    };
    var w = locate(messageId);
    onHost(w, (folder, m, imap) -> m.setFlag(f, on));
    tx.executeWithoutResult(st -> jdbc.sql(on
        ? "update mail_messages set flags = (select array_agg(distinct x) from unnest(flags || cast(:f as text)) x) where id = :id"
        : "update mail_messages set flags = array_remove(flags, :f) where id = :id").param("f", flag).param("id", messageId).update());
  }

  /** Moves a message to Trash; a message already in Trash is deleted for good. On the mail host and in Brain. */
  public void delete(UUID messageId) {
    UUID me = CurrentUser.require().membershipId();
    var locs = tx.execute(st -> located("m.id = :id", messageId));
    if (locs.isEmpty() || !mailboxes.canOpen(locs.get(0).mailboxId(), me)) throw ApiException.notFound("That message doesn't exist.");
    apply(locs.get(0).mailboxId(), locs, "trash".equals(locs.get(0).role()) ? "delete" : "trash");
  }

  public static final java.util.Set<String> THREAD_ACTIONS = java.util.Set.of("read", "unread", "star", "unstar", "archive", "trash", "inbox", "junk", "delete");

  private record Loc(UUID id, UUID mailboxId, UUID threadId, UUID folderId, String folder, String role, long uid, String direction, List<String> flags,
      OffsetDateTime sentAt) {}

  private List<Loc> located(String where, Object param) {
    return jdbc.sql("""
        select m.id, m.mailbox_id, m.thread_id, f.id, f.name, f.role, m.uid, m.direction, m.flags, m.sent_at
        from mail_messages m join mail_folders f on f.id = m.folder_id where m.uid is not null and\s""" + where + " order by m.sent_at")
        .param(param instanceof List ? "ids" : "id", param)
        .query((rs, n) -> new Loc(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getObject(4, UUID.class), rs.getString(5),
            rs.getString(6), rs.getLong(7), rs.getString(8), List.of((String[]) rs.getArray(9).getArray()), rs.getObject(10, OffsetDateTime.class))).list();
  }

  /**
   * One action on whole conversations, the way Gmail and Outlook do it: read and archive cover every
   * message, unread and star the newest one. Only conversations in mailboxes the person can open are
   * touched; asking only for others' is "not found". Returns how many messages changed.
   */
  public int threadAction(List<UUID> threadIds, String action) {
    if (action == null || !THREAD_ACTIONS.contains(action)) throw ApiException.badRequest("invalid_action", "That isn't something you can do to a conversation.");
    if (threadIds == null || threadIds.isEmpty() || threadIds.size() > 100) throw ApiException.badRequest("invalid_threads", "Choose between 1 and 100 conversations.");
    UUID me = CurrentUser.require().membershipId();
    if (!CurrentUser.require().isTenantUser()) throw ApiException.forbidden("Mail is for workspace members.");
    var all = tx.execute(st -> {
      var rows = located("m.thread_id in (:ids)", threadIds.stream().distinct().toList());
      var open = new java.util.HashMap<UUID, Boolean>();
      return rows.stream().filter(l -> open.computeIfAbsent(l.mailboxId(), b -> mailboxes.canOpen(b, me))).toList();
    });
    if (all.isEmpty()) {
      boolean any = Boolean.TRUE.equals(tx.execute(st -> jdbc.sql("select exists (select 1 from mail_threads where id in (:ids))").param("ids", threadIds).query(Boolean.class).single()));
      boolean mine = any && Boolean.TRUE.equals(tx.execute(st -> jdbc.sql("select mailbox_id from mail_threads where id in (:ids)").param("ids", threadIds).query(UUID.class).list()
          .stream().anyMatch(b -> mailboxes.canOpen(b, me))));
      if (!mine) throw ApiException.notFound("That conversation doesn't exist.");
      return 0;
    }
    var byThread = new java.util.LinkedHashMap<UUID, List<Loc>>();
    for (var l : all) byThread.computeIfAbsent(l.threadId(), k -> new ArrayList<>()).add(l);
    var targets = new ArrayList<Loc>();
    for (var msgs : byThread.values()) {
      Loc newest = msgs.get(msgs.size() - 1);
      Loc newestIn = msgs.stream().filter(l -> "in".equals(l.direction())).reduce((a, b) -> b).orElse(newest);
      switch (action) {
        case "read" -> msgs.stream().filter(l -> !l.flags().contains("seen")).forEach(targets::add);
        case "unread" -> { if (newestIn.flags().contains("seen")) targets.add(newestIn); }
        case "star" -> { if (msgs.stream().noneMatch(l -> l.flags().contains("flagged"))) targets.add(newest); }
        case "unstar" -> msgs.stream().filter(l -> l.flags().contains("flagged")).forEach(targets::add);
        case "archive", "junk" -> msgs.stream().filter(l -> "inbox".equals(l.role())).forEach(targets::add);
        case "trash" -> msgs.stream().filter(l -> !"trash".equals(l.role())).forEach(targets::add);
        case "inbox" -> msgs.stream().filter(l -> List.of("archive", "junk", "trash").contains(l.role())).forEach(targets::add);
        case "delete" -> msgs.stream().filter(l -> "trash".equals(l.role())).forEach(targets::add);
        default -> { }
      }
    }
    var byBox = new java.util.LinkedHashMap<UUID, List<Loc>>();
    for (var l : targets) byBox.computeIfAbsent(l.mailboxId(), k -> new ArrayList<>()).add(l);
    for (var e : byBox.entrySet()) apply(e.getKey(), e.getValue(), action);
    return targets.size();
  }

  /** Where a message goes back to when it leaves Archive, Junk or Trash: received mail to the inbox, sent mail to Sent. */
  private static String destination(String action, Loc l) {
    return switch (action) {
      case "archive" -> "archive";
      case "junk" -> "junk";
      case "trash" -> "trash";
      case "inbox" -> "in".equals(l.direction()) ? "inbox" : "sent";
      default -> null;
    };
  }

  private static final Map<String, String> DEFAULT_NAMES = Map.of("archive", "Archive", "junk", "Junk", "trash", "Trash", "sent", "Sent", "inbox", "INBOX");

  private record Moved(Loc loc, @Nullable String folder, @Nullable String role, long uid) {}

  /** Changes several messages of one mailbox over one connection, then mirrors the result in Brain. */
  private void apply(UUID mailboxId, List<Loc> locs, String action) {
    if (locs.isEmpty()) return;
    var s = tx.execute(st -> mailboxes.settings(mailboxId));
    var moved = new ArrayList<Moved>();
    Session session = Session.getInstance(MailConnector.Jakarta.props("imap", s.imapTls()));
    try (Store imap = session.getStore("tls".equals(s.imapTls()) ? "imaps" : "imap")) {
      imap.connect(s.imapHost(), s.imapPort(), s.username(), s.password());
      var byRole = new java.util.HashMap<String, Folder>();
      for (Folder f : imap.getDefaultFolder().list("*")) byRole.putIfAbsent(roleOf(f), f);
      var bySource = new java.util.LinkedHashMap<String, List<Loc>>();
      for (var l : locs) bySource.computeIfAbsent(l.folder(), k -> new ArrayList<>()).add(l);
      for (var e : bySource.entrySet()) {
        Folder src = imap.getFolder(e.getKey());
        src.open(Folder.READ_WRITE);
        try {
          for (var l : e.getValue()) {
            Message m = ((UIDFolder) src).getMessageByUID(l.uid());
            if (m == null) {
              moved.add(new Moved(l, null, null, -1));
              continue;
            }
            switch (action) {
              case "read", "unread" -> m.setFlag(Flags.Flag.SEEN, "read".equals(action));
              case "star", "unstar" -> m.setFlag(Flags.Flag.FLAGGED, "star".equals(action));
              case "delete" -> {
                m.setFlag(Flags.Flag.DELETED, true);
                moved.add(new Moved(l, null, null, -1));
              }
              default -> {
                String role = destination(action, l);
                Folder dest = byRole.get(role);
                if (dest == null) {
                  dest = imap.getFolder(DEFAULT_NAMES.get(role));
                  if (!dest.exists()) dest.create(Folder.HOLDS_MESSAGES);
                  byRole.put(role, dest);
                }
                long newUid = -1;
                if (src instanceof org.eclipse.angus.mail.imap.IMAPFolder imf) {
                  var r = imf.copyUIDMessages(new Message[] {m}, dest);
                  if (r != null && r.length > 0 && r[0] != null) newUid = r[0].uid;
                } else {
                  src.copyMessages(new Message[] {m}, dest);
                }
                m.setFlag(Flags.Flag.DELETED, true);
                moved.add(new Moved(l, dest.getFullName(), role, newUid));
              }
            }
          }
        } finally {
          if (src.isOpen()) src.close(true);
        }
      }
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw ApiException.conflict("mail_host_error", "The mail host did not accept the change: " + e.getMessage());
    }
    tx.executeWithoutResult(st -> {
      switch (action) {
        case "read", "unread", "star", "unstar" -> {
          String flag = action.contains("read") ? "seen" : "flagged";
          boolean on = "read".equals(action) || "star".equals(action);
          for (var l : locs) jdbc.sql(on
              ? "update mail_messages set flags = (select array_agg(distinct x) from unnest(flags || cast(:f as text)) x) where id = :id"
              : "update mail_messages set flags = array_remove(flags, :f) where id = :id").param("f", flag).param("id", l.id()).update();
        }
        default -> {
          for (var mv : moved) {
            if (mv.folder() == null || mv.uid() < 0) {
              // gone, or moved without a known new UID: the next sync brings the copy in from its new folder
              jdbc.sql("delete from mail_messages where id = :id").param("id", mv.loc().id()).update();
              continue;
            }
            var dest = ensureFolder(mailboxId, mv.folder(), mv.role());
            jdbc.sql("update mail_messages set folder_id = :f, uid = :u where id = :id").param("f", dest.id()).param("u", mv.uid()).param("id", mv.loc().id()).update();
          }
          tidyThreads(mailboxId);
          audit.record("mail.messages_moved", "mailbox", mailboxId, Map.of("action", action, "messages", moved.size()));
        }
      }
    });
  }

  /** Removes the mail of mailboxes disconnected more than 30 days ago, and its files. */
  public int purgeDisconnected() {
    return tx.execute(st -> {
      var gone = jdbc.sql("select id from mailboxes where disconnected_at < now() - interval '30 days'").query(UUID.class).list();
      for (UUID id : gone) {
        var keys = new ArrayList<String>();
        keys.addAll(jdbc.sql("select raw_key from mail_messages where mailbox_id = :b and raw_key is not null").param("b", id).query(String.class).list());
        keys.addAll(jdbc.sql("select a.storage_key from mail_attachments a join mail_messages m on m.id = a.message_id where m.mailbox_id = :b and a.storage_key is not null")
            .param("b", id).query(String.class).list());
        for (String k : keys) {
          try { store.delete(k); } catch (RuntimeException ignored) { /* the file is already gone */ }
        }
        jdbc.sql("delete from mailboxes where id = :id").param("id", id).update();
        audit.record("mailbox.purged", "mailbox", id, Map.of());
      }
      return gone.size();
    });
  }
}
