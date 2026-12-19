package com.companybrain.mail;

import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import jakarta.mail.Folder;
import jakarta.mail.Session;
import jakarta.mail.Store;
import jakarta.mail.event.MessageCountAdapter;
import jakarta.mail.event.MessageCountEvent;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.eclipse.angus.mail.imap.IdleManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Holds an IMAP IDLE connection to the inbox of every mailbox, so the mail host tells Brain the
 * moment something arrives and the sync runs at once instead of waiting for the next poll (ADR 0037).
 * One shared thread watches all connections. The minute-by-minute poll stays as the safety net: if
 * a connection drops, the poll still finds the mail and this class reopens the connection.
 * Connections are renewed every 20 minutes because many hosts drop a silent IDLE after 30.
 */
@Component
@ConditionalOnProperty(name = "cb.mail.worker-enabled", havingValue = "true")
class MailIdleWatcher implements DisposableBean {
  private static final Logger log = LoggerFactory.getLogger(MailIdleWatcher.class);
  private static final Duration RENEW_AFTER = Duration.ofMinutes(20);

  private record Watch(UUID tenantId, Store store, Folder inbox, Instant started) {}

  private final MailSync sync;
  private final TenantDirectory tenants;
  private final ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();
  private final Map<UUID, Watch> watches = new ConcurrentHashMap<>();

  MailIdleWatcher(MailSync sync, TenantDirectory tenants) {
    this.sync = sync;
    this.tenants = tenants;
  }

  /** How many mailboxes currently have a live IDLE connection (for the health view and tests). */
  int watching() {
    return watches.size();
  }

  boolean isWatching(UUID mailboxId) {
    var w = watches.get(mailboxId);
    return w != null && w.inbox().isOpen();
  }

  @Scheduled(fixedDelayString = "${cb.mail.idle-reconcile-millis:30000}", initialDelayString = "${cb.mail.idle-reconcile-millis:30000}")
  void reconcile() {
    var wanted = new HashSet<UUID>();
    for (var tenant : tenants.all()) {
      if (!tenant.active()) continue;
      try {
        TenantContext.callAs(tenant.id(), () -> {
          for (UUID id : sync.idleTargets()) {
            wanted.add(id);
            var current = watches.get(id);
            if (current != null && (!current.inbox().isOpen() || current.started().isBefore(Instant.now().minus(RENEW_AFTER)))) {
              drop(id);
              current = null;
            }
            if (current == null) open(tenant.id(), id);
          }
          return null;
        });
      } catch (RuntimeException e) {
        log.warn("Mail IDLE set-up failed for a workspace: {}", e.toString());
      }
    }
    for (UUID id : Set.copyOf(watches.keySet())) if (!wanted.contains(id)) drop(id);
  }

  /** One session and idle manager per connection security mode, so each keeps its own TLS rules. */
  private record Idler(Session session, IdleManager manager) {}

  private final Map<String, Idler> idlers = new ConcurrentHashMap<>();

  private Idler idler(String tls) {
    return idlers.computeIfAbsent(tls, k -> {
      try {
        var props = MailConnector.Jakarta.props("imap", k);
        String prefix = "mail." + ("tls".equals(k) ? "imaps" : "imap") + ".";
        props.put(prefix + "usesocketchannels", "true");
        // a long-lived idle connection has no read timeout
        props.remove(prefix + "timeout");
        var session = Session.getInstance(props);
        return new Idler(session, new IdleManager(session, pool));
      } catch (java.io.IOException e) {
        throw new IllegalStateException(e);
      }
    });
  }

  private void open(UUID tenantId, UUID mailboxId) {
    var settings = sync.idleSettings(mailboxId);
    if (settings == null) return;
    try {
      var idler = idler(settings.imapTls());
      var im = idler.manager();
      Store store = idler.session().getStore("tls".equals(settings.imapTls()) ? "imaps" : "imap");
      store.connect(settings.imapHost(), settings.imapPort(), settings.username(), settings.password());
      Folder inbox = store.getFolder("INBOX");
      inbox.open(Folder.READ_ONLY);
      inbox.addMessageCountListener(new MessageCountAdapter() {
        @Override
        public void messagesAdded(MessageCountEvent e) {
          changed();
        }

        @Override
        public void messagesRemoved(MessageCountEvent e) {
          changed();
        }

        private void changed() {
          pool.submit(() -> {
            try {
              TenantContext.callAs(tenantId, () -> sync.sync(mailboxId));
            } catch (RuntimeException ex) {
              log.warn("Mail sync after IDLE failed: {}", ex.toString());
            }
            var w = watches.get(mailboxId);
            if (w != null && w.inbox().isOpen()) {
              try {
                im.watch(w.inbox());
              } catch (Exception ex) {
                drop(mailboxId);
              }
            }
          });
        }
      });
      watches.put(mailboxId, new Watch(tenantId, store, inbox, Instant.now()));
      im.watch(inbox);
    } catch (Exception e) {
      // the poll still covers this mailbox; the next reconcile tries again
      log.debug("Could not hold an IDLE connection for one mailbox: {}", e.toString());
      drop(mailboxId);
    }
  }

  private void drop(UUID mailboxId) {
    var w = watches.remove(mailboxId);
    if (w == null) return;
    try {
      if (w.inbox().isOpen()) w.inbox().close(false);
    } catch (Exception ignored) {
      // closing a dead connection may fail; nothing to do
    }
    try {
      w.store().close();
    } catch (Exception ignored) {
      // same
    }
  }

  @Override
  public void destroy() {
    for (UUID id : Set.copyOf(watches.keySet())) drop(id);
    for (var i : idlers.values()) i.manager().stop();
    pool.shutdownNow();
  }
}
