package com.companybrain.platform;

import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Emails the platform team when something needs them (ADR 0041, stage 4): a job stops, events give up or pile up, or a pause
 * starts. The same alert sends at most once an hour and says how many repeats it held back. The check runs on its own thread,
 * not the shared scheduler, so a stuck job can't also stop the alert about it.
 */
@Service
class StaffAlerts implements DisposableBean {
  static final long PENDING_LIMIT = 1000;
  private static final Logger log = LoggerFactory.getLogger(StaffAlerts.class);

  private final PlatformDb db;
  private final JobRuns jobs;
  private final Mailer mailer;
  private final CbProperties props;
  private final ScheduledExecutorService timer;

  StaffAlerts(PlatformDb db, JobRuns jobs, Mailer mailer, CbProperties props, @Value("${cb.platform.staff-alerts:true}") boolean scheduled) {
    this.db = db;
    this.jobs = jobs;
    this.mailer = mailer;
    this.props = props;
    if (scheduled) {
      timer = Executors.newSingleThreadScheduledExecutor(r -> {
        var t = new Thread(r, "staff-alerts");
        t.setDaemon(true);
        return t;
      });
      timer.scheduleWithFixedDelay(() -> {
        try {
          check(jobs.known());
        } catch (RuntimeException e) {
          log.warn("Staff alert check failed: {}", e.toString());
        }
      }, 2, 1, TimeUnit.MINUTES);
    } else {
      timer = null;
    }
  }

  /** Looks for trouble among the jobs this instance runs, and in the event queue. Returns the alerts it raised. */
  int check(Set<String> knownJobs) {
    int raised = 0;
    var now = OffsetDateTime.now(ZoneOffset.UTC);
    for (var j : jobs.list()) {
      if (knownJobs.contains(j.job()) && JobRuns.stopped(j.lastStartedAt(), j.lastFinishedAt(), j.lastGapSeconds(), now)) {
        raise("job:" + j.job(), "A background job has stopped: " + j.job(),
            j.job() + " last started at " + j.lastStartedAt() + " and last finished at " + j.lastFinishedAt() + "."
                + (j.lastError() == null ? "" : "\nIts last error: " + j.lastError()));
        raised++;
      }
    }
    var counts = db.jdbc().sql("select pending, dead from cb_outbox_counts()").query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
    if (counts[1] > 0) {
      raise("events:dead", counts[1] + " events gave up after repeated failures", "Retry them from Operations once the cause is fixed.");
      raised++;
    }
    if (counts[0] > PENDING_LIMIT) {
      raise("events:pending", counts[0] + " events are waiting to be published", "The event publisher may be stopped or slow.");
      raised++;
    }
    return raised;
  }

  /** Sends now, or holds it back when the same alert went out in the last hour. Returns whether it sent. */
  boolean raise(String key, String subject, String detail) {
    // The held-back count before this send, or -1 when this one is held back too.
    int held = db.inTx(() -> {
      db.jdbc().sql("""
              insert into platform.alerts (key, detail) values (?, ?)
              on conflict (key) do update set detail = excluded.detail, last_seen_at = now()""").params(key, detail).update();
      var row = db.jdbc().sql("select held, last_sent_at is null or last_sent_at < now() - interval '1 hour' from platform.alerts where key = ? for update")
          .param(key).query((rs, n) -> new Object[] {rs.getInt(1), rs.getBoolean(2)}).single();
      if (!(Boolean) row[1]) {
        db.jdbc().sql("update platform.alerts set held = held + 1 where key = ?").param(key).update();
        return -1;
      }
      db.jdbc().sql("update platform.alerts set last_sent_at = now(), held = 0 where key = ?").param(key).update();
      return (Integer) row[0];
    });
    if (held < 0) return false;
    List<String> to = db.jdbc().sql("select email from platform.staff where disabled_at is null and role in ('owner', 'support')").query(String.class).list();
    String body = detail + "\n\nSee Operations in the console:\n" + props.platformUrl() + "/operations\n"
        + "\nThe same alert is sent at most once an hour." + (held > 0 ? " " + held + " repeats were held back." : "");
    for (String email : to) mailer.send(email, "[Company Brain] " + subject, body);
    return true;
  }

  @Override
  public void destroy() {
    if (timer != null) timer.shutdownNow();
  }
}
