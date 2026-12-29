package com.companybrain.agents;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.orchestrator.AiTool;
import com.companybrain.orchestrator.Registry;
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
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Agent definitions: who an agent is, who owns it, what it may use and how much. Managers make and
 * change agents; members see the ones shared with the whole workspace and their own. An agent never
 * gets permissions of its own beyond its tool list: when it runs it acts for a person.
 */
@Service
@Transactional
public class Agents {
  static final JsonMapper JSON = JsonMapper.builder().build();
  private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};

  /** An agent as the screens see it. */
  public record AgentView(UUID id, String name, String role, String purpose, String instructions, List<String> tools,
      @Schema(allowableValues = {"1", "2"}) int actionLevel, boolean shared, @Nullable Integer scheduleHours, int dailyRunLimit, int maxSteps,
      List<UUID> delegates, @Schema(allowableValues = {"active", "paused"}) String status, UUID ownerId, String ownerName, int runsToday,
      OffsetDateTime createdAt) {}

  /** What a manager sets. Missing fields keep their value when changing. */
  public record AgentSettings(@Nullable String name, @Nullable String role, @Nullable String purpose, @Nullable String instructions,
      @Nullable List<String> tools, @Nullable Integer actionLevel, @Nullable Boolean shared, @Nullable Integer scheduleHours,
      @Nullable Boolean clearSchedule, @Nullable Integer dailyRunLimit, @Nullable Integer maxSteps, @Nullable List<UUID> delegates,
      @Nullable String status, @Nullable UUID ownerId) {}

  /** How an agent has done, from its run history. */
  public record AgentStats(UUID agentId, int runs, int succeeded, int invalid, int failed, int stopped, double averageModelCalls, int proposals,
      int approved, int rejected, int pending) {}

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Registry registry;

  Agents(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Registry registry) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.registry = registry;
  }

  boolean isManager() {
    return permissions.tenantPermissions(Principal.membership(CurrentUser.require().membershipId())).contains(Permissions.AGENTS_MANAGE);
  }

  /** Holds "Run agents" (AC-1). */
  boolean mayRun() {
    return permissions.tenantPermissions(Principal.membership(CurrentUser.require().membershipId())).contains(Permissions.AGENTS_RUN);
  }

  private static final String SELECT = """
       select a.id, a.name, a.role, a.purpose, a.instructions, a.tools::text, a.action_level, a.shared, a.schedule_hours, a.daily_run_limit,
              a.max_steps, a.delegates::text, a.status, a.owner_membership_id, u.name, a.created_at,
              (select count(*) from agent_runs r where r.agent_id = a.id and r.created_at >= date_trunc('day', now())) as runs_today
       from agents a join memberships m on m.id = a.owner_membership_id join users u on u.id = m.user_id
      """;

  private AgentView map(java.sql.ResultSet rs) throws java.sql.SQLException {
    List<UUID> delegates = new ArrayList<>();
    for (String d : JSON.readValue(rs.getString(12), STRINGS)) delegates.add(UUID.fromString(d));
    return new AgentView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
        JSON.readValue(rs.getString(6), STRINGS), rs.getInt(7), rs.getBoolean(8), (Integer) rs.getObject(9), rs.getInt(10), rs.getInt(11),
        delegates, rs.getString(13), rs.getObject(14, UUID.class), rs.getString(15), rs.getInt(17), rs.getObject(16, OffsetDateTime.class));
  }

  /** Agents the signed-in person may see: their own, ones shared with everyone, or all of them for managers. */
  @Transactional(readOnly = true)
  public List<AgentView> list() {
    var me = CurrentUser.require();
    requireMember();
    boolean manager = isManager();
    return jdbc.sql(SELECT + " where (? or a.shared or a.owner_membership_id = ?) order by a.name").params(manager, me.membershipId())
        .query((rs, n) -> map(rs)).list();
  }

  /** The agent, if the signed-in person may see it. */
  @Transactional(readOnly = true)
  public Optional<AgentView> find(UUID id) {
    var me = CurrentUser.require();
    requireMember();
    return load(id).filter(a -> a.shared() || a.ownerId().equals(me.membershipId()) || isManager());
  }

  @Transactional(readOnly = true)
  public AgentView get(UUID id) {
    return find(id).orElseThrow(() -> ApiException.notFound("There is no such agent, or it isn't shared with you."));
  }

  /** Loads without a visibility check, for the runner, which checks who may run it itself. */
  @Transactional(readOnly = true)
  public Optional<AgentView> load(UUID id) {
    return jdbc.sql(SELECT + " where a.id = ?").param(id).query((rs, n) -> map(rs)).optional();
  }

  /** Holds "Create agents" (AC-1): may make agents for themself and change or delete their own, but not share them with everyone. */
  boolean isCreator() {
    return permissions.tenantPermissions(Principal.membership(CurrentUser.require().membershipId())).contains(Permissions.AGENTS_CREATE);
  }

  /** A manager may change any agent; someone who can create agents only their own, keeping its owner and sharing. */
  private void requireMayChange(AgentView current, AgentSettings in) {
    if (isManager()) return;
    boolean own = current.ownerId().equals(CurrentUser.require().membershipId());
    if (!own || !isCreator()) throw ApiException.forbidden("Only people who manage agents can do that.");
    if ((in.ownerId() != null && !in.ownerId().equals(current.ownerId())) || (in.shared() != null && in.shared() != current.shared())) {
      throw ApiException.forbidden("Only people who manage agents can share an agent or give it to someone else.");
    }
  }

  public AgentView create(AgentSettings in) {
    var me = CurrentUser.require();
    if (!isManager()) {
      if (!isCreator()) throw ApiException.forbidden("Your role doesn't include creating agents.");
      if ((in.ownerId() != null && !in.ownerId().equals(me.membershipId())) || Boolean.TRUE.equals(in.shared())) {
        throw ApiException.forbidden("Only people who manage agents can share an agent or make one for someone else.");
      }
    }
    UUID owner = in.ownerId() == null ? me.membershipId() : in.ownerId();
    String name = clean(in.name(), 80, "bad_name", "Give the agent a name.", true);
    var tools = checkTools(in.tools() == null ? List.of() : in.tools(), in.actionLevel() == null ? 1 : in.actionLevel());
    int level = in.actionLevel() == null ? 1 : in.actionLevel();
    UUID id = UUID.randomUUID();
    requireActiveMember(owner);
    try {
      jdbc.sql("""
           insert into agents (id, tenant_id, owner_membership_id, name, role, purpose, instructions, tools, action_level, shared, schedule_hours,
                               daily_run_limit, max_steps, delegates)
           values (?, ?, ?, ?, ?, ?, ?, cast(? as jsonb), ?, ?, ?, ?, ?, '[]'::jsonb)""")
          .params(id, TenantContext.require(), owner, name, clean(in.role(), 120, "bad_role", "", false), clean(in.purpose(), 500, "bad_purpose", "", false),
              in.instructions() == null || in.instructions().isBlank() ? "You are a careful assistant." : limit(in.instructions(), 4000),
              JSON.writeValueAsString(tools), level, Boolean.TRUE.equals(in.shared()), checkSchedule(in.scheduleHours()),
              in.dailyRunLimit() == null ? 20 : in.dailyRunLimit(), in.maxSteps() == null ? 4 : in.maxSteps())
          .update();
    } catch (org.springframework.dao.DataIntegrityViolationException e) {
      throw ApiException.badRequest("bad_settings", "Those limits are outside what's allowed.");
    }
    if (in.delegates() != null && !in.delegates().isEmpty()) setDelegates(id, owner, in.delegates());
    audit.record("agent.created", "agent", id, Map.of("name", name));
    return get(id);
  }

  public AgentView update(UUID id, AgentSettings in) {
    var current = find(id).orElseThrow(() -> ApiException.notFound("There is no such agent."));
    requireMayChange(current, in);
    int level = in.actionLevel() == null ? current.actionLevel() : in.actionLevel();
    var tools = checkTools(in.tools() == null ? current.tools() : in.tools(), level);
    UUID owner = in.ownerId() == null ? current.ownerId() : in.ownerId();
    if (!owner.equals(current.ownerId())) requireActiveMember(owner);
    String status = in.status() == null ? current.status() : in.status();
    if (!status.equals("active") && !status.equals("paused")) throw ApiException.badRequest("bad_status", "An agent is active or paused.");
    Integer schedule = Boolean.TRUE.equals(in.clearSchedule()) ? null : in.scheduleHours() != null ? checkSchedule(in.scheduleHours()) : current.scheduleHours();
    try {
      jdbc.sql("""
           update agents set name = ?, role = ?, purpose = ?, instructions = ?, tools = cast(? as jsonb), action_level = ?, shared = ?, schedule_hours = ?,
                  daily_run_limit = ?, max_steps = ?, status = ?, owner_membership_id = ?, updated_at = now() where id = ?""")
          .params(in.name() == null ? current.name() : clean(in.name(), 80, "bad_name", "Give the agent a name.", true),
              in.role() == null ? current.role() : clean(in.role(), 120, "bad_role", "", false),
              in.purpose() == null ? current.purpose() : clean(in.purpose(), 500, "bad_purpose", "", false),
              in.instructions() == null || in.instructions().isBlank() ? current.instructions() : limit(in.instructions(), 4000),
              JSON.writeValueAsString(tools), level, in.shared() == null ? current.shared() : in.shared(), schedule,
              in.dailyRunLimit() == null ? current.dailyRunLimit() : in.dailyRunLimit(), in.maxSteps() == null ? current.maxSteps() : in.maxSteps(),
              status, owner, id)
          .update();
    } catch (org.springframework.dao.DataIntegrityViolationException e) {
      throw ApiException.badRequest("bad_settings", "Those limits are outside what's allowed.");
    }
    if (in.delegates() != null) setDelegates(id, owner, in.delegates());
    audit.record("agent.updated", "agent", id, Map.of("status", status, "level", level));
    return get(id);
  }

  public void delete(UUID id) {
    var current = find(id).orElseThrow(() -> ApiException.notFound("There is no such agent."));
    requireMayChange(current, new AgentSettings(null, null, null, null, null, null, null, null, null, null, null, null, null, null));
    // Other agents that could hand work to it forget it, including ones the deleter can't see.
    for (var other : jdbc.sql(SELECT + " where a.delegates @> cast(? as jsonb)").param(JSON.writeValueAsString(List.of(id.toString())))
        .query((rs, n) -> map(rs)).list()) {
      if (other.delegates().contains(id)) {
        var kept = other.delegates().stream().filter(d -> !d.equals(id)).map(UUID::toString).toList();
        jdbc.sql("update agents set delegates = cast(? as jsonb) where id = ?").params(JSON.writeValueAsString(kept), other.id()).update();
      }
    }
    jdbc.sql("delete from agents where id = ?").param(id).update();
    audit.record("agent.deleted", "agent", id, Map.of("name", current.name()));
  }

  @Transactional(readOnly = true)
  public AgentStats stats(UUID id) {
    var agent = get(id);
    var me = CurrentUser.require();
    if (!agent.ownerId().equals(me.membershipId()) && !isManager()) throw ApiException.forbidden("Only the owner and managers see how an agent is doing.");
    var s = jdbc.sql("""
            select count(*), count(*) filter (where status = 'ok'), count(*) filter (where status = 'invalid'), count(*) filter (where status = 'failed'),
                   count(*) filter (where status = 'stopped'), coalesce(avg(model_calls) filter (where model_calls > 0), 0), coalesce(sum(proposals), 0)
            from agent_runs where agent_id = ?""").param(id)
        .query((rs, n) -> new Object[] {rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getInt(5), rs.getDouble(6), rs.getInt(7)}).single();
    var a = jdbc.sql("""
            select count(*) filter (where status = 'approved'), count(*) filter (where status = 'rejected'), count(*) filter (where status = 'pending')
            from agent_approvals where agent_id = ?""").param(id).query((rs, n) -> new int[] {rs.getInt(1), rs.getInt(2), rs.getInt(3)}).single();
    return new AgentStats(id, (int) s[0], (int) s[1], (int) s[2], (int) s[3], (int) s[4], Math.round((double) s[5] * 10) / 10.0, (int) s[6], a[0], a[1], a[2]);
  }

  // ---- Checks ------------------------------------------------------------------------------

  /** Whether the signed-in person is a full member (guests aren't), without failing. */
  boolean isMember() {
    return permissions.tenantPermissions(Principal.membership(CurrentUser.require().membershipId())).contains(Permissions.MEMBERS_VIEW);
  }

  private void requireMember() {
    if (!permissions.tenantPermissions(Principal.membership(CurrentUser.require().membershipId())).contains(Permissions.MEMBERS_VIEW)) {
      throw ApiException.forbidden("Agents are for workspace members.");
    }
  }

  private void requireManager() {
    if (!isManager()) throw ApiException.forbidden("Only people who manage agents can do that.");
  }

  private void requireActiveMember(UUID membershipId) {
    boolean ok = jdbc.sql("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'").param(membershipId)
        .query(Integer.class).single() > 0;
    if (!ok) throw ApiException.badRequest("bad_owner", "An agent's owner must be an active member.");
  }

  private List<String> checkTools(List<String> names, int level) {
    var out = new LinkedHashSet<String>();
    for (String n : names) {
      AiTool t = registry.tool(n).orElseThrow(() -> ApiException.badRequest("unknown_tool", "There is no tool called " + n + "."));
      if (t.kind() == AiTool.Kind.CHANGE && level < 2) {
        throw ApiException.badRequest("level_too_low", n + " proposes changes, so the agent needs action level 2.");
      }
      out.add(n);
    }
    return List.copyOf(out);
  }

  private void setDelegates(UUID id, UUID owner, List<UUID> delegates) {
    var kept = new LinkedHashSet<UUID>();
    for (UUID d : delegates) {
      if (d.equals(id)) throw ApiException.badRequest("bad_delegate", "An agent can't hand work to itself.");
      var other = load(d).orElseThrow(() -> ApiException.badRequest("bad_delegate", "One of those agents doesn't exist."));
      if (!other.shared() && !other.ownerId().equals(owner)) {
        throw ApiException.badRequest("bad_delegate", other.name() + " isn't shared, and isn't owned by the same person, so it can't be given work.");
      }
      kept.add(d);
    }
    if (kept.size() > 5) throw ApiException.badRequest("too_many_delegates", "An agent can hand work to at most five others.");
    jdbc.sql("update agents set delegates = cast(? as jsonb) where id = ?").params(JSON.writeValueAsString(kept.stream().map(UUID::toString).toList()), id).update();
  }

  private static Integer checkSchedule(@Nullable Integer hours) {
    if (hours == null) return null;
    if (hours < 1 || hours > 720) throw ApiException.badRequest("bad_schedule", "Run every 1 to 720 hours.");
    return hours;
  }

  private static String clean(@Nullable String text, int max, String code, String message, boolean required) {
    String s = text == null ? "" : text.strip();
    if (required && s.isEmpty()) throw ApiException.badRequest(code, message);
    return limit(s, max);
  }

  private static String limit(String text, int max) {
    String s = text.strip();
    if (s.length() > max) throw ApiException.badRequest("too_long", "Keep that under " + max + " characters.");
    return s;
  }
}
