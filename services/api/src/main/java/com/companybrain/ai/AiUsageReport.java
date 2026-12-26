package com.companybrain.ai;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Who and what the AI spend went to, for people who manage AI. Costs are estimates from configured prices. */
@Service
@Transactional(readOnly = true)
public class AiUsageReport {
  private final JdbcClient jdbc;
  private final PermissionService permissions;

  AiUsageReport(JdbcClient jdbc, PermissionService permissions) {
    this.jdbc = jdbc;
    this.permissions = permissions;
  }

  public record Total(long requests, long errors, long blocked, long inputTokens, long outputTokens, long costMicros, long unpricedRequests) {}

  public record Slice(String label, long requests, long tokens, long costMicros) {}

  public record UsageDay(LocalDate day, long requests, long costMicros) {}

  public record AiUsageSummary(int days, Total total, List<Slice> byFeature, List<Slice> byModel, List<Slice> byPerson, List<Slice> byAgent, List<UsageDay> byDay) {}

  private List<Slice> slices(String labelSql, String joins, int days, @Nullable String where) {
    return jdbc.sql("select " + labelSql + " as label, count(*), coalesce(sum(u.input_tokens + u.output_tokens), 0), coalesce(sum(u.cost_micros), 0) from ai_usage u " + joins
            + " where u.created_at > now() - make_interval(days => ?) " + (where == null ? "" : "and " + where) + " group by 1 order by 4 desc, 2 desc limit 20")
        .param(days).query((rs, n) -> new Slice(rs.getString(1), rs.getLong(2), rs.getLong(3), rs.getLong(4))).list();
  }

  public AiUsageSummary summary(int days) {
    var me = CurrentUser.require();
    if (!permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.AGENTS_MANAGE)) {
      throw ApiException.forbidden("AI usage is for people who manage AI.");
    }
    int d = Math.max(1, Math.min(days, 90));
    var total = jdbc.sql("""
            select count(*), count(*) filter (where status = 'error'), count(*) filter (where status = 'blocked'),
                   coalesce(sum(input_tokens), 0), coalesce(sum(output_tokens), 0), coalesce(sum(cost_micros), 0),
                   count(*) filter (where status = 'ok' and cost_micros is null)
            from ai_usage where created_at > now() - make_interval(days => ?)""")
        .param(d).query((rs, n) -> new Total(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getLong(4), rs.getLong(5), rs.getLong(6), rs.getLong(7))).single();
    var days30 = jdbc.sql("""
            select (created_at at time zone 'UTC')::date, count(*), coalesce(sum(cost_micros), 0) from ai_usage
            where created_at > now() - make_interval(days => ?) group by 1 order by 1""")
        .param(d).query((rs, n) -> new UsageDay(rs.getObject(1, LocalDate.class), rs.getLong(2), rs.getLong(3))).list();
    return new AiUsageSummary(d, total,
        slices("u.feature", "", d, null),
        slices("u.provider || ':' || u.model", "", d, null),
        slices("coalesce(us.name, 'Removed person')", "join memberships m on m.id = u.membership_id join users us on us.id = m.user_id", d, "u.agent_id is null"),
        slices("a.name", "join agents a on a.id = u.agent_id", d, null),
        days30);
  }
}
