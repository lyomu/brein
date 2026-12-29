package com.companybrain.ai;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who may use which AI, checked by the gateway before every call (AC-1, AC-3): the person's AI ability, the guest
 * switch, and the administrator's switch for the feature. A feature that waits on decision d-06 is off on the server,
 * and an administrator's switch can't turn it on.
 */
@Service
public class AiFeatures {
  /**
   * One switchable feature.
   *
   * @param prefixes the gateway feature names it covers: an exact name, or a prefix ending in "."
   * @param ability the AI ability a member needs for it
   * @param members true when guests never get it, whatever the guest switch says
   */
  record Feature(String key, String name, String reads, String whenOff, List<String> prefixes, String ability, boolean members) {
    boolean covers(String feature) {
      for (String p : prefixes) if (p.endsWith(".") ? feature.startsWith(p) : feature.equals(p)) return true;
      return false;
    }
  }

  static final List<Feature> ALL = List.of(
      new Feature("assistant", "Assistant", "Wiki pages, people, company memory, projects, tasks and meeting transcripts. Not chat or mail.",
          "The assistant is hidden. Old conversations stay readable.", List.of("assistant", "evaluation"), Permissions.AI_USE, false),
      new Feature("actions", "AI actions", "What you ask for, and what it looks up that you can open: projects, tasks, people, channels and calendars. Email only while email summaries and drafts are on.",
          "The assistant only answers questions. Proposals already made can still be approved or rejected.", List.of("actions"), Permissions.AI_USE, false),
      new Feature("writing", "Writing help in Knowledge", "The page or the text you selected.", "The AI menu disappears from the editor.",
          List.of("wiki."), Permissions.AI_USE, false),
      new Feature("project_drafts", "Project summaries and drafts", "The project's details and tasks.", "The buttons disappear. Existing text stays.",
          List.of("work.summary", "work.status", "work.standup", "work.plan"), Permissions.AI_USE, false),
      new Feature("focus", "Focus time ordering", "Your own open tasks.", "Focus time still works, ordered by due date and priority.",
          List.of("work.focus_plan"), Permissions.AI_USE, false),
      new Feature("project_create", "Create a project with AI", "Only what you type in the conversation.", "The normal new-project form is used.",
          List.of("work.project_agent"), Permissions.AI_USE, false),
      new Feature("studio", "Studio", "Your request, any text you paste, and company knowledge only if you ask for it.", "No new drafts. Saved drafts stay.",
          List.of("studio."), Permissions.AI_STUDIO, true),
      new Feature("app_builder", "App builder", "Only your description of the app.", "Apps are built by hand. Existing apps keep working.",
          List.of("apps."), Permissions.AI_STUDIO, true),
      new Feature("briefings", "Briefings", "Figures and facts gathered from screens you can already open.",
          "A briefing shows the facts without the written summary.", List.of("briefing"), Permissions.AI_USE, false),
      new Feature("meetings", "Meeting summaries", "The transcript, once every attendee has agreed.", "No summary is written.",
          List.of("meetings."), Permissions.AI_USE, false),
      new Feature("mail", "Email summaries and drafts", "The one conversation you have open.", "The buttons disappear from mail.",
          List.of("mail."), Permissions.AI_USE, true),
      new Feature("request_replies", "Replies to requests", "The form's answers and public replies. Never internal notes.",
          "The draft button disappears.", List.of("operations."), Permissions.AI_USE, true),
      new Feature("people_finder", "People finder", "Names, job titles, teams, skills and bios from the directory, and names of projects you can open.",
          "The directory's normal search is used.", List.of("people."), Permissions.AI_USE, true),
      new Feature("agents", "Agents and ready-made skills", "Whatever each agent's or skill's tools allow.",
          "Runs are refused, and scheduled runs are recorded as stopped with the reason.", List.of("agent", "orchestrator."), Permissions.AGENTS_RUN, true));

  /**
   * @param on what this workspace gets now: the server allows it and the administrator's switch is on
   * @param serverOff off on the server until decision d-06; the switch can't turn it on
   */
  public record FeatureView(String key, String name, String reads, String whenOff, boolean switchedOn, boolean serverOff, boolean on) {}

  /** @param canEdit whether the signed-in person manages AI and may change these */
  public record AiFeaturesView(boolean guestsMayUseAi, List<FeatureView> features, boolean canEdit) {}

  /** @param guestsMayUseAi null keeps it; @param features key to on or off; keys left out keep their value */
  public record AiFeaturesUpdate(@Nullable Boolean guestsMayUseAi, @Nullable Map<String, Boolean> features) {}

  /** What the signed-in person may use, for the screens to show or hide AI. The server checks again on every call. */
  public record MyAi(boolean useAi, boolean studio, boolean runAgents, boolean createAgents, boolean connectTools, boolean manage, List<String> features) {}

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Set<String> serverOff;

