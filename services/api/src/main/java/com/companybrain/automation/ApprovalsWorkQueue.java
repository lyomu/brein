package com.companybrain.automation;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Workflow approvals waiting for the person, for the Inbox and Reviews (ADR 0038). */
@Component
class ApprovalsWorkQueue implements WorkQueueSource {
  private final Automation automation;

  ApprovalsWorkQueue(Automation automation) {
    this.automation = automation;
  }

  private List<Automation.Approval> pending() {
    return automation.myApprovals().stream().filter(a -> "pending".equals(a.status())).toList();
  }

  @Override
  public List<WorkItem> items(int limit) {
    return pending().stream().limit(limit)
        .map(a -> new WorkItem(WorkItem.APPROVAL, "workflow_approval", a.id(), a.title(), "Workflow: " + a.ruleName(), "/operations/workflows",
            a.createdAt(), null))
        .toList();
  }

  @Override
  public Map<String, Integer> counts() {
    return Map.of(WorkItem.APPROVAL, pending().size());
  }
}
