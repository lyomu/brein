package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import io.micrometer.observation.Observation;
import io.micrometer.observation.ObservationHandler;
import io.micrometer.observation.ObservationRegistry;
import java.net.InetAddress;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.annotation.SchedulingConfigurer;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;
import org.springframework.scheduling.support.ScheduledTaskObservationContext;
import org.springframework.stereotype.Component;

/**
 * When each scheduled job last ran (ADR 0041, stage 4). Every {@code @Scheduled} run is observed through Spring's scheduled-task
 * observations, kept in memory and saved every half minute, so no worker needs to know it is watched. Each instance saves what it
 * ran; the newest run wins.
 */
@Component
class JobRuns implements SchedulingConfigurer {
  private static final Logger log = LoggerFactory.getLogger(JobRuns.class);

  /** The last run of one job, as the console shows it. A job is stopped when it hasn't finished for max(10 minutes, 3 of its gaps). */
  record JobRunRow(String job, OffsetDateTime lastStartedAt, @Nullable OffsetDateTime lastFinishedAt, boolean lastOk, @Nullable String lastError,
      @Nullable Integer lastGapSeconds, long runs, boolean stopped) {}

  private static final class Run {
    OffsetDateTime started;
    @Nullable OffsetDateTime finished;
    @Nullable OffsetDateTime previousStart;
    boolean ok = true;
    @Nullable String error;
    long unsaved;
    boolean dirty;
  }

  private final PlatformDb db;
  private final ObservationRegistry registry;
  private final Map<String, Run> runs = new ConcurrentHashMap<>();
  private final String instance;

  JobRuns(PlatformDb db, ObjectProvider<ObservationRegistry> registry) {
    this.db = db;
    this.registry = registry.getIfAvailable(ObservationRegistry::create);
    this.registry.observationConfig().observationHandler(new Watcher());
    String host;
    try {
      host = InetAddress.getLocalHost().getHostName();
    } catch (Exception e) {
      host = "unknown";
    }
    this.instance = host;
  }

  @Override
  public void configureTasks(ScheduledTaskRegistrar registrar) {
    registrar.setObservationRegistry(registry);
  }

  /** The jobs this instance runs. Only these can be called stopped, so a job removed from the code never alerts. */
  java.util.Set<String> known() {
    return java.util.Set.copyOf(runs.keySet());
  }

  private final class Watcher implements ObservationHandler<ScheduledTaskObservationContext> {
    @Override
    public boolean supportsContext(Observation.Context context) {
      return context instanceof ScheduledTaskObservationContext;
    }

    @Override
    public void onStart(ScheduledTaskObservationContext c) {
      var now = OffsetDateTime.now(ZoneOffset.UTC);
      runs.compute(name(c), (k, r) -> {
        if (r == null) r = new Run();
        synchronized (r) {
          r.previousStart = r.started;
          r.started = now;
          r.dirty = true;
        }
        return r;
      });
    }

    @Override
    public void onStop(ScheduledTaskObservationContext c) {
      var now = OffsetDateTime.now(ZoneOffset.UTC);
      Throwable error = c.getError();
      runs.computeIfPresent(name(c), (k, r) -> {
        synchronized (r) {
          r.finished = now;
          r.ok = error == null;
          r.error = error == null ? null : left(error.getClass().getSimpleName() + ": " + error.getMessage(), 500);
          r.unsaved++;
          r.dirty = true;
        }
        return r;
      });
    }
  }

  private static String name(ScheduledTaskObservationContext c) {
    String cls = c.getTargetClass().getSimpleName();
    int proxy = cls.indexOf("$$");
    return (proxy > 0 ? cls.substring(0, proxy) : cls) + "." + c.getMethod().getName();
  }

  private static String left(String s, int max) {
    return s.length() <= max ? s : s.substring(0, max);
  }

  @Scheduled(fixedDelay = 30_000, initialDelay = 5_000)
  void save() {
    for (var e : runs.entrySet()) {
      Run r = e.getValue();
      OffsetDateTime started, finished, previous;
      boolean ok;
      String error;
      long count;
      synchronized (r) {
        if (!r.dirty || r.started == null) continue;
        started = r.started;
        finished = r.finished;
        previous = r.previousStart;
        ok = r.ok;
        error = r.error;
        count = r.unsaved;
        r.unsaved = 0;
        r.dirty = false;
      }
      Integer gap = previous == null ? null : (int) Math.max(0, Duration.between(previous, started).toSeconds());
      try {
        db.jdbc().sql("""
                insert into platform.job_runs (job, last_started_at, last_finished_at, last_ok, last_error, last_gap_seconds, runs, instance, updated_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, now())
                on conflict (job) do update set
                  last_started_at = greatest(platform.job_runs.last_started_at, excluded.last_started_at),
                  last_finished_at = case when excluded.last_finished_at is not null
                    and (platform.job_runs.last_finished_at is null or excluded.last_finished_at >= platform.job_runs.last_finished_at)
                    then excluded.last_finished_at else platform.job_runs.last_finished_at end,
                  last_ok = case when excluded.last_started_at >= platform.job_runs.last_started_at then excluded.last_ok else platform.job_runs.last_ok end,
                  last_error = case when excluded.last_started_at >= platform.job_runs.last_started_at then excluded.last_error else platform.job_runs.last_error end,
                  last_gap_seconds = coalesce(excluded.last_gap_seconds, platform.job_runs.last_gap_seconds),
                  runs = platform.job_runs.runs + excluded.runs, instance = excluded.instance, updated_at = now()""")
            .params(e.getKey(), started, finished, ok, error, gap, count, instance).update();
      } catch (RuntimeException ex) {
        log.warn("Could not save the last run of {}: {}", e.getKey(), ex.getMessage());
        synchronized (r) {
          r.unsaved += count;
          r.dirty = true;
        }
      }
    }
  }

  List<JobRunRow> list() {
    var now = OffsetDateTime.now(ZoneOffset.UTC);
    return db.jdbc().sql("select job, last_started_at, last_finished_at, last_ok, last_error, last_gap_seconds, runs from platform.job_runs order by job")
        .query((rs, n) -> {
          var started = rs.getObject(2, OffsetDateTime.class);
          var finished = rs.getObject(3, OffsetDateTime.class);
          Integer gap = (Integer) rs.getObject(6);
          return new JobRunRow(rs.getString(1), started, finished, rs.getBoolean(4), rs.getString(5), gap, rs.getLong(7), stopped(started, finished, gap, now));
        }).list();
  }

  /** Hasn't finished for max(10 minutes, 3 of its gaps), counting from its last finish, or from its start while it is still running. */
  static boolean stopped(OffsetDateTime started, @Nullable OffsetDateTime finished, @Nullable Integer gapSeconds, OffsetDateTime now) {
    long allowed = Math.max(600, 3L * (gapSeconds == null ? 0 : gapSeconds));
    OffsetDateTime since = finished == null || finished.isBefore(started) ? started : finished;
    return Duration.between(since, now).toSeconds() > allowed;
  }
}
