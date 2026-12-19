package com.companybrain.agents;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import com.companybrain.shared.CurrentUser;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * AI proposals waiting for the person, for Drafts (ADR 0038): changes an agent drafted while
 * working for you, or for an agent you own (agents only read and draft; ADR 0029). Managers may
 * decide anyone's, but only their own appear here, so Drafts stays personal.
 */
@Component
class ProposalsWorkQueue implements WorkQueueSource {
  private static final String WHERE = """
       p.status = 'pending' and p.expires_at >= now() and (r.acting_id = :me or a.owner_membership_id = :me)""";

  private final JdbcClient jdbc;

  ProposalsWorkQueue(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    UUID me = CurrentUser.require().membershipId();
    return jdbc.sql("""
            select p.id, p.summary, a.name, p.created_at
            from agent_approvals p join agents a on a.id = p.agent_id join agent_runs r on r.id = p.run_id
            where""" + " " + WHERE + " order by p.created_at desc limit :lim")
        .param("me", me).param("lim", limit)
        .query((rs, n) -> new WorkItem(WorkItem.DRAFT, "agent_proposal", rs.getObject(1, UUID.class), rs.getString(2),
            "Proposed by " + rs.getString(3) + " · waiting for your approval", "/workforce/approvals",
            rs.getObject(4, OffsetDateTime.class).toInstant(), null))
        .list();
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    UUID me = CurrentUser.require().membershipId();
    int n = jdbc.sql("select count(*) from agent_approvals p join agents a on a.id = p.agent_id join agent_runs r on r.id = p.run_id where " + WHERE)
        .param("me", me).query(Integer.class).single();
    return Map.of(WorkItem.DRAFT, n);
  }
}
