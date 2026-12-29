package com.companybrain.ai;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Monthly AI limits per person and per agent (AC-2, decision d-12), alongside the workspace budget. Amounts are in
 * millionths of a US dollar per UTC calendar month. A limit stops AI at 100% and warns once at 80%. Calls to a model with
 * no configured price cost nothing here, so they can't count; the admin view says how many there were.
 *
 * <p>The cost of a call is known only when it ends, so the call that crosses a limit completes and the next one stops.
 * While a limit applies, at most {@link #IN_FLIGHT} calls for the same person or agent run at once, so calls started
 * together can't go far past it.
 */
@Service
public class AiLimits {
  private static final Logger log = LoggerFactory.getLogger(AiLimits.class);
  static final int IN_FLIGHT = 2;
  static final int WARN_PERCENT = 80;

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Notifications notifications;
  private final AuditLog audit;
  private final StringRedisTemplate redis;

  AiLimits(JdbcClient jdbc, PermissionService permissions, Notifications notifications, AuditLog audit, StringRedisTemplate redis) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.notifications = notifications;
    this.audit = audit;
    this.redis = redis;
  }

  /**
   * One person's or agent's month.
   *
   * @param limitMicros null when nothing limits them
   * @param source where the limit comes from: default, exception, unlimited (an exception with no limit), none (nothing set) or agent
   */
  public record Allowance(@Nullable Long limitMicros, String source, long usedMicros, @Nullable Long leftMicros, long requests) {}

  public record PersonLimit(UUID membershipId, String name, boolean guest, Allowance allowance) {}

  public record AgentLimit(UUID agentId, String name, String ownerName, Allowance allowance) {}

  /** @param unpricedRequests calls this month to models with no price, which no limit can count */
  public record AiLimitsView(@Nullable Long defaultLimitMicros, List<PersonLimit> people, List<AgentLimit> agents, long unpricedRequests, String resetsOn) {}

  public record FeatureSpend(String feature, long requests, long costMicros) {}

  /** @param managerCanSee true: the person's manager, team lead or department head can see these figures */
  public record MyAiUsage(Allowance allowance, List<FeatureSpend> byFeature, boolean managerCanSee, String resetsOn) {}

  public record TeamMember(UUID membershipId, String name, Allowance allowance, List<FeatureSpend> byFeature) {}

  /** @param people only those who report to the signed-in person, are in a team they lead or a department they head */
  public record TeamAiUsage(List<TeamMember> people, String resetsOn) {}

  static LocalDate monthStart() {
    return LocalDate.now(ZoneOffset.UTC).withDayOfMonth(1);
  }

  static String resetsOn() {
    return monthStart().plusMonths(1).format(DateTimeFormatter.ofPattern("d MMMM", Locale.UK));
  }

  // ---- Reading ------------------------------------------------------------------------------

  private Optional<Long> defaultLimit() {
    return jdbc.sql("select limit_micros from ai_limits where kind = 'default'").query(Long.class).optional();
  }

  /** The exception row for a person: empty when none; present with null amount for "no limit". */
  private Optional<Optional<Long>> exception(UUID membershipId) {
    return jdbc.sql("select limit_micros from ai_limits where kind = 'person' and subject_id = ?").param(membershipId)
        .query((rs, n) -> Optional.ofNullable(rs.getObject(1, Long.class))).optional();
  }

  private long[] usedByPerson(UUID membershipId) {
    return jdbc.sql("select coalesce(sum(cost_micros), 0), count(*) from ai_usage where status = 'ok' and membership_id = ? and created_at >= ?::date")
        .params(membershipId, monthStart().toString()).query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
  }

  private long[] usedByAgent(UUID agentId) {
    return jdbc.sql("select coalesce(sum(cost_micros), 0), count(*) from ai_usage where status = 'ok' and agent_id = ? and created_at >= ?::date")
        .params(agentId, monthStart().toString()).query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
  }

  private Allowance personAllowance(UUID membershipId, @Nullable Long fallback) {
    var ex = exception(membershipId);
    Long limit = ex.isPresent() ? ex.get().orElse(null) : fallback;
    String source = ex.isPresent() ? (ex.get().isPresent() ? "exception" : "unlimited") : (fallback == null ? "none" : "default");
    long[] used = usedByPerson(membershipId);
    return new Allowance(limit, source, used[0], limit == null ? null : Math.max(0, limit - used[0]), used[1]);
  }

  private Allowance agentAllowance(UUID agentId) {
    Long limit = jdbc.sql("select limit_micros from ai_limits where kind = 'agent' and subject_id = ?").param(agentId).query(Long.class).optional().orElse(null);
    long[] used = usedByAgent(agentId);
    return new Allowance(limit, limit == null ? "none" : "agent", used[0], limit == null ? null : Math.max(0, limit - used[0]), used[1]);
  }

  private List<FeatureSpend> byFeature(UUID membershipId) {
    return jdbc.sql("""
            select feature, count(*), coalesce(sum(cost_micros), 0) from ai_usage
            where status = 'ok' and membership_id = ? and created_at >= ?::date group by feature order by 3 desc, 2 desc""")
        .params(membershipId, monthStart().toString()).query((rs, n) -> new FeatureSpend(label(rs.getString(1)), rs.getLong(2), rs.getLong(3))).list();
  }

  /** The switch name for a gateway feature, so a manager sees "Assistant", never what was asked. */
  private static String label(String feature) {
    return AiFeatures.featureOf(feature).map(AiFeatures.Feature::name).orElse("Other");
  }

  // ---- The gateway's checks -----------------------------------------------------------------

  /** Why this call must stop for a personal or agent limit, or empty. */
  @Transactional(readOnly = true)
  Optional<ApiException> refusal(@Nullable UUID membershipId, @Nullable UUID agentId) {
    if (agentId != null) {
      var a = agentAllowance(agentId);
      if (a.limitMicros() != null && a.usedMicros() >= a.limitMicros()) {
        return Optional.of(new ApiException(HttpStatus.FORBIDDEN, "ai_agent_limit_reached",
            "This agent has used its AI limit for the month. It resets on " + resetsOn() + ". Someone who manages AI can raise it."));
      }
    }
    if (membershipId != null) {
      var p = personAllowance(membershipId, defaultLimit().orElse(null));
      if (p.limitMicros() != null && p.usedMicros() >= p.limitMicros()) {
        return Optional.of(new ApiException(HttpStatus.FORBIDDEN, "ai_limit_reached",
            "You've used your AI limit for the month. It resets on " + resetsOn() + ". Someone who manages AI can raise it."));
      }
    }
    return Optional.empty();
  }

  /** True when a limit applies to this person or agent, so calls in flight are counted. */
  @Transactional(readOnly = true)
  boolean limited(@Nullable UUID membershipId, @Nullable UUID agentId) {
    if (agentId != null && jdbc.sql("select count(*) from ai_limits where kind = 'agent' and subject_id = ?").param(agentId).query(Integer.class).single() > 0) {
      return true;
    }
    if (membershipId == null) return false;
    var ex = exception(membershipId);
    return ex.isPresent() ? ex.get().isPresent() : defaultLimit().isPresent();
  }

  /** A hold on one of the few calls a limited person or agent may have running. */
  interface Hold extends AutoCloseable {
    @Override
    void close();
  }

  /** Takes a hold, or refuses when too many calls are already running. Without Redis, calls go ahead (and the spend check still applies). */
  Hold hold(UUID tenantId, @Nullable UUID membershipId, @Nullable UUID agentId) {
    String key = "cb:ai-inflight:" + tenantId + ":" + (agentId != null ? "a:" + agentId : "p:" + membershipId);
    try {
      Long n = redis.opsForValue().increment(key);
      redis.expire(key, Duration.ofMinutes(5));
      if (n != null && n > IN_FLIGHT) {
        redis.opsForValue().decrement(key);
        throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "ai_busy", "Wait for your other AI requests to finish, then try again.");
      }
      return () -> {
        try {
          redis.opsForValue().decrement(key);
        } catch (RuntimeException e) {
          log.warn("Could not release an AI hold: {}", e.toString());
        }
      };
    } catch (ApiException e) {
      throw e;
    } catch (RuntimeException e) {
      log.warn("AI in-flight count unavailable, going ahead: {}", e.toString());
      return () -> { };
    }
  }

  /** After a call: one warning at 80% each month, to the person, and for an agent to its owner. Never throws. */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  void afterCall(@Nullable UUID membershipId, @Nullable UUID agentId) {
    if (membershipId != null) {
      var p = personAllowance(membershipId, defaultLimit().orElse(null));
      if (crossed(p) && firstWarning("person", membershipId)) {
        notifications.notify(List.of(membershipId), NotificationType.AI_LIMIT, "AI limit",
            "You've used " + percent(p) + "% of your AI limit for this month. It resets on " + resetsOn() + ".", "/account/ai-usage", null);
      }
    }
    if (agentId != null) {
      var a = agentAllowance(agentId);
      if (crossed(a) && firstWarning("agent", agentId)) {
        var owner = jdbc.sql("select owner_membership_id, name from agents where id = ?").param(agentId)
            .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional();
        owner.ifPresent(o -> notifications.notify(List.of((UUID) o[0]), NotificationType.AI_LIMIT, "Agent AI limit",
            "Your agent " + o[1] + " has used " + percent(a) + "% of its AI limit for this month.", "/workforce/agents", null));
      }
    }
  }

  private static boolean crossed(Allowance a) {
    return a.limitMicros() != null && a.usedMicros() * 100 >= a.limitMicros() * WARN_PERCENT;
  }

  private static long percent(Allowance a) {
    return a.limitMicros() == null ? 0 : Math.min(100, a.usedMicros() * 100 / a.limitMicros());
  }

  private boolean firstWarning(String kind, UUID subject) {
    return jdbc.sql("insert into ai_limit_warnings (tenant_id, kind, subject_id, month) values (?, ?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), kind, subject, monthStart()).update() > 0;
  }

  // ---- Screens ------------------------------------------------------------------------------

  private UUID requireManage() {
    var me = CurrentUser.require();
    if (!me.isTenantUser() || !permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.AGENTS_MANAGE)) {
      throw ApiException.forbidden("AI limits are for people who manage AI.");
    }
    return me.membershipId();
  }

  @Transactional(readOnly = true)
  public AiLimitsView view() {
    requireManage();
    Long fallback = defaultLimit().orElse(null);
    var people = jdbc.sql("""
            select m.id, u.name, m.kind = 'guest' from memberships m join users u on u.id = m.user_id
            where m.status = 'active' order by u.name""")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3)}).list().stream()
        .map(r -> new PersonLimit((UUID) r[0], (String) r[1], (Boolean) r[2], personAllowance((UUID) r[0], fallback))).toList();
    var agents = jdbc.sql("""
            select a.id, a.name, u.name from agents a join memberships m on m.id = a.owner_membership_id join users u on u.id = m.user_id order by a.name""")
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3)}).list().stream()
        .map(r -> new AgentLimit((UUID) r[0], (String) r[1], (String) r[2], agentAllowance((UUID) r[0]))).toList();
    long unpriced = jdbc.sql("select count(*) from ai_usage where status = 'ok' and cost_micros is null and created_at >= ?::date")
        .param(monthStart().toString()).query(Long.class).single();
    return new AiLimitsView(fallback, people, agents, unpriced, resetsOn());
  }

  @Transactional
  public AiLimitsView setDefault(@Nullable Long micros) {
    UUID by = requireManage();
    if (micros != null && micros <= 0) throw ApiException.badRequest("bad_limit", "A limit must be more than zero.");
    if (micros == null) {
      jdbc.sql("delete from ai_limits where kind = 'default'").update();
    } else {
      jdbc.sql("""
          insert into ai_limits (id, tenant_id, kind, subject_id, limit_micros, updated_by) values (?, ?, 'default', null, ?, ?)
          on conflict (tenant_id) where kind = 'default' do update set limit_micros = excluded.limit_micros, updated_by = excluded.updated_by, updated_at = now()""")
          .params(UUID.randomUUID(), TenantContext.require(), micros, by).update();
    }
    audit.record("ai.limit_default_set", "tenant", TenantContext.require(), limitDetail(micros));
    return view();
  }

  /** mode: "default" removes the exception; "amount" sets one; "none" means no limit for this person. */
  @Transactional
  public AiLimitsView setPerson(UUID membershipId, String mode, @Nullable Long micros) {
    UUID by = requireManage();
    if (jdbc.sql("select count(*) from memberships where id = ?").param(membershipId).query(Integer.class).single() == 0) {
      throw ApiException.notFound("Person not found.");
    }
    switch (mode) {
      case "default" -> jdbc.sql("delete from ai_limits where kind = 'person' and subject_id = ?").param(membershipId).update();
      case "amount", "none" -> {
        if ("amount".equals(mode) && (micros == null || micros <= 0)) throw ApiException.badRequest("bad_limit", "A limit must be more than zero.");
        jdbc.sql("""
            insert into ai_limits (id, tenant_id, kind, subject_id, limit_micros, updated_by) values (?, ?, 'person', ?, ?, ?)
            on conflict (tenant_id, kind, subject_id) where subject_id is not null
            do update set limit_micros = excluded.limit_micros, updated_by = excluded.updated_by, updated_at = now()""")
            .params(UUID.randomUUID(), TenantContext.require(), membershipId, "none".equals(mode) ? null : micros, by).update();
      }
      default -> throw ApiException.badRequest("bad_mode", "Choose default, amount or none.");
    }
    var detail = new HashMap<String, Object>(limitDetail("amount".equals(mode) ? micros : null));
    detail.put("mode", mode);
    audit.record("ai.limit_person_set", "membership", membershipId, detail);
    return view();
  }

  @Transactional
  public AiLimitsView setAgent(UUID agentId, @Nullable Long micros) {
    UUID by = requireManage();
    if (jdbc.sql("select count(*) from agents where id = ?").param(agentId).query(Integer.class).single() == 0) throw ApiException.notFound("Agent not found.");
    if (micros != null && micros <= 0) throw ApiException.badRequest("bad_limit", "A limit must be more than zero.");
    if (micros == null) {
      jdbc.sql("delete from ai_limits where kind = 'agent' and subject_id = ?").param(agentId).update();
    } else {
      jdbc.sql("""
          insert into ai_limits (id, tenant_id, kind, subject_id, limit_micros, updated_by) values (?, ?, 'agent', ?, ?, ?)
          on conflict (tenant_id, kind, subject_id) where subject_id is not null
          do update set limit_micros = excluded.limit_micros, updated_by = excluded.updated_by, updated_at = now()""")
          .params(UUID.randomUUID(), TenantContext.require(), agentId, micros, by).update();
    }
    audit.record("ai.limit_agent_set", "agent", agentId, limitDetail(micros));
    return view();
  }

  private static Map<String, Object> limitDetail(@Nullable Long micros) {
    var m = new LinkedHashMap<String, Object>();
    m.put("limitDollars", micros == null ? "none" : String.format(Locale.ROOT, "%.2f", micros / 1_000_000d));
    return m;
  }

  /** The signed-in person's own month. Guests see theirs too. */
  @Transactional(readOnly = true)
  public MyAiUsage mine() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("AI usage is for workspace members.");
    UUID id = me.membershipId();
    return new MyAiUsage(personAllowance(id, defaultLimit().orElse(null)), byFeature(id), !managersOf(id).isEmpty(), resetsOn());
  }

  /** The people the signed-in person manages in the people records, read-only: amounts and features, never questions or answers. */
  @Transactional(readOnly = true)
  public TeamAiUsage team() {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Team AI usage is for workspace members.");
    Long fallback = defaultLimit().orElse(null);
    var people = jdbc.sql(TEAM + " order by u.name").params(Map.of("x", me.membershipId()))
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).list().stream()
        .map(r -> new TeamMember((UUID) r[0], (String) r[1], personAllowance((UUID) r[0], fallback), byFeature((UUID) r[0]))).toList();
    return new TeamAiUsage(people, resetsOn());
  }

  /**
   * Active people whom :x manages: direct reports, members of teams :x leads, and people in departments :x heads (by
   * their profile or by a team in that department). Never :x themself.
   */
  private static final String TEAM = """
      select m.id, u.name from memberships m join users u on u.id = m.user_id
      left join employee_profiles p on p.membership_id = m.id
      where m.status = 'active' and m.id <> :x and (
        p.manager_membership_id = :x
        or p.team_id in (select id from teams where lead_membership_id = :x)
        or p.department_id in (select id from departments where head_membership_id = :x)
        or exists (select 1 from team_members tm join teams t on t.id = tm.team_id left join departments d on d.id = t.department_id
                   where tm.membership_id = m.id and (t.lead_membership_id = :x or d.head_membership_id = :x)))
      """;

  /** Who manages this person in the records: their manager, team leads and department heads. */
  private List<UUID> managersOf(UUID membershipId) {
    return jdbc.sql("""
        select p.manager_membership_id from employee_profiles p where p.membership_id = :x and p.manager_membership_id is not null
        union select t.lead_membership_id from teams t where t.lead_membership_id is not null and (
          t.id = (select team_id from employee_profiles where membership_id = :x)
          or exists (select 1 from team_members tm where tm.team_id = t.id and tm.membership_id = :x))
        union select d.head_membership_id from departments d where d.head_membership_id is not null and (
          d.id = (select department_id from employee_profiles where membership_id = :x)
          or exists (select 1 from team_members tm join teams t on t.id = tm.team_id where t.department_id = d.id and tm.membership_id = :x))""")
        .params(Map.of("x", membershipId)).query(UUID.class).list().stream().filter(u -> !u.equals(membershipId)).toList();
  }
}
