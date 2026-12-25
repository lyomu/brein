package com.companybrain.insights;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.integrations.Integrations;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Workspace-wide numbers for people who manage the workspace. Everything is a count or a sum: it
 * never returns a title, a message or a name. Per-project and per-person detail stays behind each
 * project's and each person's own access rules.
 */
@Service
@Transactional(readOnly = true)
public class Insights {
  private static final int DAYS = 14;

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Integrations integrations;

  Insights(JdbcClient jdbc, PermissionService permissions, Integrations integrations) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.integrations = integrations;
  }

  public record Day(LocalDate day, int created, int completed) {}

  public record Series(String name, List<Day> days) {}

  public record Figure(String key, String label, long value, String unit) {}

  public record Section(String key, String title, List<Figure> figures) {}

  public record Overview(List<Section> sections, List<Series> series, LocalDate asOf) {}

  private long one(String sql) {
    return jdbc.sql(sql).query(Long.class).single();
  }

  public Overview overview() {
    var me = CurrentUser.require();
    if (!permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.ORG_MANAGE)) {
      throw ApiException.forbidden("Reports are for people who manage the workspace.");
    }
    var sections = new ArrayList<Section>();
    sections.add(new Section("work", "Work", List.of(
        new Figure("open", "Open tasks", one("select count(*) from tasks where completed_at is null"), "tasks"),
        new Figure("overdue", "Overdue", one("select count(*) from tasks where completed_at is null and due_date < current_date"), "tasks"),
        new Figure("done30", "Completed in 30 days", one("select count(*) from tasks where completed_at > now() - interval '30 days'"), "tasks"),
        new Figure("bugs", "Open bugs", one("select count(*) from tasks where kind = 'bug' and completed_at is null"), "bugs"),
        new Figure("projects", "Active projects", one("select count(*) from projects where status = 'active' and not draft"), "projects"),
        new Figure("sprints", "Sprints running", one("select count(*) from sprints where status = 'active'"), "sprints"))));
    sections.add(new Section("goals", "Goals", List.of(
        new Figure("goals", "Goals in play", one("select count(*) from goals where archived_at is null"), "goals"),
        new Figure("krs", "Key results", one("select count(*) from key_results"), "key results"),
        new Figure("decisions", "Decisions recorded", one("select count(*) from decisions"), "decisions"))));
    sections.add(new Section("people", "People", List.of(
        new Figure("members", "Active members", one("select count(*) from memberships where status = 'active'"), "people"),
        new Figure("onboarding", "Onboarding or offboarding open", one("select count(*) from lifecycle_processes where status = 'open'"), "people"),
        new Figure("leave", "Leave waiting for a decision", one("select count(*) from leave_requests where status = 'pending'"), "requests"))));
    sections.add(new Section("service", "Requests", List.of(
        new Figure("reqOpen", "Open requests", one("select count(*) from requests where status in ('open', 'in_progress', 'waiting')"), "requests"),
        new Figure("reqLate", "Past their answer time", one("select count(*) from requests where status in ('open', 'in_progress') and due_at < now()"), "requests"),
        new Figure("reqDone", "Resolved in 30 days", one("select count(*) from requests where resolved_at > now() - interval '30 days'"), "requests"),
        new Figure("reqHours", "Average hours to resolve (30 days)",
            jdbc.sql("select coalesce(round(avg(extract(epoch from resolved_at - created_at) / 3600)), 0)::bigint from requests where resolved_at > now() - interval '30 days'")
                .query(Long.class).single(), "hours"))));
    sections.add(new Section("finance", "Money", List.of(
        new Figure("budget", "Budgets this year", one("select coalesce(sum(amount_cents), 0) from budgets where year = extract(year from current_date)"), "cents"),
        new Figure("spent", "Approved or paid expenses this year", one("select coalesce(sum(home_amount_cents), 0) from expense_requests where status in ('approved', 'paid') and extract(year from created_at) = extract(year from current_date)"), "cents"),
        new Figure("pending", "Expenses waiting for a decision", one("select coalesce(sum(home_amount_cents), 0) from expense_requests where status = 'pending'"), "cents"),
        new Figure("assets", "Assets in use", one("select count(*) from assets where status = 'in_use'"), "assets"))));
    var counts = integrations.counts();
    sections.add(new Section("connections", "Connections and chat", List.of(
        new Figure("connected", "Connections working", counts.getOrDefault("connected", 0), "connections"),
        new Figure("attention", "Connections needing attention", counts.getOrDefault("attention", 0), "connections"),
        new Figure("messages7", "Chat messages in 7 days", one("select count(*) from chat_messages where deleted_at is null and created_at > now() - interval '7 days'"), "messages"),
        new Figure("channels", "Channels", one("select count(*) from chat_channels where kind = 'channel' and archived_at is null"), "channels"))));

    var series = List.of(
        series("Tasks", "tasks", "created_at", "completed_at"),
        series("Requests", "requests", "created_at", "resolved_at"),
        series("Chat messages", "chat_messages", "created_at", null));
    return new Overview(sections, series, LocalDate.now());
  }

  private Series series(String name, String table, String created, String completed) {
    String filter = table.equals("chat_messages") ? " and deleted_at is null" : "";
    var make = new java.util.HashMap<LocalDate, Integer>();
    jdbc.sql("select (" + created + " at time zone 'UTC')::date, count(*) from " + table + " where " + created + " > now() - interval '" + DAYS + " days'" + filter + " group by 1")
        .query((rs, n) -> {
          make.put(rs.getObject(1, LocalDate.class), rs.getInt(2));
          return 0;
        }).list();
    var done = new java.util.HashMap<LocalDate, Integer>();
    if (completed != null) {
      jdbc.sql("select (" + completed + " at time zone 'UTC')::date, count(*) from " + table + " where " + completed + " > now() - interval '" + DAYS + " days' group by 1")
          .query((rs, n) -> {
            done.put(rs.getObject(1, LocalDate.class), rs.getInt(2));
            return 0;
          }).list();
    }
    var days = new ArrayList<Day>();
    LocalDate today = LocalDate.now(java.time.ZoneOffset.UTC);
    for (int i = DAYS - 1; i >= 0; i--) {
      LocalDate d = today.minusDays(i);
      days.add(new Day(d, make.getOrDefault(d, 0), done.getOrDefault(d, 0)));
    }
    return new Series(name, days);
  }
}
