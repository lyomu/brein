package com.companybrain.platform;

import java.time.LocalDate;
import java.time.ZoneOffset;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Saves each workspace's figures for the day (ADR 0041, stage 2). Every hour it refreshes today and yesterday, so yesterday is final
 * shortly after midnight and today's figures are at most an hour old. Running twice for the same day replaces that day.
 */
@Component
class UsageHistory {
  private static final Logger log = LoggerFactory.getLogger(UsageHistory.class);
  private final PlatformDb db;
  private final boolean scheduled;

  UsageHistory(PlatformDb db, @Value("${cb.platform.usage-history:true}") boolean scheduled) {
    this.db = db;
    this.scheduled = scheduled;
  }

  @EventListener(ApplicationReadyEvent.class)
  void onStart() {
    refresh();
  }

  @Scheduled(cron = "0 5 * * * *", zone = "UTC")
  void refresh() {
    if (!scheduled) return;
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    try {
      snapshot(today.minusDays(1));
      snapshot(today);
    } catch (RuntimeException e) {
      log.warn("Could not save today's usage figures", e);
    }
  }

  int snapshot(LocalDate day) {
    return db.jdbc().sql("select cb_usage_snapshot(?)").param(day).query(Integer.class).single();
  }
}
