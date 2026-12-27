package com.companybrain.identity;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Workspace setup (ADR 0033 update): the steps an owner goes through after sign-up, and how far along they are.
 * A step is done when the configuration it asks for exists, however it got there, so the count stays true when
 * settings are changed elsewhere. People may skip a step, which counts it as dealt with, and may put the reminder
 * banner away for a week or for good. Only people who manage the organisation see any of this.
 */
@Service
@Transactional
public class WorkspaceSetup {
  /** How long "Remind me later" hides the banner. */
  static final int SNOOZE_DAYS = 7;

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;

  WorkspaceSetup(JdbcClient jdbc, PermissionService permissions, AuditLog audit) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
  }

  /** One step: what it is, where it's done, and whether it's done or skipped. */
  public record SetupStep(
      @Schema(allowableValues = {"basics", "currency", "security", "organisation", "people", "integrations", "numbering", "work", "ai"}) String key,
      String title, String description, String href, boolean done, boolean skipped, boolean optional) {}

  /**
   * Progress for the banner and the setup page. {@code percent} counts done and skipped steps; {@code showBanner}
   * is false once everything is dealt with, while the banner is put away, or when the owner asked not to be reminded.
   */
  public record SetupProgress(List<SetupStep> steps, int dealtWith, int total, int percent, boolean showBanner,
      @Nullable OffsetDateTime dismissedUntil, boolean neverRemind) {}

  private record Def(String key, String title, String description, String href, boolean optional, String doneWhen) {}

  /** The steps in order. Each {@code doneWhen} is a query returning true once the step's configuration exists. */
  private static final List<Def> STEPS = List.of(
      new Def("basics", "Workspace basics", "Name, logo, time zone and the working week.", "/admin/settings", false,
          "select exists (select 1 from tenant_settings)"),
      new Def("currency", "Currency", "The currency budgets, prices and the ledger are kept in.", "/admin/settings#currency", false,
          "select exists (select 1 from finance_settings)"),
      new Def("security", "Security", "Turn on two-step sign-in for yourself, and choose the workspace's sign-in rules.", "/account/security", false,
          "select u.mfa_enabled from memberships m join users u on u.id = m.user_id where m.id = :me"),
      new Def("organisation", "Organisation", "Departments, teams and office locations.", "/people/teams", false,
          "select exists (select 1 from departments) or exists (select 1 from teams) or exists (select 1 from locations)"),
      new Def("people", "Invite people", "Bring in your colleagues, with the roles they need.", "/admin/members", false,
          "select exists (select 1 from invitations) or (select count(*) from memberships) > 1"),
      new Def("integrations", "Integrations", "Connect mail, calendars, chat and the other tools you use.", "/admin/integrations", true,
          "select exists (select 1 from integrations where status = 'connected')"),
      new Def("numbering", "Document numbering", "How invoices, orders, quotes and other documents are numbered.", "/admin/settings#numbering", true,
          "select exists (select 1 from document_formats)"),
      new Def("work", "First project", "Start a project, or begin from a template.", "/work/projects", false,
          "select exists (select 1 from projects)"),
      new Def("ai", "Company AI", "Choose the AI providers and a monthly budget, and write a first wiki page for it to learn from.", "/admin/ai-usage", true,
          "select (exists (select 1 from ai_policy) or exists (select 1 from ai_budgets)) and exists (select 1 from wiki_pages)"));

  private UUID manager() {
    var user = CurrentUser.require();
    if (!user.isTenantUser() || !permissions.tenantPermissions(Principal.membership(user.membershipId())).contains(Permissions.ORG_MANAGE)) {
      throw ApiException.forbidden("Only owners and admins set up the workspace.");
    }
    return user.membershipId();
  }

  private record Choices(List<String> skipped, @Nullable OffsetDateTime dismissedUntil, boolean neverRemind) {}

  private Choices choices() {
    return jdbc.sql("select skipped, dismissed_until, never_remind from tenant_setup").query((rs, n) -> {
      var skipped = new ArrayList<String>();
      for (Object o : (Object[]) rs.getArray(1).getArray()) skipped.add(String.valueOf(o));
      return new Choices(skipped, rs.getObject(2, OffsetDateTime.class), rs.getBoolean(3));
    }).optional().orElse(new Choices(List.of(), null, false));
  }

  @Transactional(readOnly = true)
  public SetupProgress progress() {
    UUID me = manager();
    var c = choices();
    var steps = new ArrayList<SetupStep>();
    int dealt = 0;
    for (var d : STEPS) {
      boolean done = Boolean.TRUE.equals(jdbc.sql(d.doneWhen()).params(Map.of("me", me)).query(Boolean.class).optional().orElse(false));
      boolean skipped = !done && c.skipped().contains(d.key());
      if (done || skipped) dealt++;
      steps.add(new SetupStep(d.key(), d.title(), d.description(), d.href(), done, skipped, d.optional()));
    }
    int total = steps.size();
    int percent = total == 0 ? 100 : Math.round(dealt * 100f / total);
    boolean snoozed = c.dismissedUntil() != null && c.dismissedUntil().isAfter(OffsetDateTime.now());
    return new SetupProgress(steps, dealt, total, percent, dealt < total && !snoozed && !c.neverRemind(), c.dismissedUntil(), c.neverRemind());
  }

  private static Def def(String key) {
    return STEPS.stream().filter(d -> d.key().equals(key)).findFirst().orElseThrow(() -> ApiException.notFound("There's no setup step called " + key + "."));
  }

  /** Marks a step as skipped, or takes the skip back. */
  public SetupProgress skip(String key, boolean skip) {
    UUID me = manager();
    def(key);
    var skipped = new LinkedHashSet<>(choices().skipped());
    if (skip) skipped.add(key);
    else skipped.remove(key);
    jdbc.sql("""
        insert into tenant_setup (tenant_id, skipped, updated_by) values (?, ?, ?)
        on conflict (tenant_id) do update set skipped = excluded.skipped, updated_by = excluded.updated_by, updated_at = now()""")
        .params(TenantContext.require(), skipped.toArray(String[]::new), me).update();
    audit.record(skip ? "setup.step_skipped" : "setup.step_unskipped", "tenant_setup", key, Map.of());
    return progress();
  }

  /** Puts the banner away for a week, or for good. */
  public SetupProgress dismiss(boolean forGood) {
    UUID me = manager();
    jdbc.sql("""
        insert into tenant_setup (tenant_id, dismissed_until, never_remind, updated_by) values (?, now() + make_interval(days => ?), ?, ?)
        on conflict (tenant_id) do update set dismissed_until = excluded.dismissed_until,
          never_remind = tenant_setup.never_remind or excluded.never_remind, updated_by = excluded.updated_by, updated_at = now()""")
        .params(TenantContext.require(), SNOOZE_DAYS, forGood, me).update();
    audit.record("setup.reminder_dismissed", "tenant_setup", forGood ? "for_good" : "week", Map.of());
    return progress();
  }

  /** Turns the reminder back on. */
  public SetupProgress remindAgain() {
    UUID me = manager();
    jdbc.sql("""
        insert into tenant_setup (tenant_id, updated_by) values (?, ?)
        on conflict (tenant_id) do update set dismissed_until = null, never_remind = false, updated_by = excluded.updated_by, updated_at = now()""")
        .params(TenantContext.require(), me).update();
    return progress();
  }
}
