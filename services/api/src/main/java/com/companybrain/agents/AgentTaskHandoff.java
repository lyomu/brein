package com.companybrain.agents;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.tenancy.FeatureFlags;
import com.companybrain.work.TaskAgents;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Giving a task to an agent (ADR 0016 update). The run acts for the person who gave it the task, so it
 * reaches only what they can, and whatever it wants to change waits for approval. What a run found is
 * shown only to that person, the agent's owner and agent managers; everyone else who can open the
 * task sees just how it is going.
 */
@Component
class AgentTaskHandoff implements TaskAgents {
  private final Agents agents;
  private final AgentRunner runner;
  private final FeatureFlags flags;
  private final JdbcClient jdbc;

  AgentTaskHandoff(Agents agents, @org.springframework.context.annotation.Lazy AgentRunner runner, FeatureFlags flags, JdbcClient jdbc) {
    this.agents = agents;
    this.runner = runner;
    this.flags = flags;
    this.jdbc = jdbc;
  }

  @Override
  public List<AssignableAgent> assignable() {
    // Checked first: an error inside the agents' own transaction would spoil the caller's, even if caught.
    if (!flags.enabled(FeatureFlags.AGENTS) || !agents.isMember()) return List.of();
    return agents.list().stream().filter(a -> "active".equals(a.status())).map(a -> new AssignableAgent(a.id(), a.name(), a.role())).toList();
  }

  @Override
  public String requireAssignable(UUID agentId) {
    if (!flags.enabled(FeatureFlags.AGENTS)) throw ApiException.badRequest("bad_assignee", "AI agents aren't available in this workspace.");
    if (!agents.isMember()) throw ApiException.badRequest("bad_assignee", "Only workspace members can give tasks to agents.");
    var agent = agents.find(agentId).orElse(null);
    if (agent == null) throw ApiException.badRequest("bad_assignee", "That agent doesn't exist or isn't shared with you.");
    if (!"active".equals(agent.status())) throw ApiException.badRequest("bad_assignee", agent.name() + " is paused, so it can't take tasks.");
    return agent.name();
  }

  @Override
  public UUID start(UUID agentId, String input) {
    requireAssignable(agentId);
    return runner.enqueueFor(agentId, "task", CurrentUser.require().membershipId(), input);
  }

  @Override
  public List<AgentWork> work(List<UUID> runIds) {
    if (runIds.isEmpty()) return List.of();
    UUID me = CurrentUser.require().membershipId();
    boolean manager = agents.isManager();
    return jdbc.sql("""
            select r.id, r.agent_id, a.name, r.status, r.result, r.problem,
                   (select count(*) from agent_approvals p where p.run_id = r.id and p.status = 'pending'),
                   u.name, r.created_at, r.finished_at, r.acting_id, a.owner_membership_id
            from agent_runs r join agents a on a.id = r.agent_id join memberships m on m.id = r.acting_id join users u on u.id = m.user_id
            where r.id in (:ids) order by r.created_at desc""")
        .params(Map.of("ids", runIds))
        .query((rs, n) -> {
          boolean sees = manager || me.equals(rs.getObject(11, UUID.class)) || me.equals(rs.getObject(12, UUID.class));
          return new AgentWork(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
              sees ? rs.getString(5) : "", sees ? rs.getString(6) : null, rs.getInt(7), rs.getString(8),
              rs.getObject(9, OffsetDateTime.class), rs.getObject(10, OffsetDateTime.class));
        }).list();
  }
}
