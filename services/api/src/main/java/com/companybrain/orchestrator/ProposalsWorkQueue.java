package com.companybrain.orchestrator;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import com.companybrain.shared.CurrentUser;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * AI proposals waiting for the person (ADR 0054): ones they asked for wait in Drafts; ones waiting
 * for them as an owner of the record wait in Reviews. Each links to its approval card.
 */
@Component
class ProposalsWorkQueue implements WorkQueueSource {
  private final AiProposals proposals;

  ProposalsWorkQueue(AiProposals proposals) {
    this.proposals = proposals;
  }

  private List<WorkItem> all(int limit) {
    var me = CurrentUser.require().membershipId();
    return proposals.list("open", limit).stream().map(p -> {
      boolean mine = p.askerId().equals(me);
      String by = p.agentName() != null ? "Proposed by " + p.agentName() : "Proposed by AI for " + (mine ? "you" : p.askerName());
      return new WorkItem(mine ? WorkItem.DRAFT : WorkItem.REVIEW, "ai_proposal", p.id(), p.summary(), by + " · waiting for your approval",
          AiProposals.link(p.id()), p.createdAt().toInstant(), null);
    }).toList();
  }

  @Override
  public List<WorkItem> items(int limit) {
    return all(limit);
  }

  @Override
  public Map<String, Integer> counts() {
    var out = new HashMap<String, Integer>();
    for (var i : all(100)) out.merge(i.category(), 1, Integer::sum);
    return out;
  }
}
