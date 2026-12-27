package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import com.companybrain.storage.ObjectStore;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * The public status page (ADR 0050): a small static page and its JSON, built from the services' health and the incidents staff chose to
 * show, and published to file storage under its own prefix, so it can be served from separate hosting that stays up when the product is
 * down. Nothing about any workspace is on it: no names, no counts. Published every five minutes and whenever an incident changes.
 */
@Service
class StatusPage {
  private static final Logger log = LoggerFactory.getLogger(StatusPage.class);
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm 'UTC'").withZone(ZoneOffset.UTC);
  /** How long a resolved incident stays on the page. */
  static final int SHOW_RESOLVED_DAYS = 14;

  record StatusPageState(@Nullable OffsetDateTime publishedAt, boolean ok, String detail, @Nullable String publicUrl, boolean storage,
      @Schema(allowableValues = {"operational", "degraded", "partial_outage", "major_outage"}) String overall, int incidents) {}

  record StatusComponent(String name, String state) {}

  record StatusUpdate(String status, String message, OffsetDateTime at) {}

  record StatusIncident(UUID id, String title, int severity, String status, OffsetDateTime startedAt, @Nullable OffsetDateTime resolvedAt, List<StatusUpdate> updates) {}

  record StatusBuild(String overall, List<StatusComponent> components, List<StatusIncident> incidents, OffsetDateTime at, String html, String json) {}

  private final PlatformDb db;
  private final ServiceChecks checks;
  private final ObjectStore store;
  private final String prefix;
  private final String publicUrl;
  private final String product;

  StatusPage(PlatformDb db, ServiceChecks checks, ObjectStore store, @Value("${cb.status.prefix:status-page/}") String prefix,
      @Value("${cb.status.public-url:}") String publicUrl, @Value("${cb.status.product-name:Company Brain}") String product) {
    this.db = db;
    this.checks = checks;
    this.store = store;
    this.prefix = prefix.endsWith("/") || prefix.isEmpty() ? prefix : prefix + "/";
    this.publicUrl = publicUrl;
    this.product = product;
  }

  StatusPageState state() {
    var row = db.jdbc().sql("select published_at, ok, detail, json from platform.status_page where id = 1")
        .query((rs, n) -> new Object[] {rs.getObject(1, OffsetDateTime.class), rs.getBoolean(2), rs.getString(3), rs.getString(4)}).single();
    var json = JSON.readTree((String) row[3]);
    return new StatusPageState((OffsetDateTime) row[0], (Boolean) row[1], (String) row[2], publicUrl.isBlank() ? null : publicUrl, store.enabled(),
        json.path("overall").asString("operational"), json.path("incidents").size());
  }

  /** The last page published, for the console's preview. */
  String preview() {
    String html = db.jdbc().sql("select html from platform.status_page where id = 1").query(String.class).single();
    return html.isEmpty() ? build().html() : html;
  }

  /** Builds and publishes now. A storage failure is recorded and tried again on the next round; it never fails the caller. */
  synchronized StatusPageState publish() {
    StatusBuild b = build();
    boolean ok;
    String detail;
    if (!store.enabled()) {
      ok = false;
      detail = "No file storage is set up, so the page is built and kept here but not published.";
    } else {
      try {
        store.put(prefix + "index.html", b.html().getBytes(StandardCharsets.UTF_8), "text/html; charset=utf-8");
        store.put(prefix + "status.json", b.json().getBytes(StandardCharsets.UTF_8), "application/json");
        ok = true;
        detail = "Published to file storage at " + prefix + "index.html and " + prefix + "status.json.";
      } catch (RuntimeException e) {
        ok = false;
        detail = "Publishing failed: " + e.getMessage();
        log.warn("Publishing the status page failed: {}", e.toString());
      }
    }
    db.jdbc().sql("update platform.status_page set published_at = ?, ok = ?, detail = ?, html = ?, json = ? where id = 1")
        .params(b.at(), ok, detail, b.html(), b.json()).update();
    return state();
  }

  /** After an incident changes: published in the background so the console's answer doesn't wait on storage. */
  void publishSoon() {
    Thread.startVirtualThread(() -> {
      try {
        publish();
      } catch (RuntimeException e) {
        log.warn("Publishing the status page failed: {}", e.toString());
      }
    });
  }