  AiFeatures(JdbcClient jdbc, PermissionService permissions, AuditLog audit,
      @Value("${cb.work.project-agent-enabled:false}") boolean projectAgent, @Value("${cb.mail.ai-enabled:false}") boolean mail,
      @Value("${cb.operations.ai-enabled:false}") boolean requests, @Value("${cb.people.finder-enabled:false}") boolean finder) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    var off = new java.util.HashSet<String>();
    if (!projectAgent) off.add("project_create");
    if (!mail) off.add("mail");
    if (!requests) off.add("request_replies");
    if (!finder) off.add("people_finder");
    this.serverOff = Set.copyOf(off);
  }

  static Optional<Feature> featureOf(String feature) {
    return ALL.stream().filter(f -> f.covers(feature)).findFirst();
  }

  private Map<String, Boolean> switches() {
    var out = new HashMap<String, Boolean>();
    jdbc.sql("select feature, enabled from ai_feature_settings").query((rs, n) -> out.put(rs.getString(1), rs.getBoolean(2))).list();
    return out;
  }

  private boolean guestsAi() {
    return jdbc.sql("select guests_ai from tenant_settings where tenant_id = ?").param(TenantContext.require()).query(Boolean.class).optional().orElse(true);
  }

  private boolean on(Feature f, Map<String, Boolean> switches) {
    return !serverOff.contains(f.key()) && switches.getOrDefault(f.key(), true);
  }

  /** Why the gateway must refuse this call, or empty. Order: ability (or the guest switch), then the feature's switch. */
  @Transactional(readOnly = true)
  public Optional<ApiException> refusal(@Nullable UUID membershipId, String feature) {
    var f = featureOf(feature);
    if (membershipId != null) {
      String kind = jdbc.sql("select kind from memberships where id = ?").param(membershipId).query(String.class).optional().orElse("member");
      if ("guest".equals(kind)) {
        if (!guestsAi()) return Optional.of(new ApiException(HttpStatus.FORBIDDEN, "ai_guests_off", "AI is switched off for guests in this workspace."));
        if (f.isPresent() && f.get().members()) return Optional.of(ApiException.forbidden("This AI feature is for workspace members."));
      } else {
        String ability = f.map(Feature::ability).orElse(Permissions.AI_USE);
        if (!permissions.tenantPermissions(Principal.membership(membershipId)).contains(ability)) {
          return Optional.of(new ApiException(HttpStatus.FORBIDDEN, "ai_not_allowed",
              "Your role doesn't include " + abilityName(ability) + ". Ask someone who manages roles."));
        }
      }
    }
    if (f.isPresent() && !on(f.get(), switches())) {
      return Optional.of(new ApiException(HttpStatus.FORBIDDEN, "ai_feature_off", f.get().name() + " is switched off in this workspace."));
    }
    return Optional.empty();
  }

  static String abilityName(String ability) {
    return switch (ability) {
      case Permissions.AI_STUDIO -> "Studio and AI Apps";
      case Permissions.AGENTS_RUN -> "running agents";
      default -> "AI";
    };
  }

  @Transactional(readOnly = true)
  public AiFeaturesView view() {
    var me = CurrentUser.require();
    boolean canEdit = permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.AGENTS_MANAGE);
    if (!canEdit) throw ApiException.forbidden("AI features are for people who manage AI.");
    var switches = switches();
    var list = ALL.stream().map(f -> new FeatureView(f.key(), f.name(), f.reads(), f.whenOff(), switches.getOrDefault(f.key(), true),
        serverOff.contains(f.key()), on(f, switches))).toList();
    return new AiFeaturesView(guestsAi(), list, true);
  }

  @Transactional
  public AiFeaturesView update(AiFeaturesUpdate in) {
    var me = CurrentUser.require();
    if (!permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.AGENTS_MANAGE)) {
      throw ApiException.forbidden("AI features are for people who manage AI.");
    }
    var changes = new HashMap<String, Object>();
    if (in.guestsMayUseAi() != null && in.guestsMayUseAi() != guestsAi()) {
      jdbc.sql("insert into tenant_settings (tenant_id, guests_ai) values (?, ?) on conflict (tenant_id) do update set guests_ai = excluded.guests_ai")
          .params(TenantContext.require(), in.guestsMayUseAi()).update();
      changes.put("guests", in.guestsMayUseAi());
    }
    if (in.features() != null) {
      var current = switches();
      for (var e : in.features().entrySet()) {
        if (ALL.stream().noneMatch(f -> f.key().equals(e.getKey()))) throw ApiException.badRequest("unknown_feature", "Unknown AI feature: " + e.getKey());
        if (e.getValue() == null || e.getValue().equals(current.getOrDefault(e.getKey(), true))) continue;
        jdbc.sql("""
            insert into ai_feature_settings (tenant_id, feature, enabled, updated_by) values (?, ?, ?, ?)
            on conflict (tenant_id, feature) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now()""")
            .params(TenantContext.require(), e.getKey(), e.getValue(), me.membershipId()).update();
        changes.put(e.getKey(), e.getValue());
      }
    }
    if (!changes.isEmpty()) audit.record("ai.features_changed", "tenant", TenantContext.require(), changes);
    return view();
  }

  /** The signed-in person's AI, for the screens. */
  @Transactional(readOnly = true)
  public MyAi mine() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) return new MyAi(false, false, false, false, false, false, List.of());
    var switches = switches();
    String kind = jdbc.sql("select kind from memberships where id = ?").param(me.membershipId()).query(String.class).optional().orElse("member");
    boolean guest = "guest".equals(kind);
    Set<String> held = guest ? Set.of() : permissions.tenantPermissions(Principal.membership(me.membershipId()));
    boolean guestOk = guest && guestsAi();
    var features = ALL.stream().filter(f -> on(f, switches))
        .filter(f -> guest ? guestOk && !f.members() : held.contains(f.ability())).map(Feature::key).toList();
    return new MyAi(guest ? guestOk : held.contains(Permissions.AI_USE), !guest && held.contains(Permissions.AI_STUDIO),
        !guest && held.contains(Permissions.AGENTS_RUN), !guest && held.contains(Permissions.AGENTS_CREATE), !guest && held.contains(Permissions.AI_TOOLS),
        !guest && held.contains(Permissions.AGENTS_MANAGE), features);
  }
}