  @Scheduled(fixedDelayString = "${cb.status.poll-millis:300000}", initialDelayString = "${cb.status.initial-delay-millis:60000}")
  void tick() {
    try {
      publish();
    } catch (RuntimeException e) {
      log.warn("Publishing the status page failed: {}", e.toString());
    }
  }

  StatusBuild build() {
    var now = OffsetDateTime.now(ZoneOffset.UTC);
    var components = new ArrayList<StatusComponent>();
    for (var c : checks.all()) {
      if ("off".equals(c.state())) continue;
      String name = switch (c.name()) {
        case "Database" -> "Core service";
        case "Redis" -> "Live updates";
        case "File storage" -> "Files";
        case "Virus scanner" -> "File scanning";
        default -> c.name();
      };
      components.add(new StatusComponent(name, "ok".equals(c.state()) ? "operational" : "outage"));
    }
    var incidents = db.jdbc().sql("""
            select id, title, severity, status, started_at, resolved_at from platform.incidents
            where on_status_page and (resolved_at is null or resolved_at > now() - make_interval(days => ?))
            order by resolved_at is not null, started_at desc limit 20""").param(SHOW_RESOLVED_DAYS)
        .query((rs, n) -> new StatusIncident(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3), rs.getString(4), rs.getObject(5, OffsetDateTime.class),
            rs.getObject(6, OffsetDateTime.class), List.of())).list();
    var shown = new ArrayList<StatusIncident>();
    for (var i : incidents) {
      var updates = db.jdbc().sql("select status, message, created_at from platform.incident_updates where incident_id = ? order by created_at desc")
          .param(i.id()).query((rs, n) -> new StatusUpdate(rs.getString(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class))).list();
      shown.add(new StatusIncident(i.id(), i.title(), i.severity(), i.status(), i.startedAt(), i.resolvedAt(), updates));
    }
    int worst = shown.stream().filter(i -> i.resolvedAt() == null).mapToInt(StatusIncident::severity).min().orElse(9);
    boolean down = components.stream().anyMatch(c -> !"operational".equals(c.state()));
    String overall = worst == 1 ? "major_outage" : worst == 2 || down ? "partial_outage" : worst == 3 ? "degraded" : "operational";
    return new StatusBuild(overall, components, shown, now, html(overall, components, shown, now), json(overall, components, shown, now));
  }

  private String json(String overall, List<StatusComponent> components, List<StatusIncident> incidents, OffsetDateTime at) {
    var out = new LinkedHashMap<String, Object>();
    out.put("updatedAt", at.toString());
    out.put("overall", overall);
    out.put("components", components.stream().map(c -> Map.of("name", c.name(), "state", c.state())).toList());
    out.put("incidents", incidents.stream().map(i -> {
      var m = new LinkedHashMap<String, Object>();
      m.put("title", i.title());
      m.put("status", i.status());
      m.put("impact", impact(i.severity()));
      m.put("startedAt", i.startedAt().toString());
      m.put("resolvedAt", i.resolvedAt() == null ? null : i.resolvedAt().toString());
      m.put("updates", i.updates().stream().map(u -> Map.of("status", u.status(), "message", u.message(), "at", u.at().toString())).toList());
      return m;
    }).toList());
    return JSON.writeValueAsString(out);
  }

  private static String impact(int severity) {
    return switch (severity) {
      case 1 -> "major";
      case 2 -> "partial";
      default -> "minor";
    };
  }

  private static String label(String overall) {
    return switch (overall) {
      case "major_outage" -> "Major outage";
      case "partial_outage" -> "Partial outage";
      case "degraded" -> "Some things are slower or not working";
      default -> "All systems operational";
    };
  }

  private static String statusName(String s) {
    return switch (s) {
      case "investigating" -> "Investigating";
      case "identified" -> "Identified";
      case "monitoring" -> "Monitoring";
      case "resolved" -> "Resolved";
      default -> s;
    };
  }

  /** A page with no scripts and no outside requests, so it works from any static host. */
  private String html(String overall, List<StatusComponent> components, List<StatusIncident> incidents, OffsetDateTime at) {
    var h = new StringBuilder(4096);
    String colour = switch (overall) {
      case "major_outage" -> "#b42318";
      case "partial_outage" -> "#c4320a";
      case "degraded" -> "#b54708";
      default -> "#067647";
    };
    h.append("<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">")
        .append("<meta http-equiv=\"refresh\" content=\"120\"><title>").append(esc(product)).append(" status</title><style>")
        .append("body{font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;color:#1d2939;background:#f9fafb}")
        .append("main{max-width:720px;margin:0 auto;padding:32px 20px}h1{font-size:22px;margin:0 0 24px}h2{font-size:17px;margin:32px 0 12px}")
        .append(".banner{color:#fff;border-radius:8px;padding:16px 20px;font-weight:600}ul{list-style:none;padding:0;margin:0}")
        .append(".row{display:flex;justify-content:space-between;background:#fff;border:1px solid #eaecf0;border-top:0;padding:12px 16px}")
        .append(".row:first-child{border-top:1px solid #eaecf0;border-radius:8px 8px 0 0}.row:last-child{border-radius:0 0 8px 8px}")
        .append(".ok{color:#067647}.bad{color:#b42318}.incident{background:#fff;border:1px solid #eaecf0;border-radius:8px;padding:16px;margin-bottom:12px}")
        .append(".incident h3{font-size:16px;margin:0 0 4px}.meta{color:#475467;font-size:14px}.update{margin-top:12px}")
        .append("footer{color:#475467;font-size:13px;margin-top:40px}@media (prefers-color-scheme:dark){body{background:#0c111d;color:#f5f5f6}")
        .append(".row,.incident{background:#161b26;border-color:#333741}.meta,footer{color:#94969c}}</style></head><body><main>")
        .append("<h1>").append(esc(product)).append(" status</h1>")
        .append("<p class=\"banner\" role=\"status\" style=\"background:").append(colour).append("\">").append(esc(label(overall))).append("</p>")
        .append("<h2>Services</h2><ul>");
    for (var c : components) {
      boolean ok = "operational".equals(c.state());
      h.append("<li class=\"row\"><span>").append(esc(c.name())).append("</span><span class=\"").append(ok ? "ok" : "bad").append("\">")
          .append(ok ? "Operational" : "Outage").append("</span></li>");
    }
    h.append("</ul>");
    var active = incidents.stream().filter(i -> i.resolvedAt() == null).toList();
    var past = incidents.stream().filter(i -> i.resolvedAt() != null).toList();
    if (!active.isEmpty()) incidentList(h, "Current incidents", active);
    if (!past.isEmpty()) incidentList(h, "Resolved in the last " + SHOW_RESOLVED_DAYS + " days", past);
    if (incidents.isEmpty()) h.append("<h2>Incidents</h2><p class=\"meta\">No incidents in the last ").append(SHOW_RESOLVED_DAYS).append(" days.</p>");
    h.append("<footer>Updated ").append(WHEN.format(at)).append(". This page refreshes every two minutes.</footer></main></body></html>\n");
    return h.toString();
  }

  private static void incidentList(StringBuilder h, String heading, List<StatusIncident> list) {
    h.append("<h2>").append(esc(heading)).append("</h2>");
    for (var i : list) {
      h.append("<article class=\"incident\"><h3>").append(esc(i.title())).append("</h3><p class=\"meta\">").append(statusName(i.status()))
          .append(" · started ").append(WHEN.format(i.startedAt()));
      if (i.resolvedAt() != null) h.append(" · resolved ").append(WHEN.format(i.resolvedAt()));
      h.append("</p>");
      for (var u : i.updates()) {
        h.append("<div class=\"update\"><strong>").append(statusName(u.status())).append("</strong> <span class=\"meta\">").append(WHEN.format(u.at()))
            .append("</span><br>").append(esc(u.message()).replace("\n", "<br>")).append("</div>");
      }
      h.append("</article>");
    }
  }

  static String esc(String s) {
    var out = new StringBuilder(s.length() + 16);
    for (char c : s.toCharArray()) {
      switch (c) {
        case '<' -> out.append("&lt;");
        case '>' -> out.append("&gt;");
        case '&' -> out.append("&amp;");
        case '"' -> out.append("&quot;");
        case '\'' -> out.append("&#39;");
        default -> out.append(c);
      }
    }
    return out.toString();
  }
}
